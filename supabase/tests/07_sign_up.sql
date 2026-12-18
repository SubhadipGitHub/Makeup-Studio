-- New accounts: email sign-up and Google sign-up both create a staff row with no access.
do $$
declare v_email uuid := gen_random_uuid(); v_google uuid := gen_random_uuid(); v_bare uuid := gen_random_uuid();
begin
  insert into auth.users(id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
    (v_email, 'authenticated', 'authenticated', 'form@test.invalid', '{"name": "Form Person"}', now(), now()),
    (v_google, 'authenticated', 'authenticated', 'google@test.invalid', '{"full_name": "Google Person", "avatar_url": "x"}', now(), now()),
    (v_bare, 'authenticated', 'authenticated', 'bare.user@test.invalid', '{}', now(), now());
  perform tests.ok((select name from public.staff where id = v_email) = 'Form Person', 'email sign-up keeps the name from the form');
  perform tests.ok((select name from public.staff where id = v_google) = 'Google Person', 'Google sign-up takes the full name');
  perform tests.ok((select name from public.staff where id = v_bare) = 'bare.user', 'no name falls back to the email');
  perform tests.ok((select roles = '{}' from public.staff where id = v_google), 'a new Google account has no roles');
end $$;
