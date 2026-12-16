// Express app. On Vercel this file is the single function behind /api/* (see vercel.json); locally: npm run api.
import { readFileSync } from 'node:fs';

import cors from 'cors';
import express from 'express';
import multer from 'multer';
import OpenAI, { toFile } from 'openai';

import { audit, auditFacts } from './_lib/audit.js';
import { requireUser } from './_lib/auth.js';
import { makePlan, PLAN_ASK, PLAN_SOURCES, planFacts, planningTurn, TERM_NAME } from './_lib/plan.js';
import { buildMessages, citationFixer, publicSource, retrievalQuery, retrieve } from './_lib/rag.js';
import { makeSchedule, SCHEDULE_ASK, SCHEDULE_SOURCES, scheduleText, scheduleTurn } from './_lib/schedule.js';
import { smallTalk } from './_lib/smalltalk.js';
import { isComputerScience, looksLikeTranscript, parseTranscript, pdfText } from './_lib/transcript.js';
import { bumpUsage, bumpVoice, dailyLimit, usedToday, voiceLimit } from './_lib/usage.js';

const app = express();
app.use(cors({ origin: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',') }));
app.use(express.json({ limit: '64kb' }));

const llm = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: process.env.LLM_BASE_URL });

const AUDIT_PROMPT = readFileSync(new URL('./prompts/audit.md', import.meta.url), 'utf8');
const PLAN_PROMPT = readFileSync(new URL('./prompts/plan.md', import.meta.url), 'utf8');
const STT_MODEL = process.env.STT_MODEL || 'whisper-large-v3-turbo';

// Uploads stay in memory for the length of the request and are never written anywhere.
const upload = (types, maxBytes) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, types.test(file.mimetype)),
  }).single('file');

const NO_ANSWER =
  "I couldn't find anything about that in the GSU pages I search. " +
  'I can help with degree requirements, courses, registration, deadlines, financial aid, and campus services.';

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// GET /api/usage -> {used, limit, remaining} for today (Atlanta time).
app.get('/api/usage', requireUser, async (req, res) => {
  const limit = dailyLimit(req.user);
  const used = await usedToday(req.token);
  res.json({ used, limit, remaining: Math.max(0, limit - used) });
});

function validMessages(body) {
  const m = body?.messages;
  return (
    Array.isArray(m) && m.length >= 1 && m.length <= 20 && m.at(-1).role === 'user' &&
    m.every((x) => ['user', 'assistant'].includes(x?.role) && typeof x.content === 'string' && x.content.trim() && x.content.length <= 4000)
  );
}

// Starts the event stream: -> send(event, data), with send.signal aborted once the client goes away.
const openStream = (res) => {
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send.signal = abort.signal;
  return send;
};

// Counts one question against the user's daily limit; false (after answering 429) once it is used up.
async function countQuestion(req, res) {
  const limit = dailyLimit(req.user);
  const used = await bumpUsage(req.token);
  if (used > limit) {
    const more = req.user.anonymous ? ' Sign in with Google for more.' : '';
    res.status(429).json({ error: `That's all ${limit} questions for today. The limit resets at midnight.${more}`, remaining: 0 });
    return false;
  }
  return { remaining: limit - used };
}

// Streams an LLM reply as delta events, then done. Stops (and stops paying for tokens) if the client goes away.
async function streamReply(res, send, messages, { remaining }) {
  if (send.signal.aborted) return res.end();
  try {
    const stream = await llm.chat.completions.create(
      {
        model: process.env.LLM_MODEL,
        messages,
        stream: true,
        reasoning_effort: 'low',
        include_reasoning: false,
        max_completion_tokens: 1200,
        temperature: 0.2,
      },
      { signal: send.signal },
    );
    let usage;
    const cite = citationFixer();
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content && cite.push(chunk.choices[0].delta.content);
      if (text) send('delta', { text });
      usage = chunk.x_groq?.usage ?? chunk.usage ?? usage;
    }
    const rest = cite.flush();
    if (rest) send('delta', { text: rest });
    send('done', { answered: true, remaining, usage: usage && { prompt: usage.prompt_tokens, completion: usage.completion_tokens } });
  } catch (err) {
    if (send.signal.aborted) return;
    const busy = err?.status === 429;
    console.error('llm failed:', err?.status ?? '', err?.message);
    send('error', { message: busy ? 'The assistant is busy (free-tier rate limit). Try again in a minute.' : 'Something went wrong. Please try again.' });
  }
  res.end();
}

