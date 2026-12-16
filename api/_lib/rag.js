// Retrieval + prompt assembly. Pinecone embeds the query itself (integrated llama-text-embed-v2).
import { readFileSync } from 'node:fs';
import { Pinecone } from '@pinecone-database/pinecone';

const env = process.env;
export const TOP_K = Number(env.TOP_K || 5);
// Top-hit score below this = nothing relevant in the corpus: answer "don't know" without calling the LLM.
// Vector and rerank scores live on different scales, so each has its own cutoff (evals/RESULTS.md).
export const MIN_SCORE = Number(env.MIN_SCORE || 0.22);
export const RERANK_MIN_SCORE = Number(env.RERANK_MIN_SCORE || 0.08);
// Rerank is on by default (best in evals) but capped at 500 requests/month on Pinecone Starter:
// when it fails (quota, outage) retrieval falls back to plain vector search.
const RERANK = env.RERANK !== '0';
const RERANK_MODEL = 'bge-reranker-v2-m3';

const SYSTEM = readFileSync(new URL('../prompts/system.md', import.meta.url), 'utf8');
const MAX_HISTORY = 6; // messages sent to the LLM besides the system prompt (Groq free tier: 8K tokens/min)
const MAX_CHARS = 1500; // per history message

let index;
function pinecone() {
  index ??= new Pinecone({ apiKey: env.PINECONE_API_KEY }).index({ name: env.PINECONE_INDEX, namespace: env.PINECONE_NAMESPACE });
  return index;
}

// Short follow-ups ("what about summer?") retrieve poorly alone, so they carry the previous question along.
export function retrievalQuery(messages) {
  const users = messages.filter((m) => m.role === 'user').map((m) => m.content.trim());
  const last = users.at(-1);
  return users.length > 1 && last.split(/\s+/).length < 8 ? `${users.at(-2)}\n${last}` : last;
}

async function search(query, rerank) {
  const res = await pinecone().searchRecords({
    query: { topK: rerank ? TOP_K * 3 : TOP_K, inputs: { text: query } },
    fields: ['chunk_text', 'title', 'url', 'section'],
    // bge-reranker caps query+chunk at 1024 tokens; long table chunks exceed it without truncation.
    ...(rerank && { rerank: { model: RERANK_MODEL, rankFields: ['chunk_text'], topN: TOP_K, parameters: { truncate: 'END' } } }),
  });
  return res.result.hits.map((h, i) => ({
    n: i + 1,
    id: h._id,
    score: Number(h._score.toFixed(4)),
    title: h.fields.title,
    url: h.fields.url,
    section: h.fields.section || '',
    text: h.fields.chunk_text,
  }));
}

// -> {sources, minScore}: the cutoff that matches how the sources were scored.
export async function retrieve(query) {
  if (RERANK) {
    try {
      return { sources: await search(query, true), minScore: RERANK_MIN_SCORE };
    } catch (err) {
      console.warn('rerank failed, using vector search:', err?.message);
    }
  }
  return { sources: await search(query, false), minScore: MIN_SCORE };
}

// `record`: the student's transcript check (auditFacts) and/or the courses they have taken, if the chat has them.
// Without it here the model follows generic four-year-plan pages over the history and suggests courses already
// taken. `unknown`: course codes in the question that the class search data doesn't have.
export function buildMessages(messages, sources, today = new Date(), { record = null, unknown = [] } = {}) {
  const block = sources.map((s) => `[${s.n}] ${s.url}\n${s.text}`).join('\n\n---\n\n');
  const student = record
    ? "\n\nThis student's record (from their own transcript or the courses they listed; for what THEY have taken and still need it " +
      `overrides general plans in the sources, and it needs no citation). Never suggest a course they have passed or are taking:\n${record}`
    : '';
  const missing = unknown.length
    ? `\n\nNot in GSU's class search data: ${unknown.join(', ')}. Describe these only if the sources above do; never guess a title or content.`
    : '';
  // Function replacements: source text contains "$" (fees), which string replacements would interpret.
  const system = SYSTEM.replace('{{today}}', () => today.toISOString().slice(0, 10)).replace('{{sources}}', () => block) + student + missing;
  const history = messages.slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  return [{ role: 'system', content: system }, ...history];
}

// gpt-oss sometimes cites in its native browsing format (【1†L15-L18】). Rewrite to [1] while streaming:
// text from an unclosed 【 is held back until its 】 arrives.
export function citationFixer() {
  let held = '';
  const fix = (t) => t.replace(/【(\d+)[^】]*】/g, '[$1]');
  return {
    push(text) {
      const t = held + text;
      const open = t.lastIndexOf('【');
      const cut = open > t.lastIndexOf('】') && t.length - open < 40 ? open : t.length;
      held = t.slice(cut);
      return fix(t.slice(0, cut));
    },
    flush: () => fix(held),
  };
}

// What the client gets: enough to render source chips, not the chunk text.
export const publicSource = ({ n, title, url, section, score }) => ({ n, title, url, section, score });
