revoke update on public.ipos from authenticated, anon;
grant update (company, symbol, sector, description, price_low, price_high, lot_size, max_lots, retail_shares, issue_size_cr, open_date, close_date, allotment_date, listing_date) on public.ipos to authenticated;
revoke insert on public.ipos from anon;
alter function public.ipo_phase(public.ipos) set search_path = public;
