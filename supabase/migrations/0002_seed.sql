insert into public.funds (name, amc, category, risk, nav, min_investment, expense_ratio, exit_load, aum, fund_manager, benchmark, description) values
('Northwind Bluechip Equity Fund','Northwind Asset Management','Equity','Moderately High',84.52,500,0.92,'1% if redeemed within 1 year',18450,'Priya Raman','Nifty 100 TRI','Invests in large, established companies with strong balance sheets and consistent earnings.'),
('Northwind Flexi Cap Fund','Northwind Asset Management','Equity','Very High',142.18,1000,1.05,'1% if redeemed within 1 year',25620,'Arjun Mehta','Nifty 500 TRI','Flexible allocation across large, mid and small caps based on valuation and momentum.'),
('Meridian Small Cap Opportunities','Meridian Investments','Equity','Very High',63.4,1000,1.21,'1% if redeemed within 1 year',9860,'Kavya Iyer','Nifty Smallcap 250 TRI','Targets high-growth small companies early in their growth cycle.'),
('Meridian Tax Saver (ELSS)','Meridian Investments','ELSS','Very High',112.75,500,0.98,'Nil (3-year lock-in)',7420,'Rohan Kapoor','Nifty 500 TRI','Equity-linked savings scheme with a 3-year lock-in and tax benefits.'),
('Harbour Nifty 50 Index Fund','Harbour Capital','Index','Very High',24.66,100,0.2,'Nil',12300,'Neha Kulkarni','Nifty 50 TRI','Passively tracks the Nifty 50 index at a low expense ratio.'),
('Harbour Balanced Advantage Fund','Harbour Capital','Hybrid','Moderately High',38.9,500,0.85,'1% if redeemed within 6 months',14210,'Vikram Shah','CRISIL Hybrid 50+50 Moderate','Dynamically shifts between equity and debt based on market valuations.'),
('Summit Corporate Bond Fund','Summit AMC','Debt','Moderate',31.27,1000,0.38,'Nil',21540,'Ananya Bose','CRISIL Corporate Bond Index','High-quality AAA-rated corporate bonds with moderate duration.'),
('Summit Liquid Fund','Summit AMC','Debt','Low to Moderate',2845.61,1000,0.18,'Graded, nil after 7 days',32800,'Sanjay Nair','CRISIL Liquid Debt Index','Very short-term money market instruments for parking surplus cash.'),
('Summit Gilt Fund','Summit AMC','Debt','Moderate',58.03,1000,0.45,'Nil',3120,'Ananya Bose','CRISIL Dynamic Gilt Index','Invests in government securities across maturities.'),
('Meridian Multi Asset Allocation','Meridian Investments','Hybrid','High',19.84,500,0.74,'1% if redeemed within 1 year',4650,'Kavya Iyer','Composite (Equity/Debt/Gold)','Diversifies across equity, debt and gold for smoother returns.');

do $$
declare
  f record;
  v numeric;
  drift numeric;
  vol numeric;
begin
  perform setseed(0.42);
  for f in select id, nav, category from public.funds loop
    drift := case f.category when 'Equity' then 0.14 when 'ELSS' then 0.15 when 'Index' then 0.12 when 'Hybrid' then 0.10 else 0.07 end / 365;
    vol := case f.category when 'Equity' then 0.18 when 'ELSS' then 0.19 when 'Index' then 0.15 when 'Hybrid' then 0.09 else 0.02 end / sqrt(365);
    v := f.nav;
    for i in 1..1095 loop
      v := v / (1 + drift + vol * (random() - 0.5) * 2.4);
      insert into public.nav_history (fund_id, date, nav) values (f.id, current_date - i, round(v, 4));
    end loop;
  end loop;
end $$;
