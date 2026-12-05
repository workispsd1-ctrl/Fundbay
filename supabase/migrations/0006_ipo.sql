create table public.ipos (
  id bigint generated always as identity primary key,
  company text not null check (length(trim(company)) > 0),
  symbol text not null unique check (symbol ~ '^[A-Z0-9]{2,12}$'),
  sector text not null default '',
  description text not null default '',
  price_low numeric(12,2) not null check (price_low > 0),
  price_high numeric(12,2) not null,
  lot_size int not null check (lot_size > 0),
  max_lots int not null default 13 check (max_lots > 0),
  retail_shares bigint not null check (retail_shares > 0),
  issue_size_cr numeric(12,2) not null default 0,
  open_date date not null,
  close_date date not null,
  allotment_date date not null,
  listing_date date not null,
  issue_price numeric(12,2),
  listing_price numeric(12,2),
  allotted_at timestamptz,
  created_at timestamptz not null default now(),
  check (price_high >= price_low),
  check (close_date >= open_date and allotment_date >= close_date and listing_date >= allotment_date),
  check (issue_price is null or issue_price between price_low and price_high)
);

create table public.ipo_applications (
  id bigint generated always as identity primary key,
  ipo_id bigint not null references public.ipos(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  lots int not null check (lots > 0),
  bid_price numeric(12,2) not null,
  cutoff boolean not null default false,
  amount_blocked numeric(16,2) not null,
  upi_id text not null,
  mandate_ref text not null,
  status text not null default 'applied' check (status in ('applied','cancelled','allotted','not_allotted')),
  allotted_shares int not null default 0,
  amount_debited numeric(16,2) not null default 0,
  created_at timestamptz not null default now()
);
create unique index ipo_one_live_application on public.ipo_applications(ipo_id, user_id) where status <> 'cancelled';
create index ipo_applications_user on public.ipo_applications(user_id);

alter table public.ipos enable row level security;
alter table public.ipo_applications enable row level security;
create policy ipos_read on public.ipos for select to anon, authenticated using (true);
create policy ipos_admin_insert on public.ipos for insert to authenticated with check (public.is_admin());
create policy ipos_admin_update on public.ipos for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy ipo_apps_read on public.ipo_applications for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.ipo_applications from anon, authenticated;
revoke update (issue_price, listing_price, allotted_at) on public.ipos from authenticated;

create or replace function public.ipo_phase(i public.ipos) returns text
language sql stable as $$
  select case
    when i.listing_price is not null then 'listed'
    when i.allotted_at is not null then 'allotted'
    when current_date < i.open_date then 'upcoming'
    when current_date <= i.close_date then 'open'
    else 'closed'
  end;
$$;

create or replace function public.ipo_list()
returns table (
  id bigint, company text, symbol text, sector text, description text,
  price_low float8, price_high float8, lot_size int, max_lots int, retail_shares bigint, issue_size_cr float8,
  open_date date, close_date date, allotment_date date, listing_date date,
  issue_price float8, listing_price float8, phase text, applications bigint, lots_applied bigint, subscription float8
)
language sql stable security definer set search_path = public as $$
  select i.id, i.company, i.symbol, i.sector, i.description,
    i.price_low::float8, i.price_high::float8, i.lot_size, i.max_lots, i.retail_shares, i.issue_size_cr::float8,
    i.open_date, i.close_date, i.allotment_date, i.listing_date,
    i.issue_price::float8, i.listing_price::float8, ipo_phase(i),
    count(a.id), coalesce(sum(a.lots), 0)::bigint,
    (coalesce(sum(a.lots), 0)::float8 / greatest(i.retail_shares / i.lot_size, 1))
  from ipos i left join ipo_applications a on a.ipo_id = i.id and a.status <> 'cancelled'
  group by i.id
  order by case ipo_phase(i) when 'open' then 0 when 'upcoming' then 1 when 'closed' then 2 when 'allotted' then 3 else 4 end, i.open_date desc;
$$;
grant execute on function public.ipo_list() to anon, authenticated;

create or replace function public.apply_ipo(p_ipo bigint, p_lots int, p_bid numeric, p_cutoff boolean, p_upi text)
returns public.ipo_applications
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ipo ipos;
  v_price numeric;
  v_app ipo_applications;
begin
  if v_uid is null then raise exception 'Please sign in'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'investor') then raise exception 'Only investor accounts can apply'; end if;
  select * into v_ipo from ipos where id = p_ipo for share;
  if not found then raise exception 'IPO not found'; end if;
  if ipo_phase(v_ipo) <> 'open' then raise exception 'This IPO is not open for bidding'; end if;
  if p_lots is null or p_lots < 1 or p_lots > v_ipo.max_lots then raise exception 'Apply for 1 to % lots', v_ipo.max_lots; end if;
  if p_cutoff then
    v_price := v_ipo.price_high;
  else
    if p_bid is null or p_bid < v_ipo.price_low or p_bid > v_ipo.price_high then
      raise exception 'Bid must be within the price band (% – %)', v_ipo.price_low, v_ipo.price_high;
    end if;
    v_price := p_bid;
  end if;
  if coalesce(p_upi, '') !~ '^[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}$' then raise exception 'Enter a valid UPI ID, e.g. name@bank'; end if;
  if lower(p_upi) like 'fail%' then raise exception 'UPI mandate declined (test UPI ID)'; end if;
  if exists (select 1 from ipo_applications where ipo_id = p_ipo and user_id = v_uid and status <> 'cancelled') then
    raise exception 'You have already applied to this IPO. Cancel it first to re-apply.';
  end if;
  insert into ipo_applications (ipo_id, user_id, lots, bid_price, cutoff, amount_blocked, upi_id, mandate_ref)
  values (p_ipo, v_uid, p_lots, v_price, coalesce(p_cutoff, false), p_lots * v_ipo.lot_size * v_price, lower(p_upi),
          'MANDATE-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)))
  returning * into v_app;
  return v_app;
end $$;

create or replace function public.cancel_ipo_application(p_app bigint)
returns public.ipo_applications
language plpgsql security definer set search_path = public as $$
declare v_app ipo_applications;
begin
  select a.* into v_app from ipo_applications a where a.id = p_app and a.user_id = auth.uid() for update;
  if not found then raise exception 'Application not found'; end if;
  if v_app.status <> 'applied' then raise exception 'This application can no longer be cancelled'; end if;
  if (select ipo_phase(i) from ipos i where i.id = v_app.ipo_id) <> 'open' then raise exception 'Bidding has closed; applications can only be cancelled while the IPO is open'; end if;
  update ipo_applications set status = 'cancelled' where id = p_app returning * into v_app;
  return v_app;
end $$;

create or replace function public.allot_ipo_core(p_ipo bigint, p_price numeric)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ipo ipos;
  v_total_lots int;
  v_left int;
  v_demand int;
  v_eligible int;
  r record;
begin
  select * into v_ipo from ipos where id = p_ipo for update;
  if not found then raise exception 'IPO not found'; end if;
  if ipo_phase(v_ipo) <> 'closed' then raise exception 'Allotment runs only after bidding closes and before listing'; end if;
  if p_price < v_ipo.price_low or p_price > v_ipo.price_high then raise exception 'Issue price must be within the price band'; end if;

  update ipo_applications set status = 'not_allotted'
  where ipo_id = p_ipo and status = 'applied' and not cutoff and bid_price < p_price;

  create temp table _apps on commit drop as
    select id, lots, 0 as got, random() as draw from ipo_applications where ipo_id = p_ipo and status = 'applied';
  select count(*), coalesce(sum(lots), 0) into v_eligible, v_demand from _apps;
  v_total_lots := (v_ipo.retail_shares / v_ipo.lot_size)::int;

  if v_demand <= v_total_lots then
    update _apps set got = lots where true;
  elsif v_eligible >= v_total_lots then
    update _apps set got = 1 where id in (select id from _apps order by draw limit v_total_lots);
  else
    update _apps set got = 1 where true;
    v_left := v_total_lots - v_eligible;
    update _apps set got = got + floor((lots - 1)::numeric * v_left / (v_demand - v_eligible))::int where lots > 1;
    v_left := v_total_lots - (select sum(got) from _apps);
    for r in select id from _apps where got < lots order by draw loop
      exit when v_left <= 0;
      update _apps set got = got + 1 where id = r.id;
      v_left := v_left - 1;
    end loop;
  end if;

  update ipo_applications a set
    status = case when t.got > 0 then 'allotted' else 'not_allotted' end,
    allotted_shares = t.got * v_ipo.lot_size,
    amount_debited = t.got * v_ipo.lot_size * p_price
  from _apps t where a.id = t.id;

  update ipos set issue_price = p_price, allotted_at = now() where id = p_ipo;

  return jsonb_build_object(
    'applicants', v_eligible,
    'lots_available', v_total_lots,
    'lots_applied', v_demand,
    'allotted', (select count(*) from _apps where got > 0)
  );
end $$;
revoke execute on function public.allot_ipo_core(bigint, numeric) from public, anon, authenticated;

create or replace function public.allot_ipo(p_ipo bigint, p_price numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return allot_ipo_core(p_ipo, p_price);
end $$;

create or replace function public.list_ipo(p_ipo bigint, p_price numeric) returns public.ipos
language plpgsql security definer set search_path = public as $$
declare v_ipo ipos;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_price is null or p_price <= 0 then raise exception 'Enter a valid listing price'; end if;
  select * into v_ipo from ipos where id = p_ipo for update;
  if not found then raise exception 'IPO not found'; end if;
  if ipo_phase(v_ipo) <> 'allotted' then raise exception 'Run allotment before listing'; end if;
  update ipos set listing_price = p_price where id = p_ipo returning * into v_ipo;
  return v_ipo;
end $$;

create or replace function public.close_ipo_now(p_ipo bigint) returns public.ipos
language plpgsql security definer set search_path = public as $$
declare v_ipo ipos;
begin
  if not is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update ipos set close_date = current_date - 1, open_date = least(open_date, current_date - 1),
    allotment_date = greatest(allotment_date, current_date), listing_date = greatest(listing_date, current_date)
  where id = p_ipo and ipo_phase(ipos) in ('open','upcoming') returning * into v_ipo;
  if not found then raise exception 'Only an upcoming or open IPO can be closed'; end if;
  return v_ipo;
end $$;

revoke execute on function public.apply_ipo(bigint, int, numeric, boolean, text) from public, anon;
revoke execute on function public.cancel_ipo_application(bigint) from public, anon;
revoke execute on function public.allot_ipo(bigint, numeric) from public, anon;
revoke execute on function public.list_ipo(bigint, numeric) from public, anon;
revoke execute on function public.close_ipo_now(bigint) from public, anon;
grant execute on function public.apply_ipo(bigint, int, numeric, boolean, text) to authenticated;
grant execute on function public.cancel_ipo_application(bigint) to authenticated;
grant execute on function public.allot_ipo(bigint, numeric) to authenticated;
grant execute on function public.list_ipo(bigint, numeric) to authenticated;
grant execute on function public.close_ipo_now(bigint) to authenticated;
