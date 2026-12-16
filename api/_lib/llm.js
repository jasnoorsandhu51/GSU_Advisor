// Chat completions with a fallback model. Groq's free tier limits each model separately (100 requests/day,
// 8K tokens/min), shared by every user of the app: when LLM_MODEL is rate-limited, LLM_FALLBACK_MODEL answers.
// A model that hit its daily limit is skipped until Groq says it resets (remembered per server instance).
import OpenAI from 'openai';

// No SDK retries: a rate-limited model goes straight to the fallback instead of waiting.
let client;
const llm = () => (client ??= new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: process.env.LLM_BASE_URL, maxRetries: 0 }));
const MODELS = [process.env.LLM_MODEL, process.env.LLM_FALLBACK_MODEL ?? 'openai/gpt-oss-20b'].filter(Boolean); // '' = no fallback
const DEFAULT_REST = 10 * 60 * 1000;
const resting = new Map(); // model -> ms timestamp when its daily limit resets

// Groq: "... on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24.5s."
export function retryMs(err) {
  const h = err?.headers;
  const header = Number(typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after']);
  if (header > 0) return header * 1000;
  const m = /try again in\s+(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i.exec(err?.message ?? '');
  const ms = m ? ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000 : 0;
  return ms > 0 ? ms : DEFAULT_REST;
}

export const isDailyLimit = (err) => /per day|\b[RT]PD\b/.test(err?.message ?? '');

const available = (now = Date.now()) => MODELS.filter((m) => !(resting.get(m) > now));

// null while some model can answer; else ms until the first one is back.
export function outForToday(now = Date.now()) {
  if (available(now).length) return null;
  return Math.max(0, Math.min(...MODELS.map((m) => resting.get(m))) - now);
}

// Streams from the first model that isn't rate-limited. Throws the last 429 if none can answer (busy for the
// minute, or out for the day: see outForToday). Other errors are thrown as they come.
export async function chatStream(params, options) {
  let last;
  for (const model of available()) {
    try {
      return await llm().chat.completions.create({ ...params, model, stream: true }, options);
    } catch (err) {
      if (err?.status !== 429) throw err;
      const daily = isDailyLimit(err);
      if (daily) resting.set(model, Date.now() + retryMs(err));
      console.warn(`llm ${model} rate-limited (${daily ? 'daily' : 'per minute'})`);
      last = err;
    }
  }
  throw last ?? Object.assign(new Error('every model is out for today'), { status: 429 });
}

// "about 3 hours", "about 25 minutes"
export function roughly(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `about ${min} minute${min === 1 ? '' : 's'}`;
  const h = Math.round(min / 60);
  return `about ${h} hour${h === 1 ? '' : 's'}`;
}

export const OUT_FOR_TODAY = (ms) =>
  "Martin has used up today's free AI answers (the quota is shared by everyone using this student project). " +
  `Try again in ${roughly(ms)}. Schedule building still works, since it doesn't use the AI.`;
