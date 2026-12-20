-- 0021's require_kyc() read new.source on every table; orders and ipo_applications have no such column.
-- PL/pgSQL doesn't short-circuit "a and b", so check the table first in its own branch.
create or replace function public.require_kyc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'risk_assessments' then
    if new.source = 'rescore' then return new; end if;
  end if;
  if exists (select 1 from profiles where id = new.user_id and role = 'investor' and kyc_status <> 'approved') then
    raise exception 'Your KYC is not approved yet. You can invest once our team approves it.' using errcode = '42501';
  end if;
  return new;
end $$;
