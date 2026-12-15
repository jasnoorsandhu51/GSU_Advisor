import { useState } from 'react';

import { continueAsGuest, continueWithGoogle } from '../lib/supabase.js';
import { Panther } from './art.jsx';
import { IconGoogle } from './icons.jsx';

export default function SignIn({ error: redirectError }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(redirectError);

  const run = (kind, fn) => async () => {
    setPending(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
      setPending(null);
    }
  };

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center px-6 pb-16">
      <div className="rise w-full max-w-[22rem] text-center">
        <Panther className="mx-auto size-14 text-accent" strokeWidth={1.4} />
        <p className="mt-5 text-[13px] font-semibold uppercase tracking-[0.14em] text-ink-3">Martin</p>
        <h1 className="mt-2 text-balance text-[28px] font-semibold leading-tight tracking-[-0.025em]">
          Answers about Georgia State, with sources.
        </h1>
        <p className="mt-2 text-balance text-[15px] leading-relaxed text-ink-2">
          Courses, degree requirements, deadlines, financial aid and campus services, answered from official GSU pages.
        </p>

        <div className="mt-9 space-y-2.5">
          <button
            onClick={run('google', continueWithGoogle)}
            disabled={pending !== null}
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-ink text-[15px] font-medium text-bg transition hover:opacity-90 disabled:opacity-60"
          >
            <span className="grid size-5 place-items-center rounded-full bg-white">
              <IconGoogle className="size-3.5" />
            </span>
            {pending === 'google' ? 'Opening Google…' : 'Continue with Google'}
          </button>
          <button
            onClick={run('guest', continueAsGuest)}
            disabled={pending !== null}
            className="h-11 w-full rounded-xl bg-fill text-[15px] font-medium text-ink transition hover:bg-fill-hover disabled:opacity-60"
          >
            {pending === 'guest' ? 'Starting…' : 'Continue as guest'}
          </button>
        </div>
        <p className="mt-3 text-[13px] text-ink-3">Guests can sign in with Google later and keep their chats.</p>

        {error && (
          <p role="alert" className="mt-5 text-sm text-danger">
            {error}
          </p>
        )}
      </div>

      <footer className="absolute inset-x-0 bottom-6 px-6 text-center text-xs text-ink-3">
        Unofficial student project. Not affiliated with or endorsed by Georgia State University.
      </footer>
    </main>
  );
}
