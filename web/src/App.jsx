import { Suspense, lazy, useEffect, useState } from 'react';

import SignIn from './components/SignIn.jsx';
import { supabase, takeRedirectError } from './lib/supabase.js';

const redirectError = takeRedirectError();

// The signed-in app is its own chunk; the sign-in screen prefetches it while idle.
const loadShell = () => import('./components/Shell.jsx');
const Shell = lazy(loadShell);
const PrivacyPolicy = lazy(() => import('./components/PrivacyPolicy.jsx'));

export default function App() {
  // The one other page; public, so Google's consent screen can link it.
  if (window.location.pathname === '/privacy') {
    return (
      <Suspense fallback={null}>
        <PrivacyPolicy />
      </Suspense>
    );
  }
  return <Main />;
}

function Main() {
  const [session, setSession] = useState(undefined); // undefined while Supabase restores the session

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  if (!session) return <SignIn error={redirectError} prefetch={loadShell} />;
  // Keyed by user: signing in as someone else (or a guest linking Google) starts fresh.
  return (
    <Suspense fallback={null}>
      <Shell key={`${session.user.id}:${session.user.is_anonymous}`} user={session.user} />
    </Suspense>
  );
}
