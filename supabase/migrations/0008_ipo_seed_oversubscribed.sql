update public.ipos set retail_shares = 52 where symbol = 'BLUEFIN';
do $$
declare v_ipo bigint := (select id from public.ipos where symbol = 'MONSOON');
begin
  update public.ipo_applications set status = 'applied', allotted_shares = 0, amount_debited = 0 where ipo_id = v_ipo;
  update public.ipos set retail_shares = 1500, listing_price = null, allotted_at = null, issue_price = null,
    close_date = current_date - 1, allotment_date = current_date, listing_date = current_date where id = v_ipo;
  perform public.allot_ipo_core(v_ipo, 100);
  update public.ipos set listing_price = 131.50, open_date = current_date - 30, close_date = current_date - 27,
    allotment_date = current_date - 26, listing_date = current_date - 23, allotted_at = now() - interval '26 days' where id = v_ipo;
end $$;
