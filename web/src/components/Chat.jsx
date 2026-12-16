import { useEffect, useRef, useState } from 'react';

import { streamChat, streamTranscript } from '../lib/api.js';
import { createSession, loadMessages, rateMessage, saveTurn, titleFrom } from '../lib/history.js';
import { dialogOpen } from '../lib/keys.js';
import { savesTranscripts } from '../lib/prefs.js';
import { followUps } from '../lib/replies.js';
import { Panther } from './art.jsx';
import Composer from './Composer.jsx';
import { IconAid, IconBook, IconCalendar, IconCap, IconDoc } from './icons.jsx';
import Message from './Message.jsx';
import { useToast } from './Toast.jsx';

const SUGGESTIONS = [
  { label: 'Deadlines', Icon: IconCalendar, q: 'When is the last day to withdraw from a class this semester?' },
  { label: 'Courses', Icon: IconBook, q: 'What are the prerequisites for CSC 4350?' },
  { label: 'Degree', Icon: IconCap, q: 'How many credit hours does the CS B.S. require?' },
  { label: 'Financial aid', Icon: IconAid, q: 'How do I apply for financial aid?' },
];

// Plain text for the screen-reader announcement: no citation markers or markdown symbols.
const plain = (text) => text.replace(/\[\d+\]/g, '').replace(/[*_#`>|]+/g, '').replace(/\s+/g, ' ').trim();

const HISTORY_SENT = 10; // earlier messages sent with a question (the API takes up to 20)
const TRANSCRIPT_QUESTION = 'Check my transcript against the Computer Science B.S. requirements.';

// Completed turns only: a question whose answer failed or was stopped empty is left out.
function conversation(messages) {
  const out = [];
  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    const next = messages[i + 1];
    if (m.role === 'user' && next && (next.status === 'error' || !next.content)) {
      i += 1;
      continue;
    }
    if (m.content && m.status !== 'error') out.push({ role: m.role, content: m.content });
  }
  return out;
}

// New chat: heading, composer and suggestions sit together in the middle of the screen.
function Empty({ composer, onPick, onAttach }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10">
      <div className="rise flex flex-col items-center px-2 text-center">
        <Panther className="size-11 text-accent" strokeWidth={1.4} />
        <h1 className="mt-4 text-[30px] font-semibold tracking-[-0.03em]">How can I help?</h1>
        <p className="mt-1.5 max-w-md text-balance text-[15px] leading-relaxed text-ink-2">
          Ask about courses, degree requirements, deadlines, financial aid and campus services at Georgia State.
        </p>
      </div>
      <div className="mt-7 w-full">{composer}</div>
      <div className="rise mt-3 grid w-full max-w-3xl gap-2.5 px-4 sm:grid-cols-2 md:px-0">
        {SUGGESTIONS.map(({ label, Icon, q }, i) => (
          <button
            key={q}
            onClick={() => onPick(q)}
            // Phones show two, so the transcript card stays in view.
            className={`group ${i >= 2 ? 'hidden sm:flex' : 'flex'} flex-col items-start rounded-2xl border border-line bg-bg p-4 text-left transition hover:border-transparent hover:bg-fill`}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-3 transition group-hover:text-accent">
              <Icon className="size-[14px]" />
              {label}
            </span>
            <span className="mt-1.5 block text-[14px] leading-snug text-ink">{q}</span>
          </button>
        ))}
        <button
          onClick={onAttach}
          className="group flex items-center gap-3.5 rounded-2xl border border-line bg-bg p-4 text-left transition hover:border-transparent hover:bg-fill sm:col-span-2"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <IconDoc className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] font-medium text-ink">Check my transcript</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-ink-2">
              See what's left for the CS B.S. Upload or drop your unofficial transcript PDF from PAWS: it's read in memory and never stored.
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}

