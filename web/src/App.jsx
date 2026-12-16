import { Suspense, lazy, useEffect, useState } from 'react';

import SignIn from './components/SignIn.jsx';
import { supabase, takeRedirectError } from './lib/supabase.js';

const redirectError = takeRedirectError();

// The signed-in app is its own chunk; the sign-in screen prefetches it while idle.
const loadShell = () => import('./components/Shell.jsx');
const Shell = lazy(loadShell);
const PAGES = {
  '/privacy': lazy(() => import('./components/PrivacyPolicy.jsx')),
  '/how-it-works': lazy(() => import('./components/HowItWorks.jsx')),
};

export default function App() {
  // Public pages, no sign-in (Google's consent screen links /privacy).
  const Page = PAGES[window.location.pathname.replace(/\/$/, '')];
  if (Page) {
    return (
      <Suspense fallback={null}>
        <Page />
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
