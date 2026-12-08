-- Risk profiling: questionnaire -> score -> profile -> suitable funds + model allocation.
-- Scoring is deterministic and runs in Postgres so every rating can be explained and audited.
-- The AI layer (api/risk-insight.ts) only writes the plain-English explanation on top of it.

-- 1. Question bank. Editable data, not code: each option carries its points (0-4) and may
--    carry "max_profile" (hard cap, e.g. short horizon) and "flag" (shown to investor and admin).
create table public.risk_questions (
  id text primary key,
  ord int not null,
  dimension text not null check (dimension in ('capacity','willingness')),
  prompt text not null,
  help text not null default '',
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) >= 2),
  active boolean not null default true
);
alter table public.risk_questions enable row level security;
create policy risk_questions_read on public.risk_questions for select to authenticated using (active or public.is_admin());
create policy risk_questions_admin_insert on public.risk_questions for insert to authenticated with check (public.is_admin());
create policy risk_questions_admin_update on public.risk_questions for update to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.risk_questions (id, ord, dimension, prompt, help, options) values
('age', 1, 'capacity', 'How old are you?', 'A longer working life gives more time to recover from market falls.',
 '[{"label":"Under 30","points":4},{"label":"30 to 44","points":3},{"label":"45 to 54","points":2},{"label":"55 to 64","points":1},{"label":"65 or older","points":0}]'),
('horizon', 2, 'capacity', 'When will you need most of this money?', 'Money needed soon should not sit in investments that can fall sharply.',
 '[{"label":"Within 1 year","points":0,"max_profile":"Conservative","flag":{"code":"short_horizon","message":"You need this money within a year, so the profile is capped at Conservative whatever your other answers."}},{"label":"In 1 to 3 years","points":1,"max_profile":"Moderately Conservative","flag":{"code":"medium_horizon","message":"A 1 to 3 year horizon caps the profile at Moderately Conservative."}},{"label":"In 3 to 5 years","points":2},{"label":"In 5 to 10 years","points":3},{"label":"More than 10 years from now","points":4}]'),
('income', 3, 'capacity', 'How secure is your income over the next few years?', '',
 '[{"label":"Not secure or irregular","points":0},{"label":"Somewhat secure","points":1},{"label":"Secure","points":3},{"label":"Very secure and likely to grow","points":4}]'),
('emergency', 4, 'capacity', 'Outside this investment, how many months of expenses do you have set aside for emergencies?', '',
 '[{"label":"None","points":0,"flag":{"code":"no_emergency_fund","message":"No emergency savings: build 3 to 6 months of expenses in a liquid fund before taking market risk."}},{"label":"Less than 3 months","points":1},{"label":"3 to 6 months","points":3},{"label":"More than 6 months","points":4}]'),
('share', 5, 'capacity', 'What share of your total savings is this investment?', '',
 '[{"label":"More than 75%","points":0,"flag":{"code":"concentrated","message":"This is most of your savings, so a fall would hit you hard."}},{"label":"50% to 75%","points":1},{"label":"25% to 50%","points":2},{"label":"Less than 25%","points":4}]'),
('drop', 6, 'willingness', 'Your investment falls 20% in one month. What do you do?', '',
 '[{"label":"Sell everything","points":0},{"label":"Sell some of it","points":1},{"label":"Do nothing and wait","points":2},{"label":"Invest more while prices are low","points":4}]'),
('goal', 7, 'willingness', 'Which best describes your goal for this money?', '',
 '[{"label":"Protect what I have","points":0},{"label":"Regular income with a little growth","points":1},{"label":"A balance of growth and stability","points":2},{"label":"Long-term growth","points":3},{"label":"Maximum growth, and I accept large swings","points":4}]'),
('tradeoff', 8, 'willingness', 'Which one-year range of outcomes would you choose?', 'Higher possible gains come with higher possible losses.',
 '[{"label":"Lose up to 2% or gain up to 6%","points":0},{"label":"Lose up to 8% or gain up to 14%","points":2},{"label":"Lose up to 18% or gain up to 28%","points":3},{"label":"Lose up to 30% or gain up to 45%","points":4}]'),
('experience', 9, 'willingness', 'Which of these have you invested in before?', 'Choose the most advanced one.',
 '[{"label":"Nothing yet","points":0},{"label":"Bank deposits only","points":1},{"label":"Mutual funds","points":2},{"label":"Shares directly","points":3},{"label":"Derivatives or other advanced products","points":4}]');

