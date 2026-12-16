// Shared layout for the public pages (/privacy, /how-it-works): brand link, title, sections.
import { Panther } from './art.jsx';

export const REPO = 'https://github.com/jasnoorsandhu51/GSU_Advisor';

export const A = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
    {children}
  </a>
);

export function Section({ title, children }) {
  return (
    <section className="mt-12">
      <h2 className="text-[19px] font-semibold tracking-[-0.015em]">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2 [&_li]:mt-2 [&_strong]:font-medium [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:marker:text-ink-3">
        {children}
      </div>
    </section>
  );
}

export function Page({ title, meta, intro, children }) {
  return (
    <main className="mx-auto max-w-2xl px-6 pb-20 pt-10 sm:pt-14">
      <a href="/" className="inline-flex items-center gap-2.5">
        <Panther className="size-7 text-accent" strokeWidth={1.7} />
        <span className="text-[16px] font-semibold tracking-[-0.01em] text-ink">GSU Advisor</span>
      </a>
      <h1 className="mt-12 text-[34px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
      {meta && <p className="mt-2 text-[14px] text-ink-3">{meta}</p>}
      <p className="mt-6 text-[15px] leading-relaxed text-ink-2">{intro}</p>
      {children}
      <footer className="mt-16 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-6 text-[13px] text-ink-3">
        <a href="/" className="transition hover:text-ink">
          Open GSU Advisor
        </a>
        <a href="/how-it-works" className="transition hover:text-ink">
          How it works
        </a>
        <a href="/privacy" className="transition hover:text-ink">
          Privacy
        </a>
        <a href={REPO} target="_blank" rel="noreferrer" className="transition hover:text-ink">
          GitHub
        </a>
      </footer>
    </main>
  );
}
