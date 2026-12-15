-- Transcript checks: the audit checklist shown with Martin's summary. Run in Supabase -> SQL Editor after 0005.
-- Holds requirement status, hours and GPAs only (api/_lib/audit.js): no grades, name or student ID.
-- The transcript PDF itself is never stored. Rows stay private through the existing "own messages" policy.
alter table public.chat_messages
  add column if not exists audit jsonb;
