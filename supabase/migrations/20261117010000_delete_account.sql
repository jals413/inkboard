-- Let a signed-in user delete their own account. Their scenes and folders
-- go with it (the foreign keys cascade). Runs with the owner's rights,
-- but only ever on the caller's own row.
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
