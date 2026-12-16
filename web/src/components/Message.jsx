import { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { scheduleCrns } from '../lib/replies.js';
import { Panther } from './art.jsx';
import Audit from './Audit.jsx';
import { IconCheck, IconCopy, IconRetry, IconThumbDown, IconThumbUp } from './icons.jsx';

const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

const citedNumbers = (text) => new Set([...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));

// [n] in the answer -> a markdown link the `a` renderer turns into a citation pill.
const linkCitations = (text) => text.replace(/\[(\d+)\](?!\()/g, '[$1](#cite-$1)');

// `schedule`: the schedule builder's table keeps times, CRNs and seats on one line and scrolls sideways on
// phones instead of squeezing every column.
function markdownComponents(sources, schedule = false) {
  return {
    p: (p) => <p className="mb-3 last:mb-0" {...p} />,
    ul: (p) => <ul className="mb-3 list-disc space-y-1 pl-5 last:mb-0 marker:text-ink-3" {...p} />,
    ol: (p) => <ol className="mb-3 list-decimal space-y-1 pl-5 last:mb-0 marker:text-ink-3" {...p} />,
    h1: (p) => <h3 className="mb-2 mt-4 font-semibold first:mt-0" {...p} />,
    h2: (p) => <h3 className="mb-2 mt-4 font-semibold first:mt-0" {...p} />,
    h3: (p) => <h3 className="mb-2 mt-4 font-semibold first:mt-0" {...p} />,
    strong: (p) => <strong className="font-semibold" {...p} />,
    code: (p) => <code className="rounded bg-fill px-1 py-0.5 text-[0.9em]" {...p} />,
    table: (p) => (
      <div className="mb-3 overflow-x-auto rounded-xl border border-line">
        <table className={`w-full text-left text-[14px] ${schedule ? 'min-w-[640px]' : ''}`} {...p} />
      </div>
    ),
    th: (p) => <th className="border-b border-line bg-fill px-3 py-2 font-medium" {...p} />,
    td: (p) => (
      <td
        className={`border-b border-line px-3 py-2 align-top [tr:last-child_&]:border-0 ${schedule ? 'first:min-w-48 not-first:whitespace-nowrap' : ''}`}
        {...p}
      />
    ),
    a: ({ href = '', children }) => {
      const n = href.startsWith('#cite-') && Number(href.slice(6));
      const source = n && sources.find((s) => s.n === n);
      if (n) {
        return (
          <a
            href={source?.url}
            target="_blank"
            rel="noreferrer"
            title={source?.title}
            className="ml-0.5 mr-px inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent-soft px-1 align-[1px] text-[11px] leading-none font-medium tabular-nums text-accent no-underline transition hover:bg-accent hover:text-white"
          >
            {n}
          </a>
        );
      }
      return (
        <a href={href} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
          {children}
        </a>
      );
    },
  };
}

function Sources({ sources, content }) {
  const cited = citedNumbers(content);
  const shown = sources.filter((s) => cited.has(s.n));
  const list = shown.length ? shown : sources;
  if (!list.length) return null;
  return (
    <div className="mt-5">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Sources</p>
      <div className="flex flex-wrap gap-1.5">
        {list.map((s) => (
          <a
            key={s.n}
            href={s.url}
            target="_blank"
            rel="noreferrer"
            title={s.section ? `${s.title} · ${s.section}` : s.title}
            className="flex max-w-full items-center gap-1.5 rounded-full border border-line py-1 pl-1.5 pr-3 text-[12.5px] text-ink-2 transition hover:border-transparent hover:bg-fill hover:text-ink"
          >
            <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-fill text-[11px] font-medium leading-none tabular-nums">
              {s.n}
            </span>
            <span className="truncate">{s.title}</span>
            <span className="hidden shrink-0 text-ink-3 sm:inline">{host(s.url)}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text.replace(/\[(\d+)\]/g, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      onClick={copy}
      className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-ink-3 transition hover:bg-fill hover:text-ink"
    >
      {copied ? <IconCheck className="size-[14px]" /> : <IconCopy className="size-[14px]" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

// PAWS takes one CRN per box: each chip copies its own, "Copy all" the list.
function Crns({ crns }) {
  const [copied, setCopied] = useState(null);
  const copy = async (value) => {
    await navigator.clipboard.writeText(value);
    setCopied(value);
    setTimeout(() => setCopied((c) => (c === value ? null : c)), 1500);
  };
  const all = crns.join(', ');
  return (
    <div className="mt-5">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">CRNs for PAWS</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {crns.map((crn) => (
          <button
            key={crn}
            onClick={() => copy(crn)}
            aria-label={`Copy CRN ${crn}`}
            className="flex items-center gap-1.5 rounded-full border border-line py-1 pl-3 pr-2.5 text-[13px] font-medium tabular-nums text-ink-2 transition hover:border-transparent hover:bg-fill hover:text-ink"
          >
            {crn}
            {copied === crn ? <IconCheck className="size-[13px] text-accent" /> : <IconCopy className="size-[13px] text-ink-3" />}
          </button>
        ))}
        {crns.length > 1 && (
          <button
            onClick={() => copy(all)}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12.5px] text-accent transition hover:bg-accent-soft"
          >
            {copied === all ? <IconCheck className="size-[13px]" /> : null}
            {copied === all ? 'Copied' : 'Copy all'}
          </button>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {copied ? `Copied ${copied}` : ''}
      </span>
    </div>
  );
}

function Feedback({ rating, onRate }) {
  const thumb = (value, label, Icon) => (
    <button
      onClick={() => onRate(value)}
      aria-label={label}
      aria-pressed={rating === value}
      title={label}
      className={`grid size-7 place-items-center rounded-md transition hover:bg-fill ${
        rating === value ? 'text-accent' : 'text-ink-3 hover:text-ink'
      }`}
    >
      <Icon className="size-[15px]" />
    </button>
  );
  return (
    <>
      {thumb(1, 'Helpful', IconThumbUp)}
      {thumb(-1, 'Not helpful', IconThumbDown)}
    </>
  );
}

const WAITING = {
  searching: () => 'Searching GSU pages',
  reading: () => 'Reading your transcript',
  writing: (m) => (m.audit ? 'Writing a summary' : `Reading ${m.sources.length} source${m.sources.length === 1 ? '' : 's'}`),
};

export default function Message({ message: m, onRetry, onRate, followUps = [], onFollowUp }) {
  if (m.role === 'user') {
    return (
      <div className="rise flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-fill px-4 py-2.5 leading-relaxed">
          {m.content}
        </div>
      </div>
    );
  }

  const sources = m.sources ?? [];
  const waiting = !m.content && m.status in WAITING;
  const crns = m.status === 'done' && m.content ? scheduleCrns(m.content) : [];
  return (
    <div className="rise leading-7">
      <div className="mb-2 flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-full bg-accent-soft text-accent">
          <Panther className="size-[15px]" strokeWidth={2} />
        </span>
        <span className="text-[13px] font-semibold">Martin</span>
      </div>
      {m.audit && <Audit audit={m.audit} animate={m.fresh} />}
      {m.unsaved && (
        <p className="mb-3 text-[12.5px] text-ink-3">Not saved to your history, and neither is the rest of this chat.</p>
      )}

      {waiting && <p className="shimmer text-[14px] font-medium">{WAITING[m.status]({ ...m, sources })}</p>}

      {m.content && (
        <div className="break-words">
          <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents(sources, crns.length > 0)}>
            {linkCitations(m.content)}
          </Markdown>
        </div>
      )}

      {m.stopped && <p className="mt-1 text-[13px] text-ink-3">{m.content ? 'Stopped.' : 'Stopped before answering.'}</p>}

      {m.status === 'error' && (
        <div className="flex flex-wrap items-center gap-3 text-[14px]">
          <span className="text-danger">{m.error}</span>
          {onRetry && (
            <button
              onClick={onRetry}
              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-ink-2 transition hover:bg-fill hover:text-ink"
            >
              <IconRetry className="size-[14px]" /> Try again
            </button>
          )}
        </div>
      )}

      {m.status === 'done' && m.content && (
        <>
          {crns.length > 0 && <Crns crns={crns} />}
          <Sources sources={sources} content={m.content} />
          <div className="-ml-1.5 mt-2 flex items-center gap-0.5">
            <CopyButton text={m.content} />
            {onRate && sources.length > 0 && <Feedback rating={m.rating} onRate={onRate} />}
          </div>
          {followUps.length > 0 && (
            <div className="rise mt-3 flex flex-wrap gap-2" aria-label="Suggested follow-ups" role="group">
              {followUps.map((q) => (
                <button
                  key={q}
                  onClick={() => onFollowUp(q)}
                  className="rounded-full border border-line px-3.5 py-1.5 text-[13.5px] leading-snug text-ink-2 transition hover:border-transparent hover:bg-fill hover:text-ink"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
