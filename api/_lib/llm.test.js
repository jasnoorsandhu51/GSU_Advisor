import assert from 'node:assert/strict';
import test from 'node:test';

import { isDailyLimit, OUT_FOR_TODAY, retryMs, roughly } from './llm.js';

const groq429 = (window, wait, headers = {}) =>
  Object.assign(new Error(`429 Rate limit reached for model \`openai/gpt-oss-120b\` on ${window}: Limit 100, Used 100, Requested 1. Please try again in ${wait}.`), { status: 429, headers });

test('isDailyLimit: requests or tokens per day, not per minute', () => {
  assert.equal(isDailyLimit(groq429('requests per day (RPD)', '14m24.5s')), true);
  assert.equal(isDailyLimit(groq429('tokens per day (TPD)', '2h3m')), true);
  assert.equal(isDailyLimit(groq429('tokens per minute (TPM)', '7.2s')), false);
});

test('retryMs: retry-after header first, then the message, else 10 minutes', () => {
  assert.equal(retryMs(groq429('requests per day (RPD)', '14m24.5s', new Headers({ 'retry-after': '865' }))), 865000);
  assert.equal(retryMs(groq429('requests per day (RPD)', '1h2m3s')), 3723000);
  assert.equal(retryMs(groq429('requests per day (RPD)', '14m24.5s')), 864500);
  assert.equal(retryMs(new Error('rate limited')), 600000);
});

test('roughly / OUT_FOR_TODAY: a human wait', () => {
  assert.equal(roughly(30 * 1000), 'about 1 minute');
  assert.equal(roughly(25 * 60 * 1000), 'about 25 minutes');
  assert.equal(roughly(150 * 60 * 1000), 'about 3 hours');
  assert.match(OUT_FOR_TODAY(3600 * 1000), /Try again in about 1 hour\./);
});
