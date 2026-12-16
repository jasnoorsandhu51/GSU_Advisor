import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { transcribe } from '../lib/api.js';
import { IconArrowUp, IconMic, IconPaperclip, IconStop } from './icons.jsx';
import { useToast } from './Toast.jsx';

// "in 40 min" / "in about 3 h": time left until the daily limit resets (usage.resetsAt).
function resetText(iso) {
  const min = Math.max(1, Math.round((new Date(iso) - Date.now()) / 60000));
  return `in ${min < 60 ? `${min} min` : `about ${Math.round(min / 60)} h`}`;
}

const MAX_SECONDS = 60;
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && navigator.mediaDevices?.getUserMedia;
const SPEECH = 0.015; // RMS above this counts as speech
const SILENCE_MS = 1800; // tap mode: this long quiet after speaking ends the clip
const HOLD_MS = 250; // Space held this long in an empty box starts a recording

// Mic -> MediaRecorder -> /api/transcribe. `meter` is an element whose --level (0..1) follows the voice.
// Tap mode stops itself after a pause in speech; hold mode (Space) stops on release. Both stop at MAX_SECONDS.
// A clip with no speech in it is dropped rather than sent (Whisper turns silence into "Thank you.").
function useDictation(onText) {
  const toast = useToast();
  const [state, setState] = useState('idle'); // idle | starting | recording | transcribing
  const [seconds, setSeconds] = useState(0);
  const rec = useRef(null);
  const stopSoon = useRef(false); // released before the mic was ready
  const meter = useRef(null);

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

  // Level meter + silence detection on the live stream.
  function listen(stream, recorder, mode) {
    const audio = new AudioContext();
    audio.resume();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let lastLoud = started;
    let level = 0;
    let frame;
    const tick = (now) => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((n, x) => n + x * x, 0) / samples.length);
      level = Math.max(Math.min(1, rms * 8), level * 0.85); // quick rise, slow fall
      meter.current?.style.setProperty('--level', level.toFixed(3));
      if (rms > SPEECH && now - started > 300) {
        recorder.heard = true;
        lastLoud = now;
      }
      if (mode === 'tap' && recorder.heard && now - lastLoud > SILENCE_MS) return recorder.stop();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      meter.current?.style.setProperty('--level', '0');
      audio.close();
    };
  }

  async function start(mode = 'tap') {
    stopSoon.current = false;
    setState('starting');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setState('idle');
      toast('Microphone access was blocked. Allow it in your browser to ask by voice.');
      return;
    }
    const mimeType = AUDIO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    let stopListening = () => {};
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stopListening();
      stream.getTracks().forEach((t) => t.stop());
      rec.current = null;
      if (recorder.discard) return;
      const blob = new Blob(chunks, { type: recorder.mimeType });
      if (blob.size < 1000 || !recorder.heard) {
        setState('idle');
        if (blob.size >= 1000) toast("Didn't hear anything. Check your microphone and try again.");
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
    try {
      stopListening = listen(stream, recorder, mode);
    } catch {
      recorder.heard = true; // no Web Audio: send the clip and let Whisper decide
    }
    setSeconds(0);
    setState('recording');
    if (stopSoon.current) recorder.stop();
  }

  const stop = () => {
    if (rec.current) rec.current.stop();
    else stopSoon.current = true;
  };
  return { state, seconds, start, stop, meter };
}

export default function Composer({ busy, onSend, onStop, onAttach, usage }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  const hold = useRef({ timer: 0, active: false });
  const outOfQuestions = usage?.remaining === 0;
  const dictation = useDictation((t) => {
    setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${t}` : t));
    ref.current?.focus();
  });
  const listening = dictation.state !== 'idle';
  const recording = dictation.state === 'recording';

  useLayoutEffect(() => {
    const el = ref.current;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = (e) => {
    e?.preventDefault();
    if (busy || outOfQuestions || listening || !text.trim()) return;
    onSend(text);
    setText('');
  };

  // Hold Space in an empty box to talk; release to stop. A quick tap does nothing (a leading space is noise).
  const canHold = canRecord && !busy && !outOfQuestions;
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) return submit(e);
    if (e.key !== ' ' || text || !canHold) return;
    e.preventDefault();
    if (e.repeat || dictation.state !== 'idle' || hold.current.timer) return;
    hold.current.timer = setTimeout(() => {
      hold.current = { timer: 0, active: true };
      dictation.start('hold');
    }, HOLD_MS);
  };
  const onKeyUp = (e) => {
    if (e.key !== ' ') return;
    clearTimeout(hold.current.timer);
    if (hold.current.active) dictation.stop();
    hold.current = { timer: 0, active: false };
  };

  const clock = `0:${String(dictation.seconds).padStart(2, '0')}`;
  const placeholder = outOfQuestions
    ? 'No questions left today'
    : dictation.state === 'recording' || dictation.state === 'starting'
      ? `Listening… ${clock}${hold.current.active ? ' · release Space to stop' : ''}`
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
        <button
          type="button"
          onClick={onAttach}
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
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          placeholder={placeholder}
          aria-label="Your question"
          className="max-h-[200px] flex-1 resize-none bg-transparent px-1 py-1.5 text-[16px] leading-6 outline-none pointer-fine:text-[15px] placeholder:text-ink-3 focus-visible:outline-none disabled:cursor-not-allowed"
        />
        {canRecord && !busy && (
          <button
            type="button"
            ref={dictation.meter}
            onClick={recording ? dictation.stop : () => dictation.start('tap')}
            disabled={outOfQuestions || dictation.state === 'transcribing' || dictation.state === 'starting'}
            aria-label={recording ? 'Stop recording' : 'Ask by voice'}
            title={recording ? 'Stop recording (or just pause)' : 'Ask by voice (or hold Space in an empty box)'}
            // The ring grows with the voice level (--level, set per frame by useDictation).
            style={recording ? { boxShadow: '0 0 0 calc(var(--level, 0) * 9px) color-mix(in srgb, var(--danger) 16%, transparent)' } : undefined}
            className={recording ? 'grid size-9 shrink-0 place-items-center rounded-full bg-danger/10 text-danger transition-colors hover:bg-danger/15' : side}
          >
            {recording ? <IconStop /> : <IconMic />}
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
            questions left today{outOfQuestions && usage.resetsAt ? `, more ${resetText(usage.resetsAt)}` : ''} ·{' '}
          </>
        )}
        Martin can be wrong. Check the linked sources.
      </p>
    </div>
  );
}
