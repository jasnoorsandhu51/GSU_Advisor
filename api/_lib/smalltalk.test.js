import assert from 'node:assert/strict';
import test from 'node:test';

import { smallTalk } from './smalltalk.js';

test('greetings, thanks and "who are you" get a canned reply', () => {
  for (const t of ['hi', 'Hi!', 'hey martin', 'Hello there :)', 'good morning', "what's up", 'thanks!', 'thank you so much', 'Who are you?', 'what can you do', 'bye', 'ok', 'how are you?']) {
    assert.ok(smallTalk(t), t);
  }
});

test('real questions go through retrieval', () => {
  for (const t of ['hi, when is the drop deadline?', 'help with financial aid', 'thanks, and what about summer?', 'hello world program in CSC 1301', 'ok what are the CS electives']) {
    assert.equal(smallTalk(t), null, t);
  }
});
