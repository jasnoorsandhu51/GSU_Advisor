-- Keep-alive: Supabase pauses a free project after 7 days without activity. The GitHub Action
-- .github/workflows/keep-alive.yml calls this twice a week with the public (publishable) key.
-- It reads no table: it only returns the database's clock. Run in Supabase -> SQL Editor after 0007.
create or replace function public.ping()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;

revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
