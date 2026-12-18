-- 0015: Google sign-in for the studio team.
--
-- Google accounts arrive with the person's name in `full_name` (and `name`), not the
-- `name` our email sign-up form sets. A new Google sign-up still gets a staff row with
-- no roles, so it has no access until an owner grants a role under Team & access.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff(id, email, name)
  values (new.id, new.email, coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
