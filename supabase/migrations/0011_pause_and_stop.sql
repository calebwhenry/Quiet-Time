-- Pausing the transcription challenge, and stopping it for good.
-- `profiles.writing_erased_at` tells a person's other devices to drop the writing they still hold.
alter table public.profiles add column if not exists writing_erased_at timestamptz;

create or replace function public.pause_transcribing(p_day date) returns void
language sql set search_path = '' as $$
  update public.challenges set settings = settings || jsonb_build_object('paused_on', p_day), updated_at = now()
    where owner_id = (select auth.uid()) and kind = 'transcribe' and not (settings ? 'paused_on');
$$;

-- The dates move on by as many days as the pause lasted, so the day it stopped on is the day it takes up again.
create or replace function public.resume_transcribing(p_day date) returns void
language sql set search_path = '' as $$
  update public.challenges set
      start_date = start_date + greatest(0, p_day - (settings ->> 'paused_on')::date),
      end_date = end_date + greatest(0, p_day - (settings ->> 'paused_on')::date),
      settings = settings - 'paused_on', updated_at = now()
    where owner_id = (select auth.uid()) and kind = 'transcribe' and settings ? 'paused_on';
$$;

-- Everything the caller has transcribed, gone in one step.
create or replace function public.stop_transcribing() returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); mark timestamptz := now();
begin
  if me is null or not public.is_owner() then raise exception 'not authorized'; end if;
  delete from public.challenges where owner_id = me and kind = 'transcribe';
  delete from public.transcriptions where owner_id = me;
  delete from public.user_progress where owner_id = me;
  update public.daily_activity set typing_seconds = 0 where owner_id = me and typing_seconds > 0;
  update public.profiles set writing_erased_at = mark where user_id = me;
  return mark;
end $$;

revoke all on function public.pause_transcribing(date) from public, anon;
revoke all on function public.resume_transcribing(date) from public, anon;
revoke all on function public.stop_transcribing() from public, anon;
grant execute on function public.pause_transcribing(date) to authenticated;
grant execute on function public.resume_transcribing(date) to authenticated;
grant execute on function public.stop_transcribing() to authenticated;
