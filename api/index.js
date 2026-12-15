// Express app. On Vercel this file is the single function behind /api/* (see vercel.json); locally: npm run api.
import cors from 'cors';
import express from 'express';
import OpenAI from 'openai';

import { requireUser } from './_lib/auth.js';
import { buildMessages, citationFixer, publicSource, retrievalQuery, retrieve } from './_lib/rag.js';

const app = express();
app.use(cors({ origin: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',') }));
app.use(express.json({ limit: '64kb' }));

const llm = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: process.env.LLM_BASE_URL });

// Also the reply to greetings and "who are you": they match nothing in the corpus.
const NO_ANSWER =
  "I'm Martin, an unofficial assistant for Georgia State students. I couldn't find anything about that in the GSU pages I search. " +
  'I can help with degree requirements, courses, registration, deadlines, financial aid, and campus services.';

app.get('/api/health', (_req, res) => res.json({ ok: true }));

function validMessages(body) {
  const m = body?.messages;
  return (
    Array.isArray(m) && m.length >= 1 && m.length <= 20 && m.at(-1).role === 'user' &&
    m.every((x) => ['user', 'assistant'].includes(x?.role) && typeof x.content === 'string' && x.content.trim() && x.content.length <= 4000)
  );
}

// POST /api/chat {messages: [{role, content}]} -> text/event-stream:
//   event: sources  data: [{n, title, url, section, score}]
//   event: delta    data: {"text": "..."}             (repeated)
//   event: done     data: {"answered": bool, "usage": {...}}
//   event: error    data: {"message": "..."}
app.post('/api/chat', requireUser, async (req, res) => {
  if (!validMessages(req.body)) {
    return res.status(400).json({ error: 'Expected {messages: [{role, content}]}, ending with a user message (max 20 messages, 4000 chars each).' });
  }
  const { messages } = req.body;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const abort = new AbortController();
  res.on('close', () => abort.abort()); // client went away: stop paying for tokens

  try {
    const { sources, minScore } = await retrieve(retrievalQuery(messages));
    if (!sources.length || sources[0].score < minScore) {
      send('sources', []);
      send('delta', { text: NO_ANSWER });
      send('done', { answered: false });
      return res.end();
    }
    send('sources', sources.map(publicSource));

    const stream = await llm.chat.completions.create(
      {
        model: process.env.LLM_MODEL,
        messages: buildMessages(messages, sources),
        stream: true,
        reasoning_effort: 'low',
        include_reasoning: false,
        max_completion_tokens: 1200,
        temperature: 0.2,
      },
      { signal: abort.signal },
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
    send('done', { answered: true, usage: usage && { prompt: usage.prompt_tokens, completion: usage.completion_tokens } });
  } catch (err) {
    if (abort.signal.aborted) return;
    const busy = err?.status === 429;
    console.error('chat failed:', err?.status ?? '', err?.message);
    send('error', { message: busy ? 'The assistant is busy (free-tier rate limit). Try again in a minute.' : 'Something went wrong. Please try again.' });
  }
  res.end();
});

// Malformed JSON and anything unexpected: short JSON error, never a stack trace.
app.use((err, _req, res, _next) => {
  if (err.type !== 'entity.parse.failed') console.error('request failed:', err.message);
  if (res.headersSent) return res.end();
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.status < 500 ? 'Bad request.' : 'Server error.' });
});

export default app;
