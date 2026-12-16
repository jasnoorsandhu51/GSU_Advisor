// Privacy choices for this browser (localStorage).
const SAVE_TRANSCRIPTS = 'saveTranscripts';

// Transcript checks are saved to history unless turned off.
export const savesTranscripts = () => localStorage.getItem(SAVE_TRANSCRIPTS) !== 'off';

export function setSavesTranscripts(on) {
  if (on) localStorage.removeItem(SAVE_TRANSCRIPTS);
  else localStorage.setItem(SAVE_TRANSCRIPTS, 'off');
}
