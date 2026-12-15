// Read answers aloud with the browser's speechSynthesis. One answer speaks at a time;
// useSpeaking() tells a message whether it is the one being read.
import { useSyncExternalStore } from 'react';

export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

// Plain text: no citation markers or markdown symbols.
export const plain = (text) => text.replace(/\[\d+\]/g, '').replace(/[*_#`>|]+/g, '').replace(/\s+/g, ' ').trim();

let current = null; // {id} of the answer being read; a new object per speak() call
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSpeaking = () => useSyncExternalStore(subscribe, () => current?.id ?? null);

export function stopSpeaking() {
  if (!canSpeak) return;
  current = null;
  speechSynthesis.cancel();
  emit();
}

// Chrome stops long utterances after ~15 s, so the text is queued sentence by sentence.
export function speak(id, text) {
  if (!canSpeak) return;
  stopSpeaking();
  const parts = plain(text).match(/[^.!?]+[.!?]*/g) ?? [];
  if (!parts.length) return;
  const token = { id };
  current = token;
  emit();
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part.trim());
    u.lang = 'en-US';
    if (i === parts.length - 1) {
      u.onend = u.onerror = () => {
        if (current !== token) return; // a cancelled earlier reading ending late
        current = null;
        emit();
      };
    }
    speechSynthesis.speak(u);
  });
}
