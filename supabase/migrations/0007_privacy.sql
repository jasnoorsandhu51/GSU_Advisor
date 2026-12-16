-- Privacy: a voice-input cap and "delete all my data". Run in Supabase -> SQL Editor after 0006.

-- Voice clips sent to Whisper, counted per user per day next to the question count (0003).
-- Dictation isn't a question (the text it fills in is counted when sent), but each clip uses
-- Groq's shared speech-to-text quota, so it gets its own cap (api/_lib/usage.js).
alter table public.daily_usage
  add column if not exists voice int not null default 0;

-- Adds one voice clip for the calling user and returns today's total.
create or replace function public.bump_voice_usage()
returns int
language sql
security definer
set search_path = ''
as $$
  insert into public.daily_usage as u (user_id, day, count, voice)
  values (auth.uid(), (now() at time zone 'America/New_York')::date, 0, 1)
  on conflict (user_id, day) do update set voice = u.voice + 1
  returning u.voice;
$$;

revoke execute on function public.bump_voice_usage() from public, anon;
grant execute on function public.bump_voice_usage() to authenticated;

-- Deletes the calling user's account. Every table references auth.users with on delete cascade,
-- so this removes their chats, messages (incl. transcript checks), ratings and usage rows too.
create or replace function public.delete_my_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = auth.uid();
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