// The chat's latest transcript check, sent back by the client with follow-up questions -> facts for the prompt.
// It is the student's own record (requirement status, hours, GPA), so a malformed one is just ignored.
function recordFacts(a) {
  if (!a || typeof a !== 'object' || !Array.isArray(a.areas) || !Array.isArray(a.checks)) return null;
  try {
    return auditFacts(a).slice(0, 4000);
  } catch {
    return null;
  }
}

const validAudit = (a) => (a && typeof a === 'object' && Array.isArray(a.areas) && Array.isArray(a.checks) && a.hours ? a : null);

// "Help me pick my classes": options worked out in code (_lib/plan.js), one LLM call to explain them.
// Returns false if the planner fails, so the question goes through normal retrieval instead.
async function planReply(req, res, turn) {
  let facts;
  try {
    facts = planFacts(makePlan(turn));
  } catch (err) {
    console.error('plan failed:', err?.message);
    return false;
  }
  const count = await countQuestion(req, res);
  if (!count) return true;
  const send = openStream(res);
  send('sources', PLAN_SOURCES);
  const system = PLAN_PROMPT.replace('{{today}}', () => new Date().toISOString().slice(0, 10))
    .replaceAll('{{term}}', () => TERM_NAME)
    .replace('{{facts}}', () => facts);
  const history = req.body.messages.slice(-4).map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  await streamReply(res, send, [{ role: 'system', content: system }, ...history], count);
  return true;
}

// Canned reply streamed as one delta: no LLM, not counted.
function cannedReply(res, text) {
  const send = openStream(res);
  send('sources', []);
  send('delta', { text });
  send('done', { answered: false });
  res.end();
}

// "Build my schedule": sections with CRNs picked in code (_lib/schedule.js), seats checked live for those
// sections only. No LLM call, but it counts as a question (each one queries GSU's class search).
async function scheduleReply(req, res, turn) {
  if (turn.mode === 'ask') return cannedReply(res, SCHEDULE_ASK);
  const count = await countQuestion(req, res);
  if (!count) return;
  const send = openStream(res);
  send('sources', SCHEDULE_SOURCES);
  try {
    send('delta', { text: scheduleText(await makeSchedule(turn)) });
    send('done', { answered: true, remaining: count.remaining });
  } catch (err) {
    console.error('schedule failed:', err?.message);
    send('error', { message: 'Something went wrong. Please try again.' });
  }
  res.end();
}

// POST /api/chat {messages: [{role, content}], audit?} -> text/event-stream:
//   event: sources  data: [{n, title, url, section, score}]
//   event: delta    data: {"text": "..."}             (repeated)
//   event: done     data: {"answered": bool, "remaining": n, "usage": {...}}
// 429 JSON {error, remaining: 0} once the user's daily limit is used up.
// Small talk ("hi", "thanks") gets a canned reply: no retrieval, no LLM, not counted.
// Course planning skips retrieval (see planReply); without a transcript check or a course list it asks for one
// (canned, not counted). Schedule requests ("build my schedule", "no Fridays" after one) go to scheduleReply.
//   event: error    data: {"message": "..."}
app.post('/api/chat', requireUser, async (req, res) => {
  if (!validMessages(req.body)) {
    return res.status(400).json({ error: 'Expected {messages: [{role, content}]}, ending with a user message (max 20 messages, 4000 chars each).' });
  }
  const { messages } = req.body;
  const audit = validAudit(req.body.audit);

  // Before small talk: "ok" right after Martin offers a schedule means "build it".
  const sched = scheduleTurn(messages, audit);
  if (sched) return scheduleReply(req, res, sched);

  const quick = smallTalk(messages.at(-1).content);
  if (quick) return cannedReply(res, quick);

  const turn = planningTurn(messages, audit);
  if (turn?.mode === 'ask') return cannedReply(res, PLAN_ASK);
  if (turn && (await planReply(req, res, turn))) return;

  const count = await countQuestion(req, res);
  if (!count) return;
  const send = openStream(res);
  let found;
  try {
    found = await retrieve(retrievalQuery(messages));
  } catch (err) {
    console.error('retrieval failed:', err?.message);
    send('error', { message: 'Something went wrong. Please try again.' });
    return res.end();
  }
  const { sources, minScore } = found;
  if (!sources.length || sources[0].score < minScore) {
    send('sources', []);
    send('delta', { text: NO_ANSWER });
    send('done', { answered: false, remaining: count.remaining });
    return res.end();
  }
  send('sources', sources.map(publicSource));
  await streamReply(res, send, buildMessages(messages, sources, new Date(), recordFacts(req.body.audit)), count);
});

