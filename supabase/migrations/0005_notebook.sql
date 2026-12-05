-- Notebook: full-page notes on sermons and talks (speaker, date heard, references, tags, body).
create table if not exists public.notebook (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  refs jsonb not null default '[]',
  tags text[] not null default '{}',
  meta jsonb not null default '{}',   -- { speaker, heard_on, source }
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists notebook_owner_updated_idx on public.notebook (owner_id, updated_at);

alter table public.notebook enable row level security;
drop policy if exists "own select" on public.notebook;
drop policy if exists "own insert" on public.notebook;
drop policy if exists "own update" on public.notebook;
drop policy if exists "own delete" on public.notebook;
create policy "own select" on public.notebook for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner()));
create policy "own insert" on public.notebook for insert to authenticated with check (owner_id = (select auth.uid()) and (select public.is_owner()));
create policy "own update" on public.notebook for update to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner())) with check (owner_id = (select auth.uid()));
create policy "own delete" on public.notebook for delete to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner()));

-- save_doc now also saves notebook pages (same revision-checked upsert as notes and sermons).
create or replace function public.save_doc(p_table text, p jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare cur_rev int; v_id uuid := (p->>'id')::uuid; v_base int := coalesce((p->>'base_revision')::int, 0);
begin
  if not public.is_owner() then raise exception 'not authorized'; end if;
  if p_table not in ('notes','sermons','notebook') then raise exception 'bad table'; end if;
  execute format('select revision from public.%I where id = $1 and owner_id = auth.uid() for update', p_table)
    into cur_rev using v_id;
  if cur_rev is null then
    if p_table = 'notes' then
      insert into public.notes (id, title, body, refs, tags, deleted_at)
      values (v_id, coalesce(p->>'title',''), coalesce(p->>'body',''), coalesce(p->'refs','[]'),
              coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'),
              case when (p->>'deleted')::boolean then now() end);
    elsif p_table = 'notebook' then
      insert into public.notebook (id, title, body, refs, tags, meta, deleted_at)
      values (v_id, coalesce(p->>'title',''), coalesce(p->>'body',''), coalesce(p->'refs','[]'),
              coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'), coalesce(p->'meta','{}'),
              case when (p->>'deleted')::boolean then now() end);
    else
      insert into public.sermons (id, title, body, refs, note_ids, deleted_at)
      values (v_id, coalesce(p->>'title',''), coalesce(p->>'body',''), coalesce(p->'refs','[]'),
              coalesce(array(select jsonb_array_elements_text(p->'note_ids'))::uuid[], '{}'),
              case when (p->>'deleted')::boolean then now() end);
    end if;
    return jsonb_build_object('ok', true, 'revision', 1);
  end if;
  if cur_rev <> v_base then
    return jsonb_build_object('ok', false, 'revision', cur_rev);
  end if;
  if p_table = 'notes' then
    update public.notes set title = coalesce(p->>'title',''), body = coalesce(p->>'body',''),
      refs = coalesce(p->'refs','[]'), tags = coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'),
      deleted_at = case when (p->>'deleted')::boolean then coalesce(deleted_at, now()) end,
      revision = cur_rev + 1, updated_at = now()
      where id = v_id and owner_id = auth.uid();
  elsif p_table = 'notebook' then
    update public.notebook set title = coalesce(p->>'title',''), body = coalesce(p->>'body',''),
      refs = coalesce(p->'refs','[]'), tags = coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'),
      meta = coalesce(p->'meta','{}'),
      deleted_at = case when (p->>'deleted')::boolean then coalesce(deleted_at, now()) end,
      revision = cur_rev + 1, updated_at = now()
      where id = v_id and owner_id = auth.uid();
  else
    update public.sermons set title = coalesce(p->>'title',''), body = coalesce(p->>'body',''),
      refs = coalesce(p->'refs','[]'), note_ids = coalesce(array(select jsonb_array_elements_text(p->'note_ids'))::uuid[], '{}'),
      deleted_at = case when (p->>'deleted')::boolean then coalesce(deleted_at, now()) end,
      revision = cur_rev + 1, updated_at = now()
      where id = v_id and owner_id = auth.uid();
  end if;
  return jsonb_build_object('ok', true, 'revision', cur_rev + 1);
end $$;
revoke all on function public.save_doc(text, jsonb) from public, anon;
grant execute on function public.save_doc(text, jsonb) to authenticated;
