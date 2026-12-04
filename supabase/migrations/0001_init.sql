create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null default '',
  role text not null default 'investor' check (role in ('investor','admin')),
  created_at timestamptz not null default now()
);

create table public.funds (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  amc text not null check (length(trim(amc)) > 0),
  category text not null check (category in ('Equity','ELSS','Index','Hybrid','Debt')),
  risk text not null check (risk in ('Low','Low to Moderate','Moderate','Moderately High','High','Very High')),
  nav numeric(14,4) not null check (nav > 0),
  nav_date date not null default current_date,
  min_investment numeric(14,2) not null default 500 check (min_investment >= 0),
  expense_ratio numeric(5,2) not null default 1 check (expense_ratio >= 0),
  exit_load text not null default 'Nil',
  aum numeric(16,2) not null default 0 check (aum >= 0),
  fund_manager text not null default '',
  benchmark text not null default '',
  description text not null default '',
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now()
);

create table public.nav_history (
  fund_id bigint not null references public.funds(id) on delete cascade,
  date date not null,
  nav numeric(14,4) not null check (nav > 0),
  primary key (fund_id, date)
);

create table public.orders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id),
  fund_id bigint not null references public.funds(id),
  type text not null check (type in ('buy','sell')),
  units numeric(16,3) not null check (units > 0),
  nav numeric(14,4) not null,
  amount numeric(16,2) not null,
  payment_ref text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  decided_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index orders_user_idx on public.orders(user_id);
create index orders_status_idx on public.orders(status);
create index orders_fund_idx on public.orders(fund_id);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name, email)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)), new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.record_nav() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into nav_history (fund_id, date, nav) values (new.id, current_date, new.nav)
  on conflict (fund_id, date) do update set nav = excluded.nav;
  return new;
end $$;
create trigger funds_record_nav_ins after insert on public.funds
  for each row execute function public.record_nav();
create or replace function public.stamp_nav_date() returns trigger
language plpgsql as $$
begin
  if new.nav is distinct from old.nav then new.nav_date := current_date; end if;
  return new;
end $$;
create trigger funds_stamp_nav before update on public.funds
  for each row execute function public.stamp_nav_date();
create trigger funds_record_nav_upd after update on public.funds
  for each row when (new.nav is distinct from old.nav) execute function public.record_nav();

alter table public.profiles enable row level security;
alter table public.funds enable row level security;
alter table public.nav_history enable row level security;
alter table public.orders enable row level security;

create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_update_own_name on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (name) on public.profiles to authenticated;

create policy funds_read on public.funds for select to anon, authenticated using (status = 'active' or public.is_admin());
create policy funds_admin_insert on public.funds for insert to authenticated with check (public.is_admin());
create policy funds_admin_update on public.funds for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy nav_read on public.nav_history for select to anon, authenticated using (true);

create policy orders_read on public.orders for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.orders from anon, authenticated;

create or replace view public.fund_list with (security_invoker = true) as
select f.*,
  (select f.nav / h.nav - 1 from nav_history h where h.fund_id = f.id and h.date <= current_date - 365 order by h.date desc limit 1)::float8 as return_1y,
  (select f.nav / h.nav - 1 from nav_history h where h.fund_id = f.id and h.date <= current_date - 1095 order by h.date desc limit 1)::float8 as return_3y,
  (select count(distinct o.user_id) from orders o where o.fund_id = f.id and o.status = 'approved')::int as investors
from funds f;
grant select on public.fund_list to anon, authenticated;

create or replace function public.holdings_for(p_user uuid)
returns table (fund_id bigint, name text, category text, amc text, nav float8, units float8, avg_cost float8, invested float8, value float8, gain float8, gain_pct float8)
language sql stable security definer set search_path = public as $$
  with agg as (
    select o.fund_id,
      sum(case when o.type = 'buy' then o.units else 0 end) as bu,
      sum(case when o.type = 'buy' then o.amount else 0 end) as ba,
      sum(case when o.type = 'sell' then o.units else 0 end) as su
    from orders o where o.user_id = p_user and o.status = 'approved'
    group by o.fund_id
  ), h as (
    select f.id, f.name, f.category, f.amc, f.nav, (a.bu - a.su) as units, case when a.bu > 0 then a.ba / a.bu else 0 end as avg_cost
    from agg a join funds f on f.id = a.fund_id
    where a.bu - a.su > 0
  )
  select id, name, category, amc, nav::float8, units::float8, round(avg_cost, 4)::float8,
    round(units * avg_cost, 2)::float8, round(units * nav, 2)::float8,
    round(units * nav - units * avg_cost, 2)::float8,
    case when units * avg_cost > 0 then ((units * nav) / (units * avg_cost) - 1)::float8 else 0 end
  from h order by name;
$$;
revoke execute on function public.holdings_for(uuid) from public, anon, authenticated;

create or replace function public.my_holdings()
returns table (fund_id bigint, name text, category text, amc text, nav float8, units float8, avg_cost float8, invested float8, value float8, gain float8, gain_pct float8)
language sql stable security definer set search_path = public as $$
  select * from holdings_for(auth.uid());
$$;

create or replace function public.available_units(p_fund bigint) returns float8
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when type = 'buy' and status = 'approved' then units
                           when type = 'sell' and status in ('approved','pending') then -units else 0 end), 0)::float8
  from orders where user_id = auth.uid() and fund_id = p_fund;
