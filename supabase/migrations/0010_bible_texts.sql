-- Books of the Bible versions that come from API.Bible, kept so each is fetched once for everybody.
-- Only the `bible` function (service role) reads or writes this; it refreshes each book well inside API.Bible's 30 days.
create table if not exists public.bible_texts (
  version text not null check (version in ('niv11', 'nasb95')),
  book smallint not null check (book between 1 and 66),
  data jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (version, book)
);
alter table public.bible_texts enable row level security;
revoke all on public.bible_texts from anon, authenticated;
