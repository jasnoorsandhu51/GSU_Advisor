import { supabase } from './supabase.js';

const API = import.meta.env.VITE_API_URL || '';

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return { Authorization: `Bearer ${data.session?.access_token}` };
}

async function fail(res) {
  const body = await res.json().catch(() => ({}));
  return Object.assign(new Error(body.error || 'Something went wrong. Please try again.'), {
    status: res.status,
    remaining: body.remaining,
  });
}

// {used, limit, remaining}, or null if the API can't say.
export async function getUsage() {
  try {
    const res = await fetch(`${API}/api/usage`, { headers: await authHeader() });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Reads the server-sent events of /api/chat or /api/transcript (see api/index.js for the contract).
async function readEvents(res, { onAudit, onSources, onDelta, onDone }) {
  if (!res.ok) throw await fail(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null');
      if (event === 'audit') onAudit?.(data);
      else if (event === 'sources') onSources?.(data);
      else if (event === 'delta') onDelta(data.text);
      else if (event === 'error') throw new Error(data.message);
      else if (event === 'done') {
        finished = true;
        onDone(data);
      }
    }
  }
  if (!finished) throw new Error('The connection dropped. Please try again.');
}

// `audit`: the chat's latest transcript check, so follow-ups ("what should I take?") use the student's record.
export async function streamChat(messages, { signal, audit, ...handlers }) {
  const res = await fetch(`${API}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: JSON.stringify({ messages, ...(audit && { audit }) }),
    signal,
  });
  return readEvents(res, handlers);
}

// Transcript PDF -> audit event, then a streamed summary. The file is parsed in memory and not stored.
export async function streamTranscript(file, { signal, ...handlers }) {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API}/api/transcript`, { method: 'POST', headers: await authHeader(), body, signal });
  return readEvents(res, handlers);
}

// Recorded speech -> text (Whisper on Groq).
export async function transcribe(blob) {
  const body = new FormData();
  body.append('file', blob, 'speech');
  const res = await fetch(`${API}/api/transcribe`, { method: 'POST', headers: await authHeader(), body });
  if (!res.ok) throw await fail(res);
  return (await res.json()).text;
}
