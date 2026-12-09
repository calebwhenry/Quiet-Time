-- Sermon recordings for the notebook: low-bitrate audio in a private bucket, transcribed in parts,
-- then drafted into notes. Owner-only, like the rest of the app.

create table if not exists public.recordings (
  id uuid primary key,                               -- made on the device, so a recording exists before it reaches the cloud
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  doc_id uuid not null,                              -- the notebook page it belongs to
  mime text not null,
  started_at timestamptz not null,
  duration_s numeric(9, 2) not null default 0,
  status text not null default 'recording' check (status in ('recording', 'processing', 'done', 'error')),
  draft text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists recordings_doc_idx on public.recordings (owner_id, doc_id, started_at);

create table if not exists public.recording_segments (
  recording_id uuid not null references public.recordings(id) on delete cascade,
  idx int not null,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  path text not null,                                -- storage object in the "recordings" bucket
  start_s numeric(9, 2) not null,                    -- offset within the whole recording
  dur_s numeric(9, 2) not null,
  bytes int not null default 0,
  text text,                                         -- transcript of this part
  timed jsonb,                                       -- [[start_s, end_s, text], …] relative to the whole recording
  status text not null default 'uploaded' check (status in ('uploaded', 'done', 'error')),
  error text,
  updated_at timestamptz not null default now(),
  primary key (recording_id, idx)
);

do $$
declare t text;
begin
  foreach t in array array['recordings', 'recording_segments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own select" on public.%I', t);
    execute format('drop policy if exists "own insert" on public.%I', t);
    execute format('drop policy if exists "own update" on public.%I', t);
    execute format('drop policy if exists "own delete" on public.%I', t);
    execute format('create policy "own select" on public.%I for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner()))', t);
    execute format('create policy "own insert" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_owner()))', t);
    execute format('create policy "own update" on public.%I for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner())) with check (owner_id = (select auth.uid()))', t);
    execute format('create policy "own delete" on public.%I for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner()))', t);
  end loop;
end $$;

-- A segment's recording must belong to the same owner.
create or replace function public.recording_segment_owner_check() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.recordings r where r.id = new.recording_id and r.owner_id = new.owner_id) then
    raise exception 'recording not found';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists recording_segments_owner on public.recording_segments;
create trigger recording_segments_owner before insert or update on public.recording_segments
  for each row execute function public.recording_segment_owner_check();

-- Private audio bucket: objects live under "<owner uuid>/<recording id>/<part>.<ext>".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 52428800, array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owner reads recordings" on storage.objects;
drop policy if exists "owner adds recordings" on storage.objects;
drop policy if exists "owner updates recordings" on storage.objects;
drop policy if exists "owner deletes recordings" on storage.objects;
create policy "owner reads recordings" on storage.objects for select to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_owner()));
create policy "owner adds recordings" on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_owner()));
create policy "owner updates recordings" on storage.objects for update to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_owner()));
create policy "owner deletes recordings" on storage.objects for delete to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_owner()));
