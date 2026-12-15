// Chat history in Supabase, read and written straight from the browser (RLS: own rows only).
import { supabase } from './supabase.js';

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export const listSessions = () =>
  must(supabase.from('chat_sessions').select('id, title, updated_at').order('updated_at', { ascending: false }).limit(200));

export const createSession = (title) =>
  must(supabase.from('chat_sessions').insert({ title }).select('id, title, updated_at').single());

export const deleteSession = (id) => must(supabase.from('chat_sessions').delete().eq('id', id));

export const loadMessages = (sessionId) =>
  must(
    supabase
      .from('chat_messages')
      .select('id, role, content, sources, rating, audit')
      .eq('session_id', sessionId)
      .order('created_at'),
  );

// One question and its answer, timestamped by when each happened (keeps their order).
// Both rows list the same columns: in a bulk insert supabase-js sends null for a missing key,
// which the NOT NULL `sources` column rejects. `audit` (transcript checks) is null on ordinary answers.
// Returns the new row ids (the answer's id is what a rating updates) and the session's new updated_at.
export async function saveTurn(sessionId, question, answer) {
  const rows = await must(
    supabase.from('chat_messages').insert([
      { session_id: sessionId, role: 'user', content: question.content, sources: [], audit: null, created_at: question.at },
      { session_id: sessionId, role: 'assistant', content: answer.content, sources: answer.sources, audit: answer.audit ?? null, created_at: answer.at },
    ]).select('id, role'),
  );
  const updated_at = new Date().toISOString();
  await must(supabase.from('chat_sessions').update({ updated_at }).eq('id', sessionId));
  return {
    updatedAt: updated_at,
    questionId: rows.find((r) => r.role === 'user')?.id,
    answerId: rows.find((r) => r.role === 'assistant')?.id,
  };
}

// 1 = helpful, -1 = not helpful, null = cleared.
export const rateMessage = (id, rating) => must(supabase.from('chat_messages').update({ rating }).eq('id', id));

export function titleFrom(question) {
  const t = question.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t;
}
