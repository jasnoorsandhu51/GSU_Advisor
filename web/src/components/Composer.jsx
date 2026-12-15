import { useLayoutEffect, useRef, useState } from 'react';

import { IconArrowUp, IconStop } from './icons.jsx';

export default function Composer({ busy, onSend, onStop, usage }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  const outOfQuestions = usage?.remaining === 0;

  useLayoutEffect(() => {
    const el = ref.current;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = (e) => {
    e?.preventDefault();
    if (busy || outOfQuestions || !text.trim()) return;
    onSend(text);
    setText('');
  };

  return (
    <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
      <form
        onSubmit={submit}
        className="mx-auto flex max-w-3xl items-end gap-2 rounded-[26px] border border-line bg-bg py-2 pl-5 pr-2 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_10px_30px_-14px_rgb(0_0_0/0.18)] transition focus-within:border-accent/40"
      >
        <textarea
          ref={ref}
          id="composer"
          rows={1}
          value={text}
          maxLength={4000}
          autoFocus
          disabled={outOfQuestions}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          }}
          placeholder={outOfQuestions ? 'No questions left today' : 'Ask about GSU…'}
          aria-label="Your question"
          className="max-h-[200px] flex-1 resize-none bg-transparent py-1.5 leading-6 outline-none placeholder:text-ink-3 focus-visible:outline-none disabled:cursor-not-allowed"
        />
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            title="Stop (Esc)"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-bg transition hover:opacity-85"
          >
            <IconStop />
          </button>
        ) : (
          <button
            type="submit"
            disabled={outOfQuestions || !text.trim()}
            aria-label="Send"
            title="Send"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-white transition hover:opacity-90 disabled:bg-fill-hover disabled:text-ink-3"
          >
            <IconArrowUp />
          </button>
        )}
      </form>
      <p className="mx-auto mt-2 max-w-3xl text-center text-[12px] text-ink-3">
        {usage && (
          <>
            <span className="tabular-nums">
              {usage.remaining} of {usage.limit}
            </span>{' '}
            questions left today ·{' '}
          </>
        )}
        Martin can be wrong. Check the linked sources.
      </p>
    </div>
  );
}
