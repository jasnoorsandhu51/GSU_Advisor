-- Thumbs up/down on answers. Run in Supabase -> SQL Editor after 0003.
-- Users rate their own messages through the existing "own messages" policy (update is granted in 0002).
alter table public.chat_messages
  add column if not exists rating smallint check (rating in (-1, 1));

-- Downvoted answers with the question before each one: real questions for the eval set.
--   select q.content as question, a.content as answer, a.sources, a.created_at
--   from public.chat_messages a
--   join lateral (
--     select content from public.chat_messages
--     where session_id = a.session_id and role = 'user' and created_at < a.created_at
--     order by created_at desc limit 1
--   ) q on true
--   where a.role = 'assistant' and a.rating = -1
--   order by a.created_at desc;
