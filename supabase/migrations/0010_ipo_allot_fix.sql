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
