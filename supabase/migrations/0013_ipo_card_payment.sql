create or replace function public.check_card(p_card text, p_expiry text, p_cvv text) returns void
language plpgsql stable set search_path = public as $$
declare
  v_card text := regexp_replace(coalesce(p_card, ''), '\s', '', 'g');
  v_m int;
  v_y int;
begin
  if v_card !~ '^\d{16}$' then raise exception 'Enter a 16-digit card number'; end if;
  if coalesce(p_expiry, '') !~ '^\d{2}/\d{2}$' then raise exception 'Enter expiry as MM/YY'; end if;
  v_m := split_part(p_expiry, '/', 1)::int;
  v_y := 2000 + split_part(p_expiry, '/', 2)::int;
  if v_m < 1 or v_m > 12 then raise exception 'Enter expiry as MM/YY'; end if;
  if make_date(v_y, v_m, 1) + interval '1 month' <= current_date then raise exception 'This card has expired'; end if;
  if coalesce(p_cvv, '') !~ '^\d{3}$' then raise exception 'Enter the 3-digit CVV'; end if;
  if right(v_card, 4) = '0000' then raise exception 'Card declined by bank (test card)'; end if;
end $$;
revoke execute on function public.check_card(text, text, text) from public, anon, authenticated;

alter table public.ipo_applications add column card_last4 text;
alter table public.ipo_applications alter column upi_id drop not null;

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
    perform check_card(v_card, p_expiry, p_cvv);
    v_ref := 'DUMMY-' || upper(substr(md5(gen_random_uuid()::text), 1, 10));
  elsif p_units > available_units(p_fund) then
    raise exception 'You don''t have enough approved units to redeem';
  end if;

  insert into orders (user_id, fund_id, type, units, nav, amount, payment_ref)
  values (v_uid, p_fund, p_type, p_units, v_fund.nav, v_amount, v_ref)
  returning * into v_order;
  return v_order;
end $$;

drop function public.apply_ipo(bigint, int, numeric, boolean, text);
create or replace function public.apply_ipo(p_ipo bigint, p_lots int, p_bid numeric, p_cutoff boolean, p_card text, p_expiry text, p_cvv text)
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
  perform check_card(p_card, p_expiry, p_cvv);
  if exists (select 1 from ipo_applications where ipo_id = p_ipo and user_id = v_uid and status <> 'cancelled') then
    raise exception 'You have already applied to this IPO. Cancel it first to re-apply.';
  end if;
  insert into ipo_applications (ipo_id, user_id, lots, bid_price, cutoff, amount_blocked, card_last4, mandate_ref)
  values (p_ipo, v_uid, p_lots, v_price, coalesce(p_cutoff, false), p_lots * v_ipo.lot_size * v_price,
          right(regexp_replace(p_card, '\s', '', 'g'), 4), 'HOLD-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)))
  returning * into v_app;
  return v_app;
end $$;

revoke execute on function public.apply_ipo(bigint, int, numeric, boolean, text, text, text) from public, anon;
grant execute on function public.apply_ipo(bigint, int, numeric, boolean, text, text, text) to authenticated;