$$;

create or replace function public.place_order(p_fund bigint, p_type text, p_units numeric, p_card text default null, p_expiry text default null, p_cvv text default null)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_fund funds;
  v_amount numeric;
  v_card text := regexp_replace(coalesce(p_card, ''), '\s', '', 'g');
  v_ref text;
  v_order orders;
begin
  if v_uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'investor') then
    raise exception 'Only investor accounts can place orders';
  end if;
  if p_type not in ('buy','sell') then raise exception 'Invalid order type'; end if;
  if p_units is null or p_units <= 0 then raise exception 'Enter a valid number of units'; end if;
  if round(p_units, 3) <> p_units then raise exception 'Units can have at most 3 decimal places'; end if;

  select * into v_fund from funds where id = p_fund;
  if not found then raise exception 'Fund not found'; end if;
  if v_fund.status <> 'active' then raise exception 'This fund is not accepting transactions right now'; end if;
  v_amount := round(p_units * v_fund.nav, 2);

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_fund, 0));

  if p_type = 'buy' then
    if v_amount < v_fund.min_investment then raise exception 'Minimum investment is %', v_fund.min_investment; end if;
    if v_card !~ '^\d{16}$' then raise exception 'Enter a 16-digit card number'; end if;
    if coalesce(p_expiry, '') !~ '^\d{2}/\d{2}$' then raise exception 'Enter expiry as MM/YY'; end if;
    if coalesce(p_cvv, '') !~ '^\d{3}$' then raise exception 'Enter a 3-digit CVV'; end if;
    if right(v_card, 4) = '0000' then raise exception 'Payment declined by bank (test card)'; end if;
    v_ref := 'DUMMY-' || upper(substr(md5(gen_random_uuid()::text), 1, 10));
  elsif p_units > available_units(p_fund) then
    raise exception 'You don''t have enough approved units to redeem';
  end if;

  insert into orders (user_id, fund_id, type, units, nav, amount, payment_ref)
  values (v_uid, p_fund, p_type, p_units, v_fund.nav, v_amount, v_ref)
  returning * into v_order;
  return v_order;
end $$;

create or replace function public.decide_order(p_order bigint, p_decision text, p_note text default null)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare v_order orders;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Decision must be approved or rejected'; end if;
  if p_decision = 'rejected' and coalesce(trim(p_note), '') = '' then raise exception 'Add a reason when rejecting'; end if;
  select * into v_order from orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status <> 'pending' then raise exception 'Order is already %', v_order.status; end if;
  update orders set status = p_decision, admin_note = nullif(trim(p_note), ''), decided_by = auth.uid(), decided_at = now()
  where id = p_order returning * into v_order;
  return v_order;
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'platform_aum', (select coalesce(sum((case when o.type='buy' then o.units else -o.units end) * f.nav), 0) from orders o join funds f on f.id = o.fund_id where o.status = 'approved'),
    'investors', (select count(*) from profiles where role = 'investor'),
    'active_funds', (select count(*) from funds where status = 'active'),
    'pending_orders', (select count(*) from orders where status = 'pending'),
    'pending_value', (select coalesce(sum(amount), 0) from orders where status = 'pending'),
    'inflow_30d', (select coalesce(sum(case when type='buy' then amount else -amount end), 0) from orders where status = 'approved' and decided_at >= now() - interval '30 days'),
    'daily', (select coalesce(jsonb_agg(d order by d.day), '[]') from (
        select to_char(created_at::date, 'YYYY-MM-DD') as day,
               sum(case when type='buy' then amount else 0 end) as buys,
               sum(case when type='sell' then amount else 0 end) as sells
        from orders where created_at >= now() - interval '30 days' and status <> 'rejected'
        group by created_at::date) d),
    'by_category', (select coalesce(jsonb_agg(c order by c.value desc), '[]') from (
        select f.category, sum((case when o.type='buy' then o.units else -o.units end) * f.nav) as value
        from orders o join funds f on f.id = o.fund_id where o.status = 'approved'
        group by f.category having sum((case when o.type='buy' then o.units else -o.units end) * f.nav) > 0) c)
  );
end $$;

create or replace function public.admin_investors() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
    select p.id, p.name, p.email, p.created_at,
      (select count(*) from orders where user_id = p.id) as orders,
      (select count(*) from orders where user_id = p.id and status = 'pending') as pending,
      coalesce((select jsonb_agg(h) from holdings_for(p.id) h), '[]') as holdings,
      coalesce((select sum(invested) from holdings_for(p.id)), 0) as invested,
      coalesce((select sum(value) from holdings_for(p.id)), 0) as value
    from profiles p where p.role = 'investor') x);
end $$;

revoke execute on function public.place_order(bigint, text, numeric, text, text, text) from public, anon;
revoke execute on function public.decide_order(bigint, text, text) from public, anon;
revoke execute on function public.admin_stats() from public, anon;
revoke execute on function public.admin_investors() from public, anon;
revoke execute on function public.my_holdings() from public, anon;
revoke execute on function public.available_units(bigint) from public, anon;
grant execute on function public.place_order(bigint, text, numeric, text, text, text) to authenticated;
grant execute on function public.decide_order(bigint, text, text) to authenticated;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.admin_investors() to authenticated;
grant execute on function public.my_holdings() to authenticated;
grant execute on function public.available_units(bigint) to authenticated;
