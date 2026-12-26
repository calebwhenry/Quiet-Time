-- Time spent reading and listening counts toward a day in the Word, beside typing and notes.
alter table public.daily_activity
  add column if not exists reading_seconds integer not null default 0 check (reading_seconds >= 0),
  add column if not exists listening_seconds integer not null default 0 check (listening_seconds >= 0);

-- daily_stats with those two added. The older function stays for apps that still ask for it.
create or replace function public.daily_rhythm(p_tz text, p_from date)
returns table(day date, typing_seconds integer, notes_seconds integer, reading_seconds integer, listening_seconds integer, verses integer, words integer, notes integer, note_words integer)
language sql stable set search_path = '' as $$
  select s.day, s.typing_seconds, s.notes_seconds, coalesce(a.r, 0), coalesce(a.l, 0), s.verses, s.words, s.notes, s.note_words
  from public.daily_stats(p_tz, p_from) s
  left join (select da.day as d, sum(da.reading_seconds)::int r, sum(da.listening_seconds)::int l
             from public.daily_activity da where da.owner_id = (select auth.uid()) and da.day >= p_from group by da.day) a on a.d = s.day
  order by s.day;
$$;
revoke all on function public.daily_rhythm(text, date) from public, anon;
grant execute on function public.daily_rhythm(text, date) to authenticated;
