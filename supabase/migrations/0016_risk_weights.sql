-- Admin-configurable risk scoring.
--   * Each question gets a weight (0-10, default 1 = today's behaviour). A question's share of its
--     dimension is weight x its top answer's points, so weight 2 counts twice as much as weight 1.
--     Weight 0 still asks the question (its caps and flags still apply) but leaves it out of the score.
--   * Answer points stay editable per option (0-10).
--   * risk_settings decides how the two factors combine:
--       weaker_leads: score = weaker factor + nudge% of the gap (default 25%, same as before)
--       weighted:     score = capacity x capacity_weight% + willingness x (100 - capacity_weight)%
--   * Every assessment stores the weights it was scored with (scoring column), so old ratings stay explainable.
--   * Admins preview the effect of a change on every assessed investor before saving, and can re-score
--     existing investors from their last answers (stored as new assessments with source = 'rescore').

alter table public.risk_questions add column weight numeric(4,2) not null default 1 check (weight between 0 and 10);

create table public.risk_settings (
  id boolean primary key default true check (id),
  method text not null default 'weaker_leads' check (method in ('weaker_leads', 'weighted')),
  capacity_weight int not null default 50 check (capacity_weight between 0 and 100),
  nudge int not null default 25 check (nudge between 0 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.risk_settings default values;
alter table public.risk_settings enable row level security;
create policy risk_settings_read on public.risk_settings for select to authenticated using (true);
revoke insert, update, delete on public.risk_settings from anon, authenticated;

alter table public.risk_assessments
  add column scoring jsonb,
  add column source text not null default 'investor' check (source in ('investor', 'rescore'));

-- Pure scoring: answers + question set + settings -> result. Raises on a missing or invalid answer.
create or replace function public.risk_score(p_answers jsonb, p_questions jsonb, p_settings jsonb)
returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  q jsonb;
  v_id text; v_idx int; v_opt jsonb; v_w numeric; v_pts numeric; v_top numeric; v_i int; v_ord int;
  v_sum numeric[] := array[0, 0]; -- capacity, willingness
  v_tot numeric[] := array[0, 0];
  v_cap int; v_will int; v_score int; v_band int;
  v_cap_ord int := 5; v_capped_by text;
  v_flags jsonb := '[]';
  v_detail jsonb := '{}';
  v_method text := coalesce(p_settings->>'method', 'weaker_leads');
  v_cw int := coalesce((p_settings->>'capacity_weight')::int, 50);
  v_nudge int := coalesce((p_settings->>'nudge')::int, 25);
begin
  if jsonb_typeof(p_answers) is distinct from 'object' then raise exception 'Answers are missing'; end if;

  for q in select e from jsonb_array_elements(p_questions) e order by (e->>'ord')::int loop
    v_id := q->>'id';
    if not (p_answers ? v_id) or jsonb_typeof(p_answers->v_id) is distinct from 'number' then
      raise exception 'Please answer: %', q->>'prompt';
    end if;
    v_idx := (p_answers->>v_id)::int;
    if v_idx < 0 or v_idx >= jsonb_array_length(q->'options') then raise exception 'Invalid answer for: %', q->>'prompt'; end if;
    v_opt := q->'options'->v_idx;
    v_w := coalesce((q->>'weight')::numeric, 1);
    v_pts := (v_opt->>'points')::numeric;
    select max((o->>'points')::numeric) into v_top from jsonb_array_elements(q->'options') o;
    v_i := case q->>'dimension' when 'capacity' then 1 else 2 end;
    v_sum[v_i] := v_sum[v_i] + v_w * v_pts;
    v_tot[v_i] := v_tot[v_i] + v_w * v_top;
    v_detail := v_detail || jsonb_build_object(v_id, jsonb_build_object('dimension', q->>'dimension', 'weight', v_w, 'points', v_pts, 'max', v_top));
    if v_opt ? 'max_profile' then
      select d.ord into v_ord from risk_profiles_def() d where d.profile = v_opt->>'max_profile';
      if v_ord < v_cap_ord then v_cap_ord := v_ord; v_capped_by := v_id; end if;
    end if;
    if v_opt ? 'flag' then v_flags := v_flags || jsonb_build_array(v_opt->'flag'); end if;
  end loop;

  if v_tot[1] = 0 or v_tot[2] = 0 then raise exception 'Questionnaire is not configured'; end if;
  v_cap := round(100 * v_sum[1] / v_tot[1]);
  v_will := round(100 * v_sum[2] / v_tot[2]);
  v_score := case v_method
    when 'weighted' then round((v_cap * v_cw + v_will * (100 - v_cw)) / 100.0)
    else least(v_cap, v_will) + round(abs(v_cap - v_will) * v_nudge / 100.0)
  end;

  if v_will - v_cap >= 25 then
    v_flags := v_flags || jsonb_build_array(jsonb_build_object('code', 'appetite_above_capacity', 'message',
      case v_method when 'weighted'
        then 'You are comfortable with more risk than your finances can absorb. Your profile weighs both, so treat its riskier end with care.'
        else 'You are comfortable with more risk than your finances can absorb, so the profile follows your financial capacity.' end));
  elsif v_cap - v_will >= 25 then
    v_flags := v_flags || jsonb_build_array(jsonb_build_object('code', 'capacity_above_appetite', 'message',
      case v_method when 'weighted'
        then 'Your finances could take more risk than you are comfortable with. Your profile weighs both.'
        else 'Your finances could take more risk than you are comfortable with. The profile respects your comfort level.' end));
  end if;

  select max(x.ord) into v_band from risk_profiles_def() x where x.min_score <= v_score;
  if v_capped_by is not null and v_cap_ord >= v_band then v_capped_by := null; end if; -- the cap did not change the outcome

  return jsonb_build_object(
    'capacity', v_cap, 'willingness', v_will, 'score', v_score,
    'profile', (select d.profile from risk_profiles_def() d where d.ord = least(v_cap_ord, v_band)),
    'capped_by', v_capped_by, 'flags', v_flags,
    'scoring', jsonb_build_object('method', v_method, 'capacity_weight', v_cw, 'nudge', v_nudge, 'questions', v_detail));
end $$;

create or replace function public.risk_live_questions() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.ord), '[]') from risk_questions q where q.active;
$$;

create or replace function public.risk_live_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(s) - 'id' - 'updated_by' - 'updated_at' from risk_settings s;
$$;

create or replace function public.submit_risk_assessment(p_answers jsonb)
returns public.risk_assessments
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  r jsonb;
  v_row risk_assessments;
begin
  if v_uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'investor') then
    raise exception 'Only investor accounts can take the risk assessment';
  end if;
  r := risk_score(p_answers, risk_live_questions(), risk_live_settings());
  insert into risk_assessments (user_id, answers, capacity, willingness, score, profile, capped_by, flags, scoring)
  values (v_uid, p_answers, (r->>'capacity')::int, (r->>'willingness')::int, (r->>'score')::int, r->>'profile', r->>'capped_by', r->'flags', r->'scoring')
  returning * into v_row;
  return v_row;
