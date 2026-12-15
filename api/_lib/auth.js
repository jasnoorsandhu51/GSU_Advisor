// Every API call needs a Supabase session (guests get one through anonymous sign-in),
// so the free-tier LLM quota is tied to a user and can be rate limited per user.
import { createClient } from '@supabase/supabase-js';

let supabase;

export async function requireUser(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ error: 'Sign in (or continue as guest) first.' });
  supabase ??= createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims?.sub) return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  req.user = { id: data.claims.sub, anonymous: Boolean(data.claims.is_anonymous) };
  req.token = token;
  next();
}
