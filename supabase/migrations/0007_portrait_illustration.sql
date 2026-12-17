-- Lets the owner mark the portrait as an illustration (e.g. a temporary generated image)
-- so the public site labels it instead of presenting it as a photo.
alter table public.studio_settings
  add column if not exists portrait_is_illustration boolean not null default false;
