-- Study assistant: reminders tied to passages, things to remember, chat history, and a daily spend log.
-- Every row belongs to the owner (auth.uid()) and requires the allowlisted owner, like the rest of the app.

create table if not exists public.ai_reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  start_id int not null,            -- remind when the reader is anywhere in [start_id, end_id]
  end_id int not null,
  body text not null,               -- what to explore, in the assistant's words
  made_at_id int,                   -- verse the reader was on when asking
  created_at timestamptz not null default now(),
  shown_at timestamptz,             -- last time it surfaced
  done_at timestamptz,
  check (end_id >= start_id)
);
create index if not exists ai_reminders_owner_range_idx on public.ai_reminders (owner_id, start_id, end_id) where done_at is null;

create table if not exists public.ai_memories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_memories_owner_idx on public.ai_memories (owner_id, created_at);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  thread_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  body text not null,
  verse_id int,
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_thread_idx on public.ai_messages (owner_id, thread_id, created_at);

create table if not exists public.ai_usage (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cache_read_tokens bigint not null default 0,
  cache_write_tokens bigint not null default 0,
  usd numeric(10, 4) not null default 0,
  primary key (owner_id, day)
);

do $$
declare t text;
begin
  foreach t in array array['ai_reminders', 'ai_memories', 'ai_messages', 'ai_usage'] loop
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

-- Atomic spend accounting (called by the assistant function with the user's own token).
create or replace function public.ai_add_usage(p_in bigint, p_out bigint, p_cr bigint, p_cw bigint, p_usd numeric)
returns numeric language plpgsql security invoker set search_path = public as $$
declare total numeric;
begin
  if not public.is_owner() then raise exception 'not authorized'; end if;
  insert into public.ai_usage as u (owner_id, day, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, usd)
  values (auth.uid(), (now() at time zone 'America/Los_Angeles')::date, p_in, p_out, p_cr, p_cw, p_usd)
  on conflict (owner_id, day) do update set
    input_tokens = u.input_tokens + excluded.input_tokens, output_tokens = u.output_tokens + excluded.output_tokens,
    cache_read_tokens = u.cache_read_tokens + excluded.cache_read_tokens, cache_write_tokens = u.cache_write_tokens + excluded.cache_write_tokens,
    usd = u.usd + excluded.usd
  returning usd into total;
  return total;
end $$;
revoke all on function public.ai_add_usage(bigint, bigint, bigint, bigint, numeric) from public, anon;
grant execute on function public.ai_add_usage(bigint, bigint, bigint, bigint, numeric) to authenticated;
