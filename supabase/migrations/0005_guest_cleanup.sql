-- Weekly cleanup of abandoned guest (anonymous) accounts. Run in Supabase -> SQL Editor after 0004.
-- A guest is removed once it is 30+ days old and asked nothing in the last 30 days.
-- Deleting the auth user cascades to its chats and usage rows. Guests who linked Google are
-- no longer anonymous, so they are never touched.

create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'delete-stale-guests',
  '0 4 * * 0', -- Sundays 04:00 UTC
  $$
    delete from auth.users u
    where u.is_anonymous
      and u.created_at < now() - interval '30 days'
      and not exists (
        select 1 from public.daily_usage d
        where d.user_id = u.id and d.day > current_date - 30
      )
  $$
);
