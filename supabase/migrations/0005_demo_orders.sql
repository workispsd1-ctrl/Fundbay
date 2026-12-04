do $$
declare
  r record;
  v_nav numeric;
  v_ts timestamptz;
  v_admin uuid := (select id from profiles where email = 'admin@fundbay.local');
begin
  for r in
    select * from (values
      ('investor@fundbay.local', 'Northwind Bluechip Equity Fund', 'buy', 120.0, 700, 'approved'),
      ('investor@fundbay.local', 'Harbour Nifty 50 Index Fund', 'buy', 400.0, 520, 'approved'),
      ('investor@fundbay.local', 'Summit Corporate Bond Fund', 'buy', 300.0, 430, 'approved'),
      ('investor@fundbay.local', 'Northwind Bluechip Equity Fund', 'buy', 60.0, 330, 'approved'),
      ('investor@fundbay.local', 'Meridian Small Cap Opportunities', 'buy', 90.0, 180, 'approved'),
      ('investor@fundbay.local', 'Northwind Bluechip Equity Fund', 'sell', 30.0, 95, 'approved'),
      ('investor@fundbay.local', 'Summit Liquid Fund', 'buy', 1.5, 45, 'approved'),
      ('investor@fundbay.local', 'Meridian Tax Saver (ELSS)', 'buy', 25.0, 1, 'pending'),
      ('aarav.shah@fundbay.local', 'Northwind Flexi Cap Fund', 'buy', 150.0, 640, 'approved'),
      ('aarav.shah@fundbay.local', 'Harbour Balanced Advantage Fund', 'buy', 500.0, 410, 'approved'),
      ('aarav.shah@fundbay.local', 'Meridian Multi Asset Allocation', 'buy', 800.0, 200, 'approved'),
      ('aarav.shah@fundbay.local', 'Summit Gilt Fund', 'buy', 120.0, 2, 'pending'),
      ('meera.iyer@fundbay.local', 'Meridian Tax Saver (ELSS)', 'buy', 90.0, 560, 'approved'),
      ('meera.iyer@fundbay.local', 'Summit Liquid Fund', 'buy', 3.0, 300, 'approved'),
      ('meera.iyer@fundbay.local', 'Harbour Nifty 50 Index Fund', 'buy', 600.0, 150, 'approved'),
      ('meera.iyer@fundbay.local', 'Harbour Nifty 50 Index Fund', 'sell', 100.0, 0, 'pending')
    ) as t(email, fund, type, units, days_ago, status)
  loop
    v_ts := now() - make_interval(days => r.days_ago) - interval '3 hours';
    select h.nav into v_nav from nav_history h join funds f on f.id = h.fund_id
      where f.name = r.fund and h.date <= v_ts::date order by h.date desc limit 1;
    insert into orders (user_id, fund_id, type, units, nav, amount, payment_ref, status, decided_by, created_at, decided_at)
    select p.id, f.id, r.type, r.units, v_nav, round(r.units * v_nav, 2),
      case when r.type = 'buy' then 'DUMMY-' || upper(substr(md5(random()::text), 1, 10)) end,
      r.status, case when r.status = 'approved' then v_admin end, v_ts,
      case when r.status = 'approved' then v_ts + interval '2 hours' end
    from profiles p, funds f where p.email = r.email and f.name = r.fund;
  end loop;
end $$;
