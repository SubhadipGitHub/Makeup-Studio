-- Google reviews, added by hand.
--
-- The studio's own reviews come from clients through submit_review(). Staff can also add a
-- review a client posted on Google: copied word for word, with a link to it. Nothing is
-- fetched automatically, and the public sees it only once approved, like any other review.
--
-- Photos: a review photo is shown only when the client agreed. That is enforced here: a
-- photo can't be saved without photo consent (the public read policy returns whole rows).

alter table public.reviews
  add column source text not null default 'site' check (source in ('site', 'google')),
  add column source_url text,
  add column reviewed_on date;

alter table public.reviews
  add constraint reviews_source_url check (source_url is null or source_url ~* '^https://([a-z0-9-]+\.)*(google\.[a-z.]+|goo\.gl|g\.page|g\.co)(/|$)'),
  add constraint reviews_google_link check (source <> 'google' or source_url is not null);

create or replace function public.reviews_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Rows staff add directly are Google reviews; the website's own come through submit_review().
  if tg_op = 'INSERT' and current_user = 'authenticated' then
    new.source := 'google';
    new.customer_id := null;
    new.booking_id := null;
  end if;
  if tg_op = 'UPDATE' and new.source is distinct from old.source then
    raise exception 'A review''s source can''t be changed';
  end if;
  if new.source = 'google' and new.source_url is null then
    raise exception 'Add the link to the review on Google';
  end if;
  if new.source_url is not null and new.source_url !~* '^https://([a-z0-9-]+\.)*(google\.[a-z.]+|goo\.gl|g\.page|g\.co)(/|$)' then
    raise exception 'Use the review''s link from Google, starting https://maps.app.goo.gl/ or https://www.google.com/';
  end if;
  if new.photo_url is not null and not new.photo_consent then
    raise exception 'Tick “Client agreed to show this photo” to keep the photo, or remove it';
  end if;
  return new;
end $$;
create trigger trg_reviews_guard before insert or update on public.reviews for each row execute function public.reviews_guard();

create policy reviews_insert_google on public.reviews for insert to authenticated
  with check (public.can('reviews', 3) and source = 'google');

-- Link to the studio's Google reviews, shown on the reviews page.
alter table public.studio_settings
  add column google_reviews_url text
  check (google_reviews_url is null or google_reviews_url ~* '^https://([a-z0-9-]+\.)*(google\.[a-z.]+|goo\.gl|g\.page|g\.co)(/|$)');
