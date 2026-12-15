// The transcript check checklist (api/_lib/audit.js output), shown above Martin's summary.
import { IconCheck, IconDoc } from './icons.jsx';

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

function Row({ status, label, detail }) {
  const shown = STATUS[status] ?? STATUS.in_progress; // checks saved before statuses existed
  return (
    <li className="flex items-start gap-2.5 py-1">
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

function Area({ area }) {
  const { status } = area;
  const e = area.electives;
  return (
    <details className="group border-t border-line first:border-0" open={status === 'missing'}>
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

export default function Audit({ audit: a }) {
  const pct = (n) => `${Math.min(100, (n / a.hours.needed) * 100)}%`;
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
            <span className="font-semibold text-ink">{a.hours.done}</span>
            {a.hours.inProgress > 0 && ` + ${a.hours.inProgress} in progress`} / {a.hours.needed}
          </span>
        </div>
        <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-fill" role="presentation">
          <div className="bg-accent" style={{ width: pct(a.hours.done) }} />
          <div className="bg-accent/35" style={{ width: pct(Math.min(a.hours.inProgress, a.hours.needed - a.hours.done)) }} />
        </div>
        <div className="mt-3 flex gap-2 text-[12.5px]">
          {a.gpa.institutional != null && (
            <span className="rounded-full bg-fill px-2.5 py-1 text-ink-2">
              GPA <span className="font-semibold tabular-nums text-ink">{a.gpa.institutional.toFixed(2)}</span>
            </span>
          )}
          {a.gpa.major != null && (
            <span className="rounded-full bg-fill px-2.5 py-1 text-ink-2">
              Major GPA <span className="font-semibold tabular-nums text-ink">{a.gpa.major.toFixed(2)}</span>
            </span>
          )}
        </div>
      </div>

      <div className="mt-3">
        {a.areas.map((area) => (
          <Area key={area.id} area={area} />
        ))}
      </div>

      <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Degree rules</p>
      <ul className="text-[13.5px]">
        {a.checks.map((c) => (
          <Row key={c.id} status={c.status} label={c.label} detail={c.detail} />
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