end $$;

-- Admin draft -> validated question rows (all questions, active or not). Only scoring fields can change:
-- dimension, weight, active and each option's points. Labels, caps and flags are kept from the database.
create or replace function public.risk_merge_draft(p_questions jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q risk_questions;
  d jsonb; o jsonb;
  v_opts jsonb;
  v_out jsonb := '[]';
  i int;
begin
  if jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'Questions are missing'; end if;
  for q in select * from risk_questions order by ord loop
    d := null;
    select e into d from jsonb_array_elements(p_questions) e where e->>'id' = q.id limit 1;
    if d is null then raise exception 'Missing question: %', q.prompt; end if;
    if coalesce(d->>'dimension', '') not in ('capacity', 'willingness') then raise exception 'Choose a factor for: %', q.prompt; end if;
    if jsonb_typeof(d->'weight') is distinct from 'number' or (d->>'weight')::numeric not between 0 and 10 then
      raise exception 'Weight must be between 0 and 10 for: %', q.prompt;
    end if;
    if jsonb_typeof(d->'active') is distinct from 'boolean' then raise exception 'Active must be true or false for: %', q.prompt; end if;
    if jsonb_typeof(d->'options') is distinct from 'array' or jsonb_array_length(d->'options') <> jsonb_array_length(q.options) then
      raise exception 'Answer options do not match for: %', q.prompt;
    end if;
    v_opts := '[]';
    for i in 0 .. jsonb_array_length(q.options) - 1 loop
      o := d->'options'->i;
      if jsonb_typeof(o->'points') is distinct from 'number' or (o->>'points')::numeric not between 0 and 10 then
        raise exception 'Points must be between 0 and 10 for: %', q.prompt;
      end if;
      v_opts := v_opts || jsonb_build_array(jsonb_set(q.options->i, '{points}', o->'points'));
    end loop;
    if (select max((x->>'points')::numeric) from jsonb_array_elements(v_opts) x) = 0 and (d->>'weight')::numeric > 0 and (d->>'active')::boolean then
      raise exception 'Give at least one answer points, or set the weight to 0, for: %', q.prompt;
    end if;
    v_out := v_out || jsonb_build_array(to_jsonb(q) || jsonb_build_object('dimension', d->'dimension', 'weight', d->'weight', 'active', d->'active', 'options', v_opts));
  end loop;
  if not exists (select 1 from jsonb_array_elements(v_out) e where (e->>'active')::boolean) then raise exception 'At least one question must be active'; end if;
  if exists (
    select 1 from (values ('capacity'), ('willingness')) dim(name)
    where coalesce((select sum((e->>'weight')::numeric * (select max((x->>'points')::numeric) from jsonb_array_elements(e->'options') x))
                    from jsonb_array_elements(v_out) e where (e->>'active')::boolean and e->>'dimension' = dim.name), 0) = 0
  ) then
    raise exception 'Both factors (financial capacity and attitude to risk) need at least one active question with weight above 0';
  end if;
  return v_out;
end $$;

create or replace function public.risk_check_settings(p_settings jsonb)
returns jsonb
language plpgsql immutable set search_path = public as $$
begin
  if coalesce(p_settings->>'method', '') not in ('weaker_leads', 'weighted') then raise exception 'Choose how the two factors combine'; end if;
  if jsonb_typeof(p_settings->'capacity_weight') is distinct from 'number' or (p_settings->>'capacity_weight')::numeric not between 0 and 100
     or (p_settings->>'capacity_weight')::numeric <> trunc((p_settings->>'capacity_weight')::numeric) then
    raise exception 'Financial capacity weight must be a whole number from 0 to 100';
  end if;
  if jsonb_typeof(p_settings->'nudge') is distinct from 'number' or (p_settings->>'nudge')::numeric not between 0 and 100
     or (p_settings->>'nudge')::numeric <> trunc((p_settings->>'nudge')::numeric) then
    raise exception 'The stronger factor''s share must be a whole number from 0 to 100';
  end if;
  return jsonb_build_object('method', p_settings->>'method', 'capacity_weight', (p_settings->>'capacity_weight')::int, 'nudge', (p_settings->>'nudge')::int);
end $$;

-- Re-score every investor's latest assessment with the given questions/settings.
-- Assessments missing an answer to a now-active question cannot be re-scored and are counted as skipped.
create or replace function public.risk_rescore(p_questions jsonb, p_settings jsonb, p_apply boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a record;
  r jsonb;
  v_active jsonb := (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(p_questions) e where (e->>'active')::boolean);
  v_total int := 0; v_skipped int := 0; v_changed int := 0; v_score_changed int := 0;
  v_rows jsonb := '[]';
begin
  for a in
    select distinct on (x.user_id) x.*, p.name, p.email
    from risk_assessments x join profiles p on p.id = x.user_id
    where p.role = 'investor'
    order by x.user_id, x.created_at desc, x.id desc
  loop
    v_total := v_total + 1;
    begin
      r := risk_score(a.answers, v_active, p_settings);
    exception when others then
      v_skipped := v_skipped + 1;
      continue;
    end;
    if (r->>'score')::int = a.score and r->>'profile' = a.profile then continue; end if;
    v_score_changed := v_score_changed + 1;
    if r->>'profile' <> a.profile then v_changed := v_changed + 1; end if;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'user_id', a.user_id, 'name', a.name, 'email', a.email,
      'old_profile', a.profile, 'new_profile', r->>'profile', 'old_score', a.score, 'new_score', (r->>'score')::int));
    if p_apply then
      insert into risk_assessments (user_id, answers, capacity, willingness, score, profile, capped_by, flags, scoring, source)
      values (a.user_id, a.answers, (r->>'capacity')::int, (r->>'willingness')::int, (r->>'score')::int, r->>'profile', r->>'capped_by', r->'flags', r->'scoring', 'rescore');
    end if;
  end loop;
  return jsonb_build_object('assessed', v_total, 'skipped', v_skipped, 'profile_changed', v_changed, 'score_changed', v_score_changed,
                            'applied', p_apply, 'investors', v_rows);
