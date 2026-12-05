insert into public.ipos (company, symbol, sector, description, price_low, price_high, lot_size, max_lots, retail_shares, issue_size_cr, open_date, close_date, allotment_date, listing_date) values
('Aurora Renewables Ltd', 'AURORA', 'Energy', 'Utility-scale solar and wind developer with 2.4 GW of operational capacity. Proceeds fund new capacity and debt repayment.', 312, 328, 45, 13, 900000, 1850, current_date - 1, current_date + 2, current_date + 3, current_date + 6),
('Kestrel Logistics Ltd', 'KESTREL', 'Logistics', 'Asset-light express logistics network serving 18,000 pin codes. Fresh issue to expand warehousing.', 182, 192, 78, 13, 600000, 920, current_date + 5, current_date + 7, current_date + 8, current_date + 11),
('Bluefin Fintech Ltd', 'BLUEFIN', 'Financial Services', 'Payments and lending platform for small merchants. Offer for sale by early investors plus fresh issue.', 540, 568, 26, 13, 1300, 2400, current_date - 5, current_date - 1, current_date + 1, current_date + 3),
('Monsoon Foods Ltd', 'MONSOON', 'Consumer', 'Packaged snacks and ready-to-cook brand with nationwide distribution.', 95, 100, 150, 13, 3000, 640, current_date - 30, current_date - 27, current_date - 26, current_date - 23);

do $$
declare
  v_ipo bigint;
  r record;
begin
  select id into v_ipo from ipos where symbol = 'BLUEFIN';
  for r in select * from (values
    ('investor@fundbay.local', 3, 568, true),
    ('aarav.shah@fundbay.local', 2, 560, false),
    ('meera.iyer@fundbay.local', 1, 568, true)
  ) as t(email, lots, bid, cutoff) loop
    insert into ipo_applications (ipo_id, user_id, lots, bid_price, cutoff, amount_blocked, upi_id, mandate_ref, created_at)
    select v_ipo, p.id, r.lots, r.bid, r.cutoff, r.lots * 26 * r.bid, split_part(r.email, '@', 1) || '@okbank',
      'MANDATE-' || upper(substr(md5(random()::text), 1, 10)), now() - interval '3 days'
    from profiles p where p.email = r.email;
  end loop;

  select id into v_ipo from ipos where symbol = 'MONSOON';
  for r in select * from (values
    ('investor@fundbay.local', 4, 100, true),
    ('aarav.shah@fundbay.local', 13, 100, true),
    ('meera.iyer@fundbay.local', 2, 100, true)
  ) as t(email, lots, bid, cutoff) loop
    insert into ipo_applications (ipo_id, user_id, lots, bid_price, cutoff, amount_blocked, upi_id, mandate_ref, created_at)
    select v_ipo, p.id, r.lots, r.bid, r.cutoff, r.lots * 150 * r.bid, split_part(r.email, '@', 1) || '@okbank',
      'MANDATE-' || upper(substr(md5(random()::text), 1, 10)), now() - interval '29 days'
    from profiles p where p.email = r.email;
  end loop;

  update ipos set listing_price = null, allotted_at = null,
    close_date = current_date - 1, allotment_date = current_date, listing_date = current_date
  where id = v_ipo;
  perform allot_ipo_core(v_ipo, 100);
  update ipos set listing_price = 131.50, open_date = current_date - 30, close_date = current_date - 27,
    allotment_date = current_date - 26, listing_date = current_date - 23, allotted_at = now() - interval '26 days'
  where id = v_ipo;
end $$;
