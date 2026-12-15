-- Per-user daily question count, for the API's rate limit. Run in Supabase -> SQL Editor after 0002.
-- Clients may read their own row but never write it: only bump_daily_usage() (security definer) does,
-- so a user can't reset their count. "Day" is Atlanta time.

create table if not exists public.daily_usage (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null,
  count    int  not null default 0,
  primary key (user_id, day)
);

alter table public.daily_usage enable row level security;

create policy "read own usage" on public.daily_usage
  for select
  using (user_id = (select auth.uid()));

grant select on public.daily_usage to authenticated;

-- Adds one question for the calling user and returns today's total.
create or replace function public.bump_daily_usage()
returns int
language sql
security definer
set search_path = ''
as $$
  insert into public.daily_usage as u (user_id, day, count)
  values (auth.uid(), (now() at time zone 'America/New_York')::date, 1)
  on conflict (user_id, day) do update set count = u.count + 1
  returning u.count;
$$;

revoke execute on function public.bump_daily_usage() from public, anon;
grant execute on function public.bump_daily_usage() to authenticated;
