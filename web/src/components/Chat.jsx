import { useEffect, useRef, useState } from 'react';

import { streamChat } from '../lib/api.js';
import { createSession, loadMessages, saveTurn, titleFrom } from '../lib/history.js';
import { Panther } from './art.jsx';
import Composer from './Composer.jsx';
import Message from './Message.jsx';

const SUGGESTIONS = [
  'When is the last day to withdraw from a class this semester?',
  'What are the prerequisites for CSC 4350?',
  'How many credit hours does the CS B.S. require?',
  'How do I apply for financial aid?',
];

const HISTORY_SENT = 10; // earlier messages sent with a question (the API takes up to 20)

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

function Empty({ onPick }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-10">
      <Panther className="rise size-12 text-accent" strokeWidth={1.4} />
      <h1 className="rise mt-5 text-[28px] font-semibold tracking-[-0.025em]">How can I help?</h1>
      <p className="mt-2 max-w-md text-balance text-center text-[15px] leading-relaxed text-ink-2">
        Ask about courses, degree requirements, deadlines, financial aid and campus services at Georgia State.
      </p>
      <div className="rise mt-8 grid w-full max-w-2xl gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map((q) => (
          <button
            key={q}
            onClick={() => onPick(q)}
            className="rounded-2xl border border-line px-4 py-3 text-left text-[14px] leading-snug text-ink-2 transition hover:border-transparent hover:bg-fill hover:text-ink"
          >
            {q}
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
    stick.current = true;
    setBusy(true);
    setMessages((ms) => [
      ...ms,
      { role: 'user', content: text, status: 'done' },
      { role: 'assistant', content: '', sources: [], status: 'searching' },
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
          if (d.remaining != null) onUsage(d.remaining);
        },
      });
    } catch (err) {
      if (me.abort.signal.aborted) patch(() => ({ status: 'done', stopped: true }));
      else {
        patch(() => ({ status: 'error', error: err.message }));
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
        .then((updatedAt) => onTurnSaved(sid, updatedAt))
        .catch((err) => console.error('saving chat failed:', err.message));
    }
  }

  function retry() {
    const question = messages.at(-2)?.content;
    setMessages((ms) => ms.slice(0, -2));
    if (question) send(question);
  }

  const lastIndex = messages.length - 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!messages.length && !loading ? (
        <Empty onPick={send} />
      ) : (
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="flex-1 overflow-y-auto"
        >
          <div className="mx-auto max-w-3xl space-y-8 px-5 pb-10 pt-8 md:px-8">
            {messages.map((m, i) => (
              <Message
                key={m.id ?? i}
                message={m}
                onRetry={i === lastIndex && m.status === 'error' && i > 0 && !busy ? retry : undefined}
              />
            ))}
          </div>
        </div>
      )}
      <Composer busy={busy} onSend={send} onStop={() => run.current?.abort.abort()} usage={usage} />
    </div>
  );
}
