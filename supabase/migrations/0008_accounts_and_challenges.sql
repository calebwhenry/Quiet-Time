-- Quiet Time opens to other people: anyone can create a profile. Each person sees only their own writing.
--   profiles    who someone is (name, birthday). Having one is what makes an account a member.
--   challenges  opt-in, any number at once. A row means that challenge is active.
--               transcribe: writing out the whole Bible between two dates of their choosing.
--               greek, hebrew, memorize: named here, not built yet.

-- ---------- Profiles ----------
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  birthday date check (birthday is null or birthday >= date '1900-01-01'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
-- Made only by the create-account function (service role), so nobody can become a member any other way.
create policy "own select" on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy "own update" on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (name, birthday, updated_at) on public.profiles to authenticated;

-- Everyone who already has an account keeps it.
insert into public.profiles (user_id, name, created_at)
  select u.id, coalesce(nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), initcap(substring(split_part(u.email, '@', 1) from '^[a-z]+')), 'Friend'), u.created_at
  from auth.users u join public.app_allowlist a on lower(a.email) = lower(u.email)
  on conflict do nothing;

-- Every policy and function in this database asks is_owner(). It used to mean "the one allowlisted person"; it now
-- means "a member". Rows stay private because each policy also requires owner_id = auth.uid().
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.user_id = auth.uid());
$$;
-- The person who runs the app (app_allowlist).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_allowlist a join auth.users u on lower(u.email) = lower(a.email) where u.id = auth.uid());
$$;
revoke all on function public.is_owner() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Sign-up no longer needs the allowlist. A bare auth account without a profile can read and write nothing.
drop trigger if exists enforce_signup_allowlist on auth.users;
drop function if exists public.enforce_signup_allowlist();

-- How many accounts an address has made lately (hashed), so a script can't make thousands.
create table public.signup_log (ip_hash text not null, created_at timestamptz not null default now());
create index signup_log_idx on public.signup_log (ip_hash, created_at);
alter table public.signup_log enable row level security; -- service role only
revoke all on public.signup_log from anon, authenticated;

-- ---------- Challenges ----------
create table public.challenges (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('transcribe', 'greek', 'hebrew', 'memorize')),
  start_date date,
  end_date date,
  settings jsonb not null default '{}'::jsonb check (octet_length(settings::text) < 20000),
  accepted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind),
  -- never less than a chapter a day
  check (kind <> 'transcribe' or (start_date is not null and end_date is not null and end_date - start_date + 1 between 60 and 1189))
);
alter table public.challenges enable row level security;
create policy "own select" on public.challenges for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner()));
create policy "own insert" on public.challenges for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_owner()));
create policy "own update" on public.challenges for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner())) with check (owner_id = (select auth.uid()));
create policy "own delete" on public.challenges for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner()));
revoke all on public.challenges from anon;
-- The year already under way carries on, on the same dates.
insert into public.challenges (owner_id, kind, start_date, end_date, accepted_at)
  select p.user_id, 'transcribe', r.start_date, r.end_date, r.created_at
  from public.profiles p cross join lateral (select * from public.reading_plans order by created_at desc limit 1) r
  on conflict do nothing;

-- ---------- Paragraphs and section titles, shared with members ----------
create table public.bible_layouts (id smallint primary key check (id = 1), data jsonb not null, updated_at timestamptz not null default now());
alter table public.bible_layouts enable row level security;
create policy "members read layout" on public.bible_layouts for select to authenticated using ((select public.is_owner()));
create policy "admin adds layout" on public.bible_layouts for insert to authenticated with check ((select public.is_admin()));
create policy "admin updates layout" on public.bible_layouts for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.bible_layouts from anon;
insert into public.bible_layouts (id, data)
  select 1, prefs -> 'bible_layout' from public.user_progress where prefs ? 'bible_layout' order by updated_at desc limit 1
  on conflict do nothing;

-- ---------- AI spending ----------
-- With one user, being able to edit your own spending record was harmless. Now it would lift the daily limit.
drop policy if exists "own insert" on public.ai_usage;
drop policy if exists "own update" on public.ai_usage;
drop policy if exists "own delete" on public.ai_usage;
revoke insert, update, delete, truncate on public.ai_usage from authenticated, anon;

create or replace function public.ai_add_usage(p_in bigint, p_out bigint, p_cr bigint, p_cw bigint, p_usd numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
declare total numeric;
begin
  if not public.is_owner() then raise exception 'not authorized'; end if;
  insert into public.ai_usage as u (owner_id, day, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, usd)
  values (auth.uid(), (now() at time zone 'America/Los_Angeles')::date, greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0),
    greatest(coalesce(p_cr, 0), 0), greatest(coalesce(p_cw, 0), 0), greatest(coalesce(p_usd, 0), 0))   -- only ever upward
  on conflict (owner_id, day) do update set
    input_tokens = u.input_tokens + excluded.input_tokens, output_tokens = u.output_tokens + excluded.output_tokens,
    cache_read_tokens = u.cache_read_tokens + excluded.cache_read_tokens, cache_write_tokens = u.cache_write_tokens + excluded.cache_write_tokens,
    usd = u.usd + excluded.usd
  returning usd into total;
  return total;
end $$;

-- 'ok', 'user' (this person's daily limit) or 'total' (everyone's together; never applies to the admin).
create or replace function public.ai_budget(p_user numeric, p_total numeric) returns text
language sql stable security definer set search_path = '' as $$
  with d as (select owner_id, usd from public.ai_usage where day = (now() at time zone 'America/Los_Angeles')::date)
  select case
    when not public.is_owner() then 'user'
    when coalesce((select usd from d where owner_id = auth.uid()), 0) >= p_user then 'user'
    when not public.is_admin() and coalesce((select sum(least(usd, p_user)) from d), 0) >= p_total then 'total'
    else 'ok' end;
$$;
revoke all on function public.ai_budget(numeric, numeric) from public, anon;
grant execute on function public.ai_budget(numeric, numeric) to authenticated;
