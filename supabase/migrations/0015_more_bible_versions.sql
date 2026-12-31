-- The NLT, CSB and KJV, kept like the other versions from API.Bible.
alter table public.bible_texts drop constraint bible_texts_version_check;
alter table public.bible_texts add constraint bible_texts_version_check check (version in ('niv11', 'nasb95', 'nlt', 'csb', 'kjv'));