-- 2. Profiles: score band, highest fund risk allowed, and model allocation (Debt/Hybrid/Equity %).
create or replace function public.risk_profiles_def()
returns table (ord int, profile text, min_score int, max_rank int, debt int, hybrid int, equity int, summary text)
language sql immutable set search_path = public as $$
  values
    (1, 'Conservative',            0, 3, 100,  0,  0, 'Capital protection comes first. Suited to debt funds with low price swings.'),
    (2, 'Moderately Conservative', 25, 4, 70, 20, 10, 'Mostly stable debt, with a small share in growth assets.'),
    (3, 'Moderate',                40, 5, 40, 25, 35, 'A balance of stability and growth, accepting some ups and downs.'),
    (4, 'Moderately Aggressive',   60, 6, 20, 15, 65, 'Growth-focused, comfortable with significant short-term falls.'),
    (5, 'Aggressive',              75, 6,  5, 10, 85, 'Maximum long-term growth, accepting large swings in value.');
$$;

create or replace function public.risk_rank(p_risk text) returns int
language sql immutable set search_path = public as $$
  select array_position(array['Low','Low to Moderate','Moderate','Moderately High','High','Very High'], p_risk);
$$;

create or replace function public.risk_label(p_rank int) returns text
language sql immutable set search_path = public as $$
  select case when p_rank is null then null else (array['Low','Low to Moderate','Moderate','Moderately High','High','Very High'])[greatest(1, least(6, p_rank))] end;
$$;

create or replace function public.risk_bucket(p_category text) returns text
language sql immutable set search_path = public as $$
  select case when p_category in ('Equity','ELSS','Index') then 'Equity' when p_category = 'Hybrid' then 'Hybrid' else 'Debt' end;
$$;

-- 3. Assessments. Every submission is kept (audit trail); the latest one is the investor's profile.
create table public.risk_assessments (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  answers jsonb not null,
  capacity int not null check (capacity between 0 and 100),
  willingness int not null check (willingness between 0 and 100),
  score int not null check (score between 0 and 100),
  profile text not null,
  capped_by text,
  flags jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index risk_assessments_user_idx on public.risk_assessments(user_id, created_at desc);
alter table public.risk_assessments enable row level security;
create policy risk_assessments_read on public.risk_assessments for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.risk_assessments from anon, authenticated;

create or replace function public.latest_risk(p_user uuid)
returns table (profile text, score int, max_rank int, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.profile, a.score, d.max_rank, a.created_at
  from risk_assessments a join risk_profiles_def() d on d.profile = a.profile
  where a.user_id = p_user order by a.created_at desc, a.id desc limit 1;
$$;

create or replace function public.submit_risk_assessment(p_answers jsonb)
returns public.risk_assessments
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  q risk_questions;
  v_idx int;
  v_opt jsonb;
  v_sum jsonb := '{"capacity":0,"willingness":0}';
  v_max jsonb := '{"capacity":0,"willingness":0}';
  v_cap int; v_will int; v_score int;
  v_cap_ord int := 5; v_capped_by text;
  v_flags jsonb := '[]';
  v_profile text;
  v_row risk_assessments;
begin
  if v_uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'investor') then
    raise exception 'Only investor accounts can take the risk assessment';
  end if;
  if jsonb_typeof(p_answers) is distinct from 'object' then raise exception 'Answers are missing'; end if;

  for q in select * from risk_questions where active order by ord loop
    if not (p_answers ? q.id) or jsonb_typeof(p_answers->q.id) <> 'number' then
      raise exception 'Please answer: %', q.prompt;
    end if;
    v_idx := (p_answers->>q.id)::int;
    if v_idx < 0 or v_idx >= jsonb_array_length(q.options) then raise exception 'Invalid answer for: %', q.prompt; end if;
    v_opt := q.options->v_idx;
    v_sum := jsonb_set(v_sum, array[q.dimension], to_jsonb((v_sum->>q.dimension)::int + (v_opt->>'points')::int));
    v_max := jsonb_set(v_max, array[q.dimension], to_jsonb((v_max->>q.dimension)::int + (select max((o->>'points')::int) from jsonb_array_elements(q.options) o)));
    if v_opt ? 'max_profile' then
      select d.ord into v_idx from risk_profiles_def() d where d.profile = v_opt->>'max_profile';
      if v_idx < v_cap_ord then v_cap_ord := v_idx; v_capped_by := q.id; end if;
    end if;
    if v_opt ? 'flag' then v_flags := v_flags || jsonb_build_array(v_opt->'flag'); end if;
  end loop;

  if (v_max->>'capacity')::int = 0 or (v_max->>'willingness')::int = 0 then raise exception 'Questionnaire is not configured'; end if;
  v_cap := round(100.0 * (v_sum->>'capacity')::int / (v_max->>'capacity')::int);
  v_will := round(100.0 * (v_sum->>'willingness')::int / (v_max->>'willingness')::int);
  -- The weaker of "can afford risk" and "wants risk" leads; the stronger only nudges it up a little.
  v_score := least(v_cap, v_will) + round(abs(v_cap - v_will) * 0.25);

  if v_will - v_cap >= 25 then
    v_flags := v_flags || jsonb_build_array(jsonb_build_object('code', 'appetite_above_capacity',
      'message', 'You are comfortable with more risk than your finances can absorb, so the profile follows your financial capacity.'));
  elsif v_cap - v_will >= 25 then
    v_flags := v_flags || jsonb_build_array(jsonb_build_object('code', 'capacity_above_appetite',
      'message', 'Your finances could take more risk than you are comfortable with. The profile respects your comfort level.'));
  end if;

  select d.profile into v_profile from risk_profiles_def() d
  where d.ord = least(v_cap_ord, (select max(x.ord) from risk_profiles_def() x where x.min_score <= v_score));
  if v_capped_by is not null and v_cap_ord >= (select max(x.ord) from risk_profiles_def() x where x.min_score <= v_score) then
    v_capped_by := null; -- the cap did not change the outcome
  end if;

  insert into risk_assessments (user_id, answers, capacity, willingness, score, profile, capped_by, flags)
  values (v_uid, p_answers, v_cap, v_will, v_score, v_profile, v_capped_by, v_flags)
  returning * into v_row;
  return v_row;
end $$;

-- 4. Everything the investor's risk page needs in one call.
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
    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'profile', h.profile, 'score', h.score, 'created_at', h.created_at) order by h.created_at desc), '[]')
                from (select * from risk_assessments where user_id = p_user order by created_at desc limit 10) h),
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

