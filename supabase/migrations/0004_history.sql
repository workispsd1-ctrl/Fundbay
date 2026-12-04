create or replace function public.portfolio_history(p_user uuid, p_from date)
returns table (date date, total_value float8, net_contribution float8)
language sql stable security definer set search_path = public as $$
  with tx as (
    select o.fund_id, o.created_at::date as d,
      case when o.type = 'buy' then o.units else -o.units end as du,
      case when o.type = 'buy' then o.amount else -o.amount end as da
    from orders o
    where o.status = 'approved' and (p_user is null or o.user_id = p_user)
  ), days as (
    select generate_series(greatest(coalesce(p_from, '1900-01-01'), (select min(d) from tx)), current_date, interval '1 day')::date as day
  ), pos as (
    select days.day, tx.fund_id, sum(tx.du) as units, sum(tx.da) as contrib
    from days join tx on tx.d <= days.day
    group by days.day, tx.fund_id
  )
  select pos.day,
    round(sum(pos.units * (select h.nav from nav_history h where h.fund_id = pos.fund_id and h.date <= pos.day order by h.date desc limit 1)), 2)::float8,
    round(sum(pos.contrib), 2)::float8
  from pos group by pos.day order by pos.day;
$$;
revoke execute on function public.portfolio_history(uuid, date) from public, anon, authenticated;

create or replace function public.my_portfolio_history(p_from date default null)
returns table (date date, total_value float8, net_contribution float8)
language sql stable security definer set search_path = public as $$
  select * from portfolio_history(auth.uid(), p_from);
$$;

create or replace function public.admin_aum_history(p_from date default null)
returns table (date date, total_value float8, net_contribution float8)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select * from portfolio_history(null, p_from);
end $$;

create or replace function public.fund_sparklines()
returns table (fund_id bigint, points float8[])
language sql stable set search_path = public as $$
  select h.fund_id, array_agg(h.nav::float8 order by h.date)
  from nav_history h
  where h.date >= current_date - 365 and extract(dow from h.date) = extract(dow from current_date)
  group by h.fund_id;
$$;

revoke execute on function public.my_portfolio_history(date) from public, anon;
revoke execute on function public.admin_aum_history(date) from public, anon;
grant execute on function public.my_portfolio_history(date) to authenticated;
grant execute on function public.admin_aum_history(date) to authenticated;
grant execute on function public.fund_sparklines() to anon, authenticated;
