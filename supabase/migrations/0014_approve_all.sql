create or replace function public.approve_orders(p_ids bigint[])
returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update orders set status = 'approved', decided_by = auth.uid(), decided_at = now()
  where id = any(p_ids) and status = 'pending';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.approve_orders(bigint[]) from public, anon;
grant execute on function public.approve_orders(bigint[]) to authenticated;