end $$;

create or replace function public.admin_preview_risk_scoring(p_settings jsonb, p_questions jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return risk_rescore(risk_merge_draft(p_questions), risk_check_settings(p_settings), false);
end $$;

create or replace function public.admin_save_risk_scoring(p_settings jsonb, p_questions jsonb, p_rescore boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_q jsonb := risk_merge_draft(p_questions);
  v_s jsonb := risk_check_settings(p_settings);
  e jsonb;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  for e in select x from jsonb_array_elements(v_q) x loop
    update risk_questions
       set dimension = e->>'dimension', weight = (e->>'weight')::numeric, active = (e->>'active')::boolean, options = e->'options'
     where id = e->>'id';
  end loop;
  update risk_settings
     set method = v_s->>'method', capacity_weight = (v_s->>'capacity_weight')::int, nudge = (v_s->>'nudge')::int,
         updated_at = now(), updated_by = auth.uid();
  return risk_rescore(v_q, v_s, coalesce(p_rescore, false));
end $$;

-- History entries now say whether a row came from the investor or an admin re-score.
create or replace function public.risk_report_for(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  a risk_assessments;
  d record;
begin
  select * into a from risk_assessments where user_id = p_user order by created_at desc, id desc limit 1;
  if not found then return null; end if;
  select * into d from risk_profiles_def() x where x.profile = a.profile;
  return jsonb_build_object(
    'assessment', to_jsonb(a) - 'user_id',
    'profile', jsonb_build_object('name', d.profile, 'ord', d.ord, 'summary', d.summary, 'max_risk', risk_label(d.max_rank), 'max_rank', d.max_rank,
                                  'allocation', jsonb_build_object('Debt', d.debt, 'Hybrid', d.hybrid, 'Equity', d.equity)),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'profile', h.profile, 'score', h.score, 'source', h.source, 'created_at', h.created_at) order by h.created_at desc, h.id desc), '[]')
                from (select * from risk_assessments where user_id = p_user order by created_at desc, id desc limit 10) h),
    'holdings', (select coalesce(jsonb_agg(jsonb_build_object('fund_id', h.fund_id, 'name', h.name, 'bucket', risk_bucket(h.category), 'risk', f.risk,
                                                              'value', h.value, 'above_profile', risk_rank(f.risk) > d.max_rank) order by h.value desc), '[]')
                 from holdings_for(p_user) h join funds f on f.id = h.fund_id),
    'portfolio_risk', (select risk_label(round(sum(risk_rank(f.risk) * h.value) / nullif(sum(h.value), 0))::int)
                       from holdings_for(p_user) h join funds f on f.id = h.fund_id),
    'recommendations', (select coalesce(jsonb_agg(r order by r.bucket_ord, r.rn), '[]') from (
        select f.id, f.name, f.amc, f.category, f.risk, f.min_investment, f.expense_ratio, f.return_1y, f.return_3y,
               risk_bucket(f.category) as bucket,
               case risk_bucket(f.category) when 'Equity' then 1 when 'Hybrid' then 2 else 3 end as bucket_ord,
               row_number() over (partition by risk_bucket(f.category) order by f.return_3y desc nulls last, f.expense_ratio) as rn
        from fund_list f
        where f.status = 'active' and risk_rank(f.risk) <= d.max_rank
          and case risk_bucket(f.category) when 'Equity' then d.equity when 'Hybrid' then d.hybrid else d.debt end > 0
      ) r where r.rn <= 2)
  );
end $$;

revoke execute on function public.risk_score(jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.risk_live_questions() from public, anon, authenticated;
revoke execute on function public.risk_live_settings() from public, anon, authenticated;
revoke execute on function public.risk_merge_draft(jsonb) from public, anon, authenticated;
revoke execute on function public.risk_check_settings(jsonb) from public, anon, authenticated;
revoke execute on function public.risk_rescore(jsonb, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.admin_preview_risk_scoring(jsonb, jsonb) from public, anon;
revoke execute on function public.admin_save_risk_scoring(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.admin_preview_risk_scoring(jsonb, jsonb) to authenticated;
grant execute on function public.admin_save_risk_scoring(jsonb, jsonb, boolean) to authenticated;
