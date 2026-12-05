insert into public.ipos (company, symbol, sector, description, price_low, price_high, lot_size, max_lots, retail_shares, issue_size_cr, open_date, close_date, allotment_date, listing_date) values
('Saffron Hospitality Ltd', 'SAFFRON', 'Hotels', 'Mid-scale business hotel chain with 42 properties across tier-2 cities. Fresh issue funds 15 new hotels.', 118, 124, 120, 13, 2400, 780, current_date, current_date + 3, current_date + 4, current_date + 7),
('Vertex Semiconductors Ltd', 'VERTEX', 'Technology', 'Fabless chip design house for automotive and IoT microcontrollers with design centres in Bengaluru and Hyderabad.', 705, 742, 20, 13, 400, 3200, current_date - 1, current_date + 2, current_date + 3, current_date + 6),
('Greenleaf Agritech Ltd', 'GREENLEAF', 'Agriculture', 'Precision farming inputs and a crop-advisory app used by 1.2 million farmers.', 64, 68, 220, 13, 4400, 410, current_date, current_date + 4, current_date + 5, current_date + 8),
('Orbit Aerospace Ltd', 'ORBIT', 'Defence & Aerospace', 'Precision components and sub-assemblies for aircraft engines and satellite launch vehicles.', 455, 478, 31, 13, 620, 1540, current_date - 1, current_date + 1, current_date + 2, current_date + 5),
('Coral Health Diagnostics Ltd', 'CORAL', 'Healthcare', 'Pathology and radiology network with 310 collection centres and 28 reference labs.', 268, 282, 53, 13, 1060, 960, current_date, current_date + 3, current_date + 4, current_date + 7),
('Northstar Housing Finance Ltd', 'NORTHSTAR', 'Financial Services', 'Affordable home loans for first-time buyers in semi-urban India; AUM of 9,400 Cr.', 152, 160, 93, 13, 1860, 1250, current_date, current_date + 2, current_date + 3, current_date + 6),
('Pixel Learning Ltd', 'PIXEL', 'Education', 'K-12 learning platform and test-prep centres with 2.6 million paid learners.', 340, 358, 41, 13, 820, 1100, current_date - 1, current_date + 3, current_date + 4, current_date + 7),
('Tidewater Ports Ltd', 'TIDEWATER', 'Infrastructure', 'Operates two bulk-cargo ports on the east coast; proceeds fund a new container terminal.', 210, 222, 67, 13, 1340, 2850, current_date, current_date + 4, current_date + 5, current_date + 8),
('Ember Electric Mobility Ltd', 'EMBER', 'Automobile', 'Electric two- and three-wheeler maker with 640 dealers; fresh issue for a battery-pack plant.', 88, 93, 161, 13, 3220, 1650, current_date, current_date + 3, current_date + 4, current_date + 7),
('Quill Specialty Chemicals Ltd', 'QUILL', 'Chemicals', 'Specialty chemicals for pharma and agrochemical customers in 30 countries.', 520, 546, 27, 13, 540, 870, current_date - 1, current_date + 2, current_date + 3, current_date + 6);

insert into public.ipo_applications (ipo_id, user_id, lots, bid_price, cutoff, amount_blocked, upi_id, mandate_ref, created_at)
select i.id, p.id, t.lots, i.price_high, true, t.lots * i.lot_size * i.price_high, split_part(p.email, '@', 1) || '@okbank',
  'MANDATE-' || upper(substr(md5(random()::text), 1, 10)), now() - interval '5 hours'
from (values
  ('VERTEX', 'aarav.shah@fundbay.local', 13), ('VERTEX', 'meera.iyer@fundbay.local', 9),
  ('ORBIT', 'aarav.shah@fundbay.local', 6), ('ORBIT', 'meera.iyer@fundbay.local', 4),
  ('NORTHSTAR', 'meera.iyer@fundbay.local', 3), ('EMBER', 'aarav.shah@fundbay.local', 5),
  ('PIXEL', 'aarav.shah@fundbay.local', 2), ('QUILL', 'meera.iyer@fundbay.local', 7)
) as t(symbol, email, lots)
join public.ipos i on i.symbol = t.symbol
join public.profiles p on p.email = t.email;
