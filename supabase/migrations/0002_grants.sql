-- Table privileges for the Data API. Run in Supabase -> SQL Editor after 0001.
-- New Supabase projects no longer auto-grant public tables to API roles.
-- Signed-in users (including anonymous guests, who use the `authenticated` role)
-- get CRUD, still filtered by the RLS policies in 0001. `anon` (no session) gets nothing.

grant select, insert, update, delete on public.chat_sessions to authenticated, service_role;
grant select, insert, update, delete on public.chat_messages to authenticated, service_role;