// `resetKey` changes on "New chat", so an unsaved chat (which has no session id) can be cleared too.
export default function Chat({ sessionId, resetKey, onSessionCreated, onTurnSaved, usage, onUsage }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = useRef(null); // the in-flight question; stale runs can't touch the screen
  const ownSession = useRef(null); // created by this view mid-question: don't reload it
  const unsaved = useRef(false); // an unsaved transcript check happened here: nothing after it is saved either
  const scroller = useRef(null);
  const stick = useRef(true);
  const [announcement, setAnnouncement] = useState('');
  const [dragging, setDragging] = useState(false);
  const picker = useRef(null);
  const onFile = useRef(null); // the current checkTranscript, for the window-level drop handler
  const toast = useToast();

  // A file dragged anywhere over the window can be dropped to check it. Without this, dropping a PDF
  // outside the chat would make the browser open it in place of the app.
  useEffect(() => {
    let depth = 0;
    const files = (e) => e.dataTransfer?.types?.includes('Files');
    const enter = (e) => {
      if (!files(e)) return;
      e.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const over = (e) => files(e) && e.preventDefault();
    const leave = (e) => {
      if (!files(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) onFile.current(file);
    };
    const events = { dragenter: enter, dragover: over, dragleave: leave, drop };
    for (const [name, fn] of Object.entries(events)) window.addEventListener(name, fn);
    return () => {
      for (const [name, fn] of Object.entries(events)) window.removeEventListener(name, fn);
    };
  }, []);

  // Esc stops the answer being written (unless a dialog has the keyboard).
  useEffect(() => {
    if (!busy) return;
    const onKey = (e) => e.key === 'Escape' && !dialogOpen() && run.current?.abort.abort();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);

  useEffect(() => {
    if (sessionId && sessionId === ownSession.current) return;
    run.current?.abort.abort();
    run.current = null;
    ownSession.current = null;
    unsaved.current = false;
    setBusy(false);
    stick.current = true;
    if (!sessionId) {
      setMessages([]);
      return;
    }
    let live = true;
    setLoading(true);
    setMessages([]);
    loadMessages(sessionId)
      .then((rows) => live && setMessages(rows.map((r) => ({ ...r, status: 'done' }))))
      .catch(() => live && setMessages([{ role: 'assistant', content: '', status: 'error', error: "Couldn't load this chat." }]))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [sessionId, resetKey]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function send(raw) {
    const text = raw.trim();
    if (!text || busy) return;
    const history = [...conversation(messages), { role: 'user', content: text }].slice(-HISTORY_SENT - 1);
    const audit = messages.findLast((m) => m.audit)?.audit;
    turn({ text, status: 'searching', announce: 'Searching GSU pages', request: (h) => streamChat(history, { ...h, audit }) });
  }

  // The PDF goes to the API and is dropped there; only the audit and the summary are kept in history,
  // unless saving transcript checks is turned off (Privacy settings): then the check and the rest of
  // this chat stay on screen only, since follow-up answers are built from the student's record.
  function checkTranscript(file) {
    if (busy) return toast('Wait for this answer to finish, then drop your transcript again.');
    if (usage?.remaining === 0) return toast('No questions left today: a transcript check counts as one.');
    if (file.type !== 'application/pdf') return toast('Upload your transcript as a PDF.');
    if (file.size > 2 * 1024 * 1024) return toast('That file is too large for a transcript (max 2 MB).');
    turn({
      text: TRANSCRIPT_QUESTION,
      status: 'reading',
      announce: 'Checking your transcript',
      retryable: false, // the file isn't kept, so there's nothing to resend
      save: savesTranscripts(),
      request: (h) => streamTranscript(file, h),
    });
  }
  onFile.current = checkTranscript;

  // One question and its streamed answer: shows both, saves both to history once the answer is complete.
  async function turn({ text, status, announce, retryable = true, save = true, request }) {
    if (!save) unsaved.current = true;
    const keep = !unsaved.current;
    const me = { abort: new AbortController() };
    run.current = me;
    const patch = (fn) =>
      run.current === me && setMessages((ms) => [...ms.slice(0, -1), { ...ms.at(-1), ...fn(ms.at(-1)) }]);
    // Streamed text is applied once per frame, not once per token: long answers re-render far less.
    let pending = '';
    let frame = 0;
    const flush = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!pending) return;
      const t = pending;
      pending = '';
      patch((m) => ({ content: m.content + t, status: 'writing' }));
    };

    const question = { content: text, at: new Date().toISOString() };
    let answer = '';
    let sources = [];
    let audit = null;
    let sid = sessionId;
    const keys = { question: crypto.randomUUID(), answer: crypto.randomUUID() };
    stick.current = true;
    setBusy(true);
    setAnnouncement(announce);
    setMessages((ms) => [
      ...ms,
      { key: keys.question, role: 'user', content: text, status: 'done' },
      { key: keys.answer, role: 'assistant', content: '', sources: [], status, retryable, unsaved: !save },
    ]);

    try {
      if (!sid && keep) {
        const s = await createSession(titleFrom(text));
        sid = s.id;
        ownSession.current = sid;
        onSessionCreated(s);
      }
      await request({
        signal: me.abort.signal,
        onAudit: (a) => {
          audit = a;
          patch(() => ({ audit: a, fresh: true, status: 'writing' }));
        },
        onSources: (s) => {
          sources = s;
          patch(() => ({ sources: s, status: 'writing' }));
        },
        onDelta: (t) => {
          answer += t;
          pending += t;
          frame ||= requestAnimationFrame(flush);
        },
        onDone: (d) => {
          flush();
          patch(() => ({ status: 'done' }));
          if (run.current === me) setAnnouncement(`Martin: ${plain(answer)}`);
          if (d.remaining != null) onUsage(d.remaining);
        },
      });
    } catch (err) {
      flush();
      if (me.abort.signal.aborted) patch(() => ({ status: 'done', stopped: true }));
      else {
        patch(() => ({ status: 'error', error: err.message }));
        if (run.current === me) setAnnouncement(err.message);
        if (err.remaining === 0) onUsage(0);
      }
    } finally {
      if (run.current === me) {
        run.current = null;
        setBusy(false);
      }
    }

    if (keep && sid && answer) {
      saveTurn(sid, question, { content: answer, sources, audit, at: new Date().toISOString() })
        .then(({ updatedAt, questionId, answerId }) => {
          onTurnSaved(sid, updatedAt);
          const ids = { [keys.question]: questionId, [keys.answer]: answerId };
          setMessages((ms) => ms.map((m) => (m.key in ids ? { ...m, id: ids[m.key] } : m)));
        })
        .catch(() => toast("This answer couldn't be saved to your history."));
    }
  }

  async function rate(message, value) {
    const rating = message.rating === value ? null : value; // clicking the same thumb again clears it
    const set = (r) => setMessages((ms) => ms.map((m) => (m.id === message.id ? { ...m, rating: r } : m)));
    set(rating);
    try {
      await rateMessage(message.id, rating);
    } catch {
      set(message.rating ?? null);
      toast("Couldn't save your feedback. Please try again.");
    }
  }

  function retry() {
    const question = messages.at(-2)?.content;
    setMessages((ms) => ms.slice(0, -2));
    if (question) send(question);
  }

  const lastIndex = messages.length - 1;
  const attach = () => picker.current.click();
  const chips = !busy && usage?.remaining !== 0 && messages.length ? followUps(messages[lastIndex]) : [];
  const composer = (
    <Composer busy={busy} onSend={send} onAttach={attach} onStop={() => run.current?.abort.abort()} usage={usage} />
  );
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <input
        ref={picker}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) checkTranscript(f);
        }}
      />
      {!messages.length && !loading ? (
        <Empty composer={composer} onPick={send} onAttach={attach} />
      ) : (
        <>
          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
            className="flex-1 overflow-y-auto"
          >
            <div className="mx-auto max-w-3xl space-y-9 px-5 pb-12 pt-6 md:px-8">
              {messages.map((m, i) => (
                <Message
                  key={m.key ?? m.id ?? i}
                  message={m}
                  onRate={m.id ? (value) => rate(m, value) : undefined}
                  onRetry={i === lastIndex && m.status === 'error' && m.retryable !== false && i > 0 && !busy ? retry : undefined}
                  followUps={i === lastIndex ? chips : []}
                  onFollowUp={send}
                />
              ))}
            </div>
          </div>
          {/* Answers fade out under the composer instead of being cut off. */}
          <div className="relative">
            <div className="pointer-events-none absolute inset-x-0 -top-10 h-10 bg-linear-to-t from-bg to-transparent" />
            {composer}
          </div>
        </>
      )}
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-10 grid animate-[fade_0.15s_ease-out] place-items-center rounded-3xl border-2 border-dashed border-accent/50 bg-bg/85 backdrop-blur-sm">
          <div className="flex flex-col items-center text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
              <IconDoc className="size-6" />
            </span>
            <p className="mt-3 text-[16px] font-semibold">Drop your transcript to check it</p>
            <p className="mt-1 text-[13px] text-ink-2">Unofficial transcript PDF from PAWS · read in memory, never stored</p>
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
