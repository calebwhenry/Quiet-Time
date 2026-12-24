-- Memorize keeps each verse's place in `challenges.settings`. 20 KB holds about forty chapters; make room for a lifetime.
alter table public.challenges drop constraint if exists challenges_settings_check;
alter table public.challenges add constraint challenges_settings_check check (octet_length(settings::text) < 200000);