create or replace function public.my_risk_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select risk_report_for(auth.uid());
$$;

-- 5. Suitability stamp on every new buy order: within / above the investor's profile, or unassessed.
alter table public.orders add column suitability text check (suitability in ('within','above','unassessed'));

create or replace function public.stamp_suitability() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int;
begin
  if new.type <> 'buy' then return new; end if;
  select max_rank into v_max from latest_risk(new.user_id);
  new.suitability := case when v_max is null then 'unassessed'
                          when (select risk_rank(risk) from funds where id = new.fund_id) > v_max then 'above'
                          else 'within' end;
  return new;
end $$;
create trigger orders_stamp_suitability before insert on public.orders
  for each row execute function public.stamp_suitability();

-- 6. Admin investor list now carries each investor's current profile.
create or replace function public.admin_investors() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
    select p.id, p.name, p.email, p.created_at,
      (select count(*) from orders where user_id = p.id) as orders,
      (select count(*) from orders where user_id = p.id and status = 'pending') as pending,
      (select count(*) from orders where user_id = p.id and suitability = 'above') as above_profile_orders,
      coalesce((select jsonb_agg(h) from holdings_for(p.id) h), '[]') as holdings,
      coalesce((select sum(invested) from holdings_for(p.id)), 0) as invested,
      coalesce((select sum(value) from holdings_for(p.id)), 0) as value,
      r.profile as risk_profile, r.score as risk_score, r.created_at as risk_assessed_at
    from profiles p left join lateral latest_risk(p.id) r on true
    where p.role = 'investor') x);
end $$;

create or replace function public.admin_risk_report(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return risk_report_for(p_user);
end $$;

revoke execute on function public.latest_risk(uuid) from public, anon, authenticated;
revoke execute on function public.risk_report_for(uuid) from public, anon, authenticated;
revoke execute on function public.stamp_suitability() from public, anon, authenticated;
revoke execute on function public.submit_risk_assessment(jsonb) from public, anon;
revoke execute on function public.my_risk_profile() from public, anon;
revoke execute on function public.admin_risk_report(uuid) from public, anon;
grant execute on function public.submit_risk_assessment(jsonb) to authenticated;
grant execute on function public.my_risk_profile() to authenticated;
grant execute on function public.admin_risk_report(uuid) to authenticated;
grant execute on function public.risk_profiles_def() to authenticated;