const NOT_A_TRANSCRIPT =
  "That doesn't look like a GSU unofficial transcript. In PAWS, open Student Records > Unofficial Transcript and save it as a PDF.";

// POST /api/transcript multipart {file: PDF} -> text/event-stream:
//   event: audit  data: {program, hours, gpa, areas, checks, notes}  (see _lib/audit.js)
//   then delta / done / error as in /api/chat (a short summary written from the audit).
// The PDF is parsed in memory and dropped: nothing is stored, and the LLM sees only the audit facts
// (requirement status, hours, GPA), never the student's name, ID or course grades.
// Counts as one question. 4xx JSON {error} when the file can't be read as a transcript.
app.post('/api/transcript', requireUser, upload(/^application\/pdf$/, 2 * 1024 * 1024), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload your unofficial transcript as a PDF.' });
  let text;
  try {
    text = await pdfText(req.file.buffer);
  } catch {
    return res.status(422).json({ error: "Couldn't read that PDF. Try downloading the transcript again." });
  } finally {
    req.file.buffer = null;
  }
  if (!looksLikeTranscript(text)) return res.status(422).json({ error: NOT_A_TRANSCRIPT });
  if (!isComputerScience(text)) {
    return res.status(422).json({ error: 'Transcript checks only cover the Computer Science B.S. for now.' });
  }
  const parsed = parseTranscript(text);
  text = null;
  if (!parsed.courses.length) return res.status(422).json({ error: NOT_A_TRANSCRIPT });

  const count = await countQuestion(req, res);
  if (!count) return;
  const result = audit(parsed);
  const send = openStream(res);
  send('audit', result);
  const today = new Date().toISOString().slice(0, 10);
  const system = AUDIT_PROMPT.replace('{{today}}', () => today).replace('{{audit}}', () => auditFacts(result));
  await streamReply(res, send, [{ role: 'system', content: system }, { role: 'user', content: 'Summarize my degree audit.' }], count);
});

// POST /api/transcribe multipart {file: audio} -> {text}. Speech to text with Whisper on Groq.
// Not counted as a question (the text is sent to /api/chat, which counts it), but capped per user per day
// (VOICE_LIMIT_*) so one user can't use up the shared Whisper quota. Audio is never stored.
// 2 MB is well over a 60-second clip (the composer's cap) in any browser's format.
app.post('/api/transcribe', requireUser, upload(/^audio\//, 2 * 1024 * 1024), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No recording received.' });
  try {
    const limit = voiceLimit(req.user);
    if ((await bumpVoice(req.token)) > limit) {
      return res.status(429).json({ error: `That's all ${limit} voice questions for today. You can still type.` });
    }
    const ext = req.file.mimetype.includes('mp4') ? 'mp4' : req.file.mimetype.includes('ogg') ? 'ogg' : 'webm';
    const result = await llm.audio.transcriptions.create({
      file: await toFile(req.file.buffer, `speech.${ext}`, { type: req.file.mimetype }),
      model: STT_MODEL,
      language: 'en',
      prompt: 'A student asks about Georgia State University (GSU): PAWS, iCollege, CSC courses, FAFSA, HOPE, registrar.',
      temperature: 0,
    });
    res.json({ text: result.text.trim() });
  } catch (err) {
    console.error('transcribe failed:', err?.status ?? '', err?.message);
    res.status(err?.status === 429 ? 429 : 502).json({
      error: err?.status === 429 ? 'Voice input is busy (free-tier limit). Try again in a minute, or type.' : "Couldn't transcribe that. Please try again.",
    });
  } finally {
    req.file.buffer = null;
  }
});

// Malformed JSON and anything unexpected: short JSON error, never a stack trace.
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : 'Upload one file at a time.' });
  }
  if (err.type !== 'entity.parse.failed') console.error('request failed:', err.message);
  if (res.headersSent) return res.end();
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.status < 500 ? 'Bad request.' : 'Server error.' });
});

export default app;
