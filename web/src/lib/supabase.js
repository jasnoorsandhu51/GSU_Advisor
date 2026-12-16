import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

const google = { provider: 'google', options: { redirectTo: window.location.origin } };

export async function continueAsGuest(captchaToken) {
  const { error } = await supabase.auth.signInAnonymously({ options: { captchaToken } });
  if (error) throw error;
}

// A guest who picks Google keeps their chats: the Google identity is linked to the guest user.
// If linking is off (or fails), fall back to a plain Google sign-in.
export async function continueWithGoogle() {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.is_anonymous) {
    const { error } = await supabase.auth.linkIdentity(google);
    if (!error) return;
  }
  const { error } = await supabase.auth.signInWithOAuth(google);
  if (error) throw error;
}

// After an OAuth redirect: read (and clear) an error Supabase put in the URL.
// A returning Google user who started as a guest can't be linked: sign them in instead.
export function takeRedirectError() {
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
  const code = params.get('error_code');
  const message = params.get('error_description');
  if (!code && !message) return null;
  window.history.replaceState(null, '', window.location.pathname);
  if (code === 'identity_already_exists') {
    supabase.auth.signInWithOAuth(google);
    return null;
  }
  return message?.replace(/\+/g, ' ') || 'Sign-in failed. Please try again.';
}

// "Delete all my data": removes the auth user (migration 0007), which cascades to every chat,
// message, transcript check, rating and usage row. The server session is already gone, so sign out locally.
export async function deleteAccount() {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' });
}
