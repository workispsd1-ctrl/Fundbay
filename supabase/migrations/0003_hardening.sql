revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.record_nav() from public, anon, authenticated;
revoke execute on function public.stamp_nav_date() from public, anon, authenticated;
alter function public.stamp_nav_date() set search_path = public;
