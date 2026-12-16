// Per-user daily question limit: Groq's free tier (100 requests/day per model) is shared by everyone.
// Counted in Supabase (migration 0003) with the caller's own token, so RLS and the
// security-definer function do the bookkeeping and the API needs no secret key.
import { createClient } from '@supabase/supabase-js';

const LIMITS = {
  guest: Number(process.env.DAILY_LIMIT_GUEST || 10),
  user: Number(process.env.DAILY_LIMIT_USER || 30),
};

export const dailyLimit = (user) => (user.anonymous ? LIMITS.guest : LIMITS.user);

// Voice clips (Whisper) per day: not questions, but they share Groq's speech-to-text quota.
const VOICE_LIMITS = {
  guest: Number(process.env.VOICE_LIMIT_GUEST || 20),
  user: Number(process.env.VOICE_LIMIT_USER || 60),
};

export const voiceLimit = (user) => (user.anonymous ? VOICE_LIMITS.guest : VOICE_LIMITS.user);

const asUser = (token) =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

// Same calendar day as the SQL function: Atlanta time, YYYY-MM-DD.
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

// When the count starts over: the next midnight in Atlanta (an hour off on DST change days).
export function resetsAt(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(now)
      .map((x) => [x.type, Number(x.value)]),
  );
  const elapsed = ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() + 24 * 3600 * 1000 - elapsed);
}

export async function usedToday(token) {
  const { data, error } = await asUser(token).from('daily_usage').select('count').eq('day', today()).maybeSingle();
  if (error) throw new Error(`daily_usage read failed (migration 0003 run?): ${error.message}`);
  return data?.count ?? 0;
}

export async function bumpUsage(token) {
  const { data, error } = await asUser(token).rpc('bump_daily_usage');
  if (error) throw new Error(`bump_daily_usage failed (migration 0003 run?): ${error.message}`);
  return data;
}

export async function bumpVoice(token) {
  const { data, error } = await asUser(token).rpc('bump_voice_usage');
  if (error) throw new Error(`bump_voice_usage failed (migration 0007 run?): ${error.message}`);
  return data;
}
