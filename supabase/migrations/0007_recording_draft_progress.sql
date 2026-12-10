-- A recording can be continued; drafts cover the parts not drafted yet, and are added to the page once.
alter table public.recordings add column if not exists drafted_parts int not null default 0;
alter table public.recordings add column if not exists inserted_parts int not null default 0;
update public.recordings r set drafted_parts = (select count(*) from public.recording_segments s where s.recording_id = r.id)
  where r.draft is not null and r.drafted_parts = 0;
