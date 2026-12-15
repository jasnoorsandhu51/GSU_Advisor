import { useEffect, useRef, useState } from 'react';

import { streamChat } from '../lib/api.js';
import { createSession, loadMessages, rateMessage, saveTurn, titleFrom } from '../lib/history.js';
import { dialogOpen } from '../lib/keys.js';
import { Panther } from './art.jsx';
import Composer from './Composer.jsx';
import { IconAid, IconBook, IconCalendar, IconCap } from './icons.jsx';
import Message from './Message.jsx';
import { useToast } from './Toast.jsx';

const SUGGESTIONS = [
  { label: 'Deadlines', Icon: IconCalendar, q: 'When is the last day to withdraw from a class this semester?' },
  { label: 'Courses', Icon: IconBook, q: 'What are the prerequisites for CSC 4350?' },
  { label: 'Degree', Icon: IconCap, q: 'How many credit hours does the CS B.S. require?' },
  { label: 'Financial aid', Icon: IconAid, q: 'How do I apply for financial aid?' },
];

const HISTORY_SENT = 10; // earlier messages sent with a question (the API takes up to 20)

// Plain text for screen readers: no citation markers or markdown symbols.
const spoken = (text) => text.replace(/\[\d+\]/g, '').replace(/[*_#`>|]+/g, '').replace(/\s+/g, ' ').trim();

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
function Empty({ composer, onPick }) {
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
        {SUGGESTIONS.map(({ label, Icon, q }) => (
          <button
            key={q}
            onClick={() => onPick(q)}
            className="group flex flex-col items-start rounded-2xl border border-line bg-bg p-4 text-left transition hover:border-transparent hover:bg-fill"
          >
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-3 transition group-hover:text-accent">
              <Icon className="size-[14px]" />
              {label}
            </span>
            <span className="mt-1.5 block text-[14px] leading-snug text-ink">{q}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Chat({ sessionId, onSessionCreated, onTurnSaved, usage, onUsage }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = useRef(null); // the in-flight question; stale runs can't touch the screen
  const ownSession = useRef(null); // created by this view mid-question: don't reload it
  const scroller = useRef(null);
  const stick = useRef(true);
  const [announcement, setAnnouncement] = useState('');
  const toast = useToast();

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
  }, [sessionId]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function send(raw) {
    const text = raw.trim();
    if (!text || busy) return;
    const history = [...conversation(messages), { role: 'user', content: text }].slice(-HISTORY_SENT - 1);
    const me = { abort: new AbortController() };
    run.current = me;
    const patch = (fn) =>
      run.current === me && setMessages((ms) => [...ms.slice(0, -1), { ...ms.at(-1), ...fn(ms.at(-1)) }]);

    const question = { content: text, at: new Date().toISOString() };
    let answer = '';
    let sources = [];
    let sid = sessionId;
    const keys = { question: crypto.randomUUID(), answer: crypto.randomUUID() };
    stick.current = true;
    setBusy(true);
    setAnnouncement('Searching GSU pages');
    setMessages((ms) => [
      ...ms,
      { key: keys.question, role: 'user', content: text, status: 'done' },
      { key: keys.answer, role: 'assistant', content: '', sources: [], status: 'searching' },
    ]);

    try {
      if (!sid) {
        const s = await createSession(titleFrom(text));
        sid = s.id;
        ownSession.current = sid;
        onSessionCreated(s);
      }
      await streamChat(history, {
        signal: me.abort.signal,
        onSources: (s) => {
          sources = s;
          patch(() => ({ sources: s, status: 'writing' }));
        },
        onDelta: (t) => {
          answer += t;
          patch((m) => ({ content: m.content + t, status: 'writing' }));
        },
        onDone: (d) => {
          patch(() => ({ status: 'done' }));
          if (run.current === me) setAnnouncement(`Martin: ${spoken(answer)}`);
          if (d.remaining != null) onUsage(d.remaining);
        },
      });
    } catch (err) {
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

    if (sid && answer) {
      saveTurn(sid, question, { content: answer, sources, at: new Date().toISOString() })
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
  const composer = <Composer busy={busy} onSend={send} onStop={() => run.current?.abort.abort()} usage={usage} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!messages.length && !loading ? (
        <Empty composer={composer} onPick={send} />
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
                  onRetry={i === lastIndex && m.status === 'error' && i > 0 && !busy ? retry : undefined}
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
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
