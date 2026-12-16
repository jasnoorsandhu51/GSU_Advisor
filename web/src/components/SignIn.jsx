import { useEffect, useRef, useState } from 'react';

import { captchaToken, preloadCaptcha } from '../lib/captcha.js';
import { continueAsGuest, continueWithGoogle } from '../lib/supabase.js';
import { Panther } from './art.jsx';
import { IconBook, IconGoogle, IconLink, IconUser } from './icons.jsx';

const POINTS = [
  { Icon: IconBook, title: 'Grounded in GSU pages', text: 'The catalog, academic calendar, financial aid and student services.' },
  { Icon: IconLink, title: 'Cited, every time', text: 'Each answer links the exact pages it was built from.' },
  { Icon: IconUser, title: 'Free to try', text: 'Start as a guest. Sign in with Google to keep your history.' },
];

const DISCLAIMER = 'Unofficial student project. Not affiliated with or endorsed by Georgia State University.';

const PageLinks = () => (
  <>
    <a href="/how-it-works" className="underline underline-offset-2 transition hover:text-ink">
      How it works
    </a>{' '}
    ·{' '}
    <a href="/privacy" className="underline underline-offset-2 transition hover:text-ink">
      Privacy
    </a>
  </>
);

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <Panther className="size-7 text-accent" strokeWidth={1.7} />
      <span className="text-[16px] font-semibold tracking-[-0.01em]">GSU Advisor</span>
    </div>
  );
}

export default function SignIn({ error: redirectError, prefetch }) {
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(redirectError);
  const captchaBox = useRef(null);

  // While the visitor reads, fetch the app and the bot-check script so either button is instant.
  useEffect(() => {
    preloadCaptcha();
    const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500));
    idle(() => prefetch?.());
  }, [prefetch]);

  const guest = async () => continueAsGuest(await captchaToken(captchaBox.current));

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
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      {/* Product side (desktop) */}
      <section className="relative hidden overflow-hidden border-r border-line bg-elev p-14 lg:flex lg:flex-col lg:justify-between">
        <Brand />
        <div className="rise relative max-w-[32rem]">
          <h1 className="text-balance text-[46px] font-semibold leading-[1.04] tracking-[-0.035em]">
            Answers about Georgia State, with sources.
          </h1>
          <p className="mt-5 max-w-[28rem] text-[17px] leading-relaxed text-ink-2">
            Ask Martin about courses, degree requirements, deadlines, financial aid and campus services.
          </p>
          <ul className="mt-11 space-y-5">
            {POINTS.map(({ Icon, title, text }) => (
              <li key={title} className="flex gap-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-line bg-bg text-accent">
                  <Icon className="size-[18px]" />
                </span>
                <span>
                  <span className="block text-[15px] font-medium">{title}</span>
                  <span className="block text-[14px] leading-snug text-ink-2">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-[12px] text-ink-3">
          {DISCLAIMER} <PageLinks />
        </p>
        {/* Line art: one oversized panther, barely there, bleeding off the corner. */}
        <Panther
          className="pointer-events-none absolute -bottom-28 -right-24 size-[440px] text-accent opacity-[0.055] dark:opacity-[0.09]"
          strokeWidth={0.45}
        />
      </section>

      {/* Sign-in side */}
      <section className="flex flex-col px-6 py-10 sm:px-10">
        <div className="lg:hidden">
          <Brand />
        </div>
        <div className="rise m-auto w-full max-w-[21rem] py-10">
          <div className="lg:hidden">
            <h1 className="text-balance text-[30px] font-semibold leading-[1.1] tracking-[-0.03em]">
              Answers about Georgia State, with sources.
            </h1>
            <p className="mb-10 mt-3 text-[15px] leading-relaxed text-ink-2">
              Courses, degree requirements, deadlines, financial aid and campus services, from official GSU pages.
            </p>
          </div>

          <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Get started</h2>
          <p className="mt-1.5 text-[14.5px] leading-snug text-ink-2">
            Sign in to keep your chats across devices, or try it first as a guest.
          </p>

          <div className="mt-7 space-y-2.5">
            <button
              onClick={run('google', continueWithGoogle)}
              disabled={pending !== null}
              className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-ink text-[15px] font-medium text-bg shadow-[0_1px_2px_rgb(0_0_0/0.12)] transition hover:opacity-90 active:scale-[0.99] disabled:opacity-60"
            >
              <span className="grid size-5 place-items-center rounded-full bg-white">
                <IconGoogle className="size-3.5" />
              </span>
              {pending === 'google' ? 'Opening Google…' : 'Continue with Google'}
            </button>
            <button
              onClick={run('guest', guest)}
              disabled={pending !== null}
              className="h-11 w-full rounded-xl border border-line bg-bg text-[15px] font-medium text-ink transition hover:bg-fill active:scale-[0.99] disabled:opacity-60"
            >
              {pending === 'guest' ? 'Starting…' : 'Continue as guest'}
            </button>
          </div>

          <div ref={captchaBox} className="mt-4 flex justify-center empty:hidden" />
          {error && (
            <p role="alert" className="mt-4 rounded-xl bg-danger/8 px-3.5 py-2.5 text-[13.5px] leading-snug text-danger">
              {error}
            </p>
          )}

          <p className="mt-6 text-[12.5px] leading-snug text-ink-3">
            Guest chats move to your account if you sign in with Google later.
          </p>
        </div>
        <p className="text-center text-[12px] text-ink-3 lg:hidden">
          {DISCLAIMER} <PageLinks />
        </p>
      </section>
    </main>
  );
}
