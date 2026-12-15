import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { transcribe } from '../lib/api.js';
import { IconArrowUp, IconMic, IconPaperclip, IconStop } from './icons.jsx';
import { useToast } from './Toast.jsx';

const MAX_SECONDS = 60;
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && navigator.mediaDevices?.getUserMedia;

// Mic -> MediaRecorder -> /api/transcribe. Stops itself after MAX_SECONDS.
function useDictation(onText) {
  const toast = useToast();
  const [state, setState] = useState('idle'); // idle | recording | transcribing
  const [seconds, setSeconds] = useState(0);
  const rec = useRef(null);

  useEffect(() => {
    if (state !== 'recording') return;
    const started = Date.now();
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS) rec.current?.stop();
    }, 250);
    return () => clearInterval(t);
  }, [state]);

  // Leaving mid-recording (e.g. switching chats) drops the clip instead of transcribing it.
  useEffect(
    () => () => {
      if (rec.current?.state !== 'recording') return;
      rec.current.discard = true;
      rec.current.stop();
    },
    [],
  );

  async function start() {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast('Microphone access was blocked. Allow it in your browser to ask by voice.');
      return;
    }
    const mimeType = AUDIO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      rec.current = null;
      if (recorder.discard) return;
      const blob = new Blob(chunks, { type: recorder.mimeType });
      if (blob.size < 1000) {
        setState('idle');
        return;
      }
      setState('transcribing');
      try {
        const text = await transcribe(blob);
        if (text) onText(text);
        else toast("Didn't catch that. Please try again.");
      } catch (err) {
        toast(err.message);
      } finally {
        setState('idle');
      }
    };
    rec.current = recorder;
    recorder.start();
    setSeconds(0);
    setState('recording');
  }

  return { state, seconds, start, stop: () => rec.current?.stop() };
}

export default function Composer({ busy, onSend, onStop, onUpload, usage }) {
  const [text, setText] = useState('');
  const voice = useRef(false); // the text came from dictation: the answer is read aloud
  const ref = useRef(null);
  const file = useRef(null);
  const outOfQuestions = usage?.remaining === 0;
  const dictation = useDictation((t) => {
    setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${t}` : t));
    voice.current = true;
    ref.current?.focus();
  });
  const listening = dictation.state !== 'idle';

  useLayoutEffect(() => {
    const el = ref.current;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = (e) => {
    e?.preventDefault();
    if (busy || outOfQuestions || listening || !text.trim()) return;
    onSend(text, { voice: voice.current });
    voice.current = false;
    setText('');
  };

  const clock = `0:${String(dictation.seconds).padStart(2, '0')}`;
  const placeholder = outOfQuestions
    ? 'No questions left today'
    : dictation.state === 'recording'
      ? `Listening… ${clock}`
      : dictation.state === 'transcribing'
        ? 'Transcribing…'
        : 'Ask about GSU…';
  const side = 'grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition hover:bg-fill hover:text-ink disabled:pointer-events-none disabled:opacity-40';

  return (
    <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
      <form
        onSubmit={submit}
        className="mx-auto flex max-w-3xl items-end gap-1 rounded-[26px] border border-line bg-bg p-2 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_10px_30px_-14px_rgb(0_0_0/0.18)] transition focus-within:border-accent/40"
      >
        <input
          ref={file}
          type="file"
          accept="application/pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onUpload(f);
          }}
        />
        <button
          type="button"
          onClick={() => file.current.click()}
          disabled={busy || outOfQuestions || listening}
          aria-label="Check my transcript"
          title="Check my transcript (CS B.S., PDF from PAWS)"
          className={side}
        >
          <IconPaperclip />
        </button>
        <textarea
          ref={ref}
          id="composer"
          rows={1}
          value={text}
          maxLength={4000}
          autoFocus
          disabled={outOfQuestions}
          readOnly={listening}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value.trim()) voice.current = false;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          }}
          placeholder={placeholder}
          aria-label="Your question"
          className="max-h-[200px] flex-1 resize-none bg-transparent px-1 py-1.5 leading-6 outline-none placeholder:text-ink-3 focus-visible:outline-none disabled:cursor-not-allowed"
        />
        {canRecord && !busy && (
          <button
            type="button"
            onClick={dictation.state === 'recording' ? dictation.stop : dictation.start}
            disabled={outOfQuestions || dictation.state === 'transcribing'}
            aria-label={dictation.state === 'recording' ? 'Stop recording' : 'Ask by voice'}
            title={dictation.state === 'recording' ? 'Stop recording' : 'Ask by voice'}
            className={dictation.state === 'recording' ? 'grid size-9 shrink-0 place-items-center rounded-full bg-danger/10 text-danger transition hover:bg-danger/15' : side}
          >
            {dictation.state === 'recording' ? <IconStop /> : <IconMic />}
          </button>
        )}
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
            disabled={outOfQuestions || listening || !text.trim()}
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
