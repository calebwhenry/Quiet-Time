-- "Just the Gospels" is 89 chapters, so it can be written in as little as four weeks.
-- The apps hold each plan to its own range; this is only the outer limit for all of them.
-- (Changing the dates sends no settings, so the limit can't depend on which plan it is.)
alter table public.challenges drop constraint challenges_check;
alter table public.challenges add constraint challenges_check
  check (kind <> 'transcribe' or (start_date is not null and end_date is not null and end_date - start_date + 1 between 28 and 1189));
