-- Supabase blocks UPDATE without a WHERE clause (pg_safeupdate). risk_settings is a single row keyed by id = true.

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
         updated_at = now(), updated_by = auth.uid()
   where id;
  return risk_rescore(v_q, v_s, coalesce(p_rescore, false));
end $$;
