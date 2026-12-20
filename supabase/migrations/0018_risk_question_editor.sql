-- Admins can add, edit, reorder and delete risk questions, not just re-weight them.
-- The draft is the full question list in display order. Each question: id, prompt, help, dimension, weight,
-- active, options [{label, points, max_profile?, flag?: {message}}].
-- Answers are stored by option position, so for a question investors have already answered:
--   * options can be renamed, re-pointed or added at the end, but not removed;
--   * the question can be switched off but not deleted.

create or replace function public.risk_merge_draft(p_questions jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d jsonb; o jsonb; n bigint; k bigint;
  v_old risk_questions; v_exists boolean; v_used boolean;
  v_id text; v_prompt text; v_help text; v_label text; v_msg text;
  v_opts jsonb; v_opt jsonb;
  v_out jsonb := '[]';
begin
  if jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'Questions are missing'; end if;
  if jsonb_array_length(p_questions) > 40 then raise exception 'At most 40 questions'; end if;
  if (select count(distinct e->>'id') from jsonb_array_elements(p_questions) e) <> jsonb_array_length(p_questions) then
    raise exception 'Two questions share the same id';
  end if;

  for v_old in select * from risk_questions q where not exists (select 1 from jsonb_array_elements(p_questions) e where e->>'id' = q.id) loop
    if exists (select 1 from risk_assessments a where a.answers ? v_old.id) then
      raise exception '"%" has been answered by investors, so it can''t be deleted. Switch it off instead.', v_old.prompt;
    end if;
  end loop;

  for d, n in select e, i from jsonb_array_elements(p_questions) with ordinality t(e, i) order by i loop
    v_id := d->>'id';
    if v_id is null or v_id !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'Invalid question id: %', coalesce(v_id, '(none)'); end if;
    v_prompt := btrim(coalesce(d->>'prompt', ''));
    if v_prompt = '' then raise exception 'Question % has no text', n; end if;
    if length(v_prompt) > 200 then raise exception 'Question text is over 200 characters: %', left(v_prompt, 40); end if;
    v_help := btrim(coalesce(d->>'help', ''));
    if length(v_help) > 300 then raise exception 'Help text is over 300 characters for: %', v_prompt; end if;
    if coalesce(d->>'dimension', '') not in ('capacity', 'willingness') then raise exception 'Choose a factor for: %', v_prompt; end if;
    if jsonb_typeof(d->'weight') is distinct from 'number' or (d->>'weight')::numeric not between 0 and 10 then
      raise exception 'Weight must be between 0 and 10 for: %', v_prompt;
    end if;
    if jsonb_typeof(d->'active') is distinct from 'boolean' then raise exception 'Active must be true or false for: %', v_prompt; end if;
    if jsonb_typeof(d->'options') is distinct from 'array' or jsonb_array_length(d->'options') not between 2 and 8 then
      raise exception 'Give 2 to 8 answers for: %', v_prompt;
    end if;

    select * into v_old from risk_questions where id = v_id;
    v_exists := found;
    v_used := v_exists and exists (select 1 from risk_assessments a where a.answers ? v_id);
    if v_used and jsonb_array_length(d->'options') < jsonb_array_length(v_old.options) then
      raise exception 'Investors have answered "%", so its answers can''t be removed. Rename them, change points or add new ones.', v_prompt;
    end if;

    v_opts := '[]';
    for o, k in select x, j from jsonb_array_elements(d->'options') with ordinality t(x, j) order by j loop
      v_label := btrim(coalesce(o->>'label', ''));
      if v_label = '' then raise exception 'Answer % has no text in: %', k, v_prompt; end if;
      if length(v_label) > 120 then raise exception 'An answer is over 120 characters in: %', v_prompt; end if;
      if jsonb_typeof(o->'points') is distinct from 'number' or (o->>'points')::numeric not between 0 and 10 then
        raise exception 'Points must be between 0 and 10 for: %', v_prompt;
      end if;
      v_opt := jsonb_build_object('label', v_label, 'points', o->'points');
      if nullif(o->>'max_profile', '') is not null then
        if not exists (select 1 from risk_profiles_def() p where p.profile = o->>'max_profile') then
          raise exception 'Unknown profile cap "%" in: %', o->>'max_profile', v_prompt;
        end if;
        v_opt := v_opt || jsonb_build_object('max_profile', o->>'max_profile');
      end if;
      v_msg := btrim(coalesce(o->'flag'->>'message', ''));
      if v_msg <> '' then
        if length(v_msg) > 300 then raise exception 'A warning is over 300 characters in: %', v_prompt; end if;
        v_opt := v_opt || jsonb_build_object('flag', jsonb_build_object(
          'code', coalesce(nullif(o->'flag'->>'code', ''), v_id || '_' || k), 'message', v_msg));
      end if;
      v_opts := v_opts || jsonb_build_array(v_opt);
    end loop;
    if (select count(distinct lower(x->>'label')) from jsonb_array_elements(v_opts) x) <> jsonb_array_length(v_opts) then
      raise exception 'Two answers are the same in: %', v_prompt;
    end if;
    if (select max((x->>'points')::numeric) from jsonb_array_elements(v_opts) x) = 0 and (d->>'weight')::numeric > 0 and (d->>'active')::boolean then
      raise exception 'Give at least one answer points, or set the weight to 0, for: %', v_prompt;
    end if;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'ord', n, 'dimension', d->>'dimension', 'prompt', v_prompt, 'help', v_help,
      'options', v_opts, 'active', (d->>'active')::boolean, 'weight', (d->>'weight')::numeric));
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

create or replace function public.admin_save_risk_scoring(p_settings jsonb, p_questions jsonb, p_rescore boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_q jsonb;
  v_s jsonb;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  v_q := risk_merge_draft(p_questions);
  v_s := risk_check_settings(p_settings);
  delete from risk_questions q where not exists (select 1 from jsonb_array_elements(v_q) e where e->>'id' = q.id);
  insert into risk_questions (id, ord, dimension, prompt, help, options, active, weight)
  select e->>'id', (e->>'ord')::int, e->>'dimension', e->>'prompt', e->>'help', e->'options', (e->>'active')::boolean, (e->>'weight')::numeric
  from jsonb_array_elements(v_q) e
  on conflict (id) do update
    set ord = excluded.ord, dimension = excluded.dimension, prompt = excluded.prompt, help = excluded.help,
        options = excluded.options, active = excluded.active, weight = excluded.weight;
  update risk_settings
     set method = v_s->>'method', capacity_weight = (v_s->>'capacity_weight')::int, nudge = (v_s->>'nudge')::int,
         updated_at = now(), updated_by = auth.uid()
   where id;
  return risk_rescore(v_q, v_s, coalesce(p_rescore, false));
end $$;

-- Which questions investors have answered (they can't be deleted or lose answers).
create or replace function public.admin_answered_questions() returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select array_agg(distinct k) from risk_assessments a, jsonb_object_keys(a.answers) k), '{}');
end $$;
revoke execute on function public.admin_answered_questions() from public, anon;
grant execute on function public.admin_answered_questions() to authenticated;
