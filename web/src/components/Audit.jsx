// The transcript check checklist (api/_lib/audit.js output), shown above Martin's summary.
// A check that just arrived plays in: the hours bar fills, numbers count up, rows rise one after another.
// From history, or with reduced motion, it shows as is.
import { useEffect, useState } from 'react';

import { IconCheck, IconDoc } from './icons.jsx';

const DURATION = 900;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// 0 -> target with an ease-out, or target straight away when not animating.
function useCountUp(target, run) {
  const [value, setValue] = useState(run ? 0 : target);
  useEffect(() => {
    if (!run) {
      setValue(target);
      return;
    }
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, now - start) / DURATION); // a frame's timestamp can precede `start`
      setValue(t === 1 ? target : target * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, run]);
  return value;
}

// Rows rise in turn after the bar starts filling.
const stagger = (run, i) => (run ? { className: 'rise', style: { animationDelay: `${250 + i * 60}ms` } } : {});

const STATUS = {
  done: { text: 'Done', className: 'text-accent' },
  ok: { text: 'Met', className: 'text-accent' },
  in_progress: { text: 'In progress', className: 'text-ink-2' },
  pending: { text: 'If current courses pass', className: 'text-ink-2' },
  missing: { text: 'Missing', className: 'text-danger' },
  warn: { text: 'Not met', className: 'text-danger' },
};

function Mark({ status }) {
  if (status === 'done' || status === 'ok') {
    return (
      <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
        <IconCheck className="size-3" />
      </span>
    );
  }
  if (status === 'in_progress' || status === 'pending') {
    return <span className="size-[18px] shrink-0 rounded-full border-[1.5px] border-dashed border-ink-3" />;
  }
  return <span className="grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] border-danger/60" />;
}

const VERDICT = {
  complete: 'All requirements met',
  on_track: 'On track: everything is covered once your current courses pass',
  remaining: 'Some requirements are still missing',
};

function Row({ status, label, detail, reveal = {} }) {
  const shown = STATUS[status] ?? STATUS.in_progress; // checks saved before statuses existed
  return (
    <li className={`flex items-start gap-2.5 py-1 ${reveal.className ?? ''}`} style={reveal.style}>
      <span className="mt-[3px]">
        <Mark status={status} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-ink">{label}</span>
        {detail && <span className="block text-[12.5px] leading-snug text-ink-3">{detail}</span>}
      </span>
      <span className={`shrink-0 text-[12px] ${shown.className}`}>{shown.text}</span>
    </li>
  );
}

const hours = (done, inProgress, needed) => `${done}${inProgress ? ` + ${inProgress}` : ''} / ${needed} h`;

function Area({ area, reveal = {} }) {
  const { status } = area;
  const e = area.electives;
  return (
    <details className={`group border-t border-line first:border-0 ${reveal.className ?? ''}`} style={reveal.style} open={status === 'missing'}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 py-2.5 [&::-webkit-details-marker]:hidden">
        <Mark status={status} />
        <span className="flex-1 font-medium">{area.name}</span>
        <span className="text-[12.5px] tabular-nums text-ink-3">{hours(area.done, area.inProgress, area.needed)}</span>
        <span className="text-ink-3 transition group-open:rotate-90" aria-hidden="true">
          ›
        </span>
      </summary>
      <ul className="mb-2 ml-7 text-[13.5px]">
        {area.items.map((it) => (
          <Row
            key={it.label}
            status={it.status}
            label={it.label}
            detail={it.missing.length ? `Needs ${it.missing.join(', ')}` : it.courses.join(', ')}
          />
        ))}
        {e && (
          <Row
            status={e.status}
            label={e.label}
            detail={[
              hours(e.done, e.inProgress, e.needed),
              e.minCourses && `${e.count} of ${e.minCourses} courses`,
              e.courses.map((c) => (c.status === 'done' ? c.code : `${c.code} (in progress)`)).join(', '),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        )}
      </ul>
    </details>
  );
}

export default function Audit({ audit: a, animate = false }) {
  const [run] = useState(() => animate && !reducedMotion());
  const [filled, setFilled] = useState(!run);
  useEffect(() => {
    if (!run) return;
    const frame = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(frame);
  }, [run]);
  const done = useCountUp(a.hours.done, run);
  const gpa = useCountUp(a.gpa.institutional ?? 0, run);
  const majorGpa = useCountUp(a.gpa.major ?? 0, run);
  const pct = (n) => (filled ? `${Math.min(100, (n / a.hours.needed) * 100)}%` : '0%');
  const bar = 'transition-[width] duration-[900ms] ease-out';
  return (
    <section className="mb-4 rounded-2xl border border-line p-4 text-[14px] leading-snug" aria-label="Transcript check">
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-fill text-ink-2">
          <IconDoc />
        </span>
        <div className="min-w-0">
          <p className="font-semibold">Transcript check · {a.program}</p>
          <p className="text-[12.5px] text-ink-3">{a.catalog} · unofficial estimate</p>
          {a.verdict && <p className={`mt-1.5 text-[13px] font-medium ${a.verdict === 'remaining' ? 'text-danger' : 'text-accent'}`}>{VERDICT[a.verdict]}</p>}
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="text-ink-2">Degree hours</span>
          <span className="tabular-nums text-ink-2">
            <span className="font-semibold text-ink">{done === a.hours.done ? done : Math.round(done)}</span>
            {a.hours.inProgress > 0 && ` + ${a.hours.inProgress} in progress`} / {a.hours.needed}
          </span>
        </div>
        <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-fill" role="presentation">
          <div className={`bg-accent ${bar}`} style={{ width: pct(a.hours.done) }} />
          <div className={`bg-accent/35 ${bar} delay-200`} style={{ width: pct(Math.min(a.hours.inProgress, a.hours.needed - a.hours.done)) }} />
        </div>
        <div className="mt-3 flex gap-2 text-[12.5px]">
          {a.gpa.institutional != null && (
            <span className="rounded-full bg-fill px-2.5 py-1 text-ink-2">
              GPA <span className="font-semibold tabular-nums text-ink">{gpa.toFixed(2)}</span>
            </span>
          )}
          {a.gpa.major != null && (
            <span className="rounded-full bg-fill px-2.5 py-1 text-ink-2">
              Major GPA <span className="font-semibold tabular-nums text-ink">{majorGpa.toFixed(2)}</span>
            </span>
          )}
        </div>
      </div>

      <div className="mt-3">
        {a.areas.map((area, i) => (
          <Area key={area.id} area={area} reveal={stagger(run, i)} />
        ))}
      </div>

      <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Degree rules</p>
      <ul className="text-[13.5px]">
        {a.checks.map((c, i) => (
          <Row key={c.id} status={c.status} label={c.label} detail={c.detail} reveal={stagger(run, a.areas.length + i)} />
        ))}
      </ul>

      <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[12px] leading-snug text-ink-3">
        {a.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
        <li>
          <a href={a.source} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
            Catalog: {a.program}
          </a>
        </li>
      </ul>
    </section>
  );
}
