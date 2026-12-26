-- Where each chapter's reading can be fetched, and when each verse is read. Links last only a while, so they are kept until
-- shortly before they expire and shared by every member. Only the `bible-audio` function (service role) uses this.
create table if not exists public.bible_audio (
  version text not null check (version in ('niv11')),
  book smallint not null check (book between 1 and 66),
  chapter smallint not null check (chapter between 1 and 150),
  data jsonb not null,
  link_until timestamptz not null,
  fetched_at timestamptz not null default now(),
  primary key (version, book, chapter)
);
alter table public.bible_audio enable row level security;
revoke all on public.bible_audio from anon, authenticated;
