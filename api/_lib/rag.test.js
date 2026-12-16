import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildMessages, citationFixer, retrievalQuery } from './rag.js';

const stream = (parts) => {
  const f = citationFixer();
  return parts.map((p) => f.push(p)).join('') + f.flush();
};

test('native gpt-oss citations become [n], even split across chunks', () => {
  assert.equal(stream(['a 【1†L15-L18】【3†L6', '-L8】.']), 'a [1][3].');
  assert.equal(stream(['x 【', '2†L1】 y']), 'x [2] y');
  assert.equal(stream(['plain [1] text']), 'plain [1] text');
});

test('an unclosed 【 is not held forever', () => {
  assert.equal(stream(['a 【 that never closes, followed by a long sentence', ' end']), 'a 【 that never closes, followed by a long sentence end');
});

test('short follow-ups carry the previous question into retrieval', () => {
  const m = [
    { role: 'user', content: 'When are spring 2027 final exams?' },
    { role: 'assistant', content: 'Apr 27 - May 4 [1].' },
    { role: 'user', content: 'what about summer?' },
  ];
  assert.equal(retrievalQuery(m), 'When are spring 2027 final exams?\nwhat about summer?');
  assert.equal(retrievalQuery([{ role: 'user', content: 'How do I apply for graduation at Georgia State?' }]), 'How do I apply for graduation at Georgia State?');
});

test('source text with $ patterns is inserted verbatim', () => {
  const [system] = buildMessages([{ role: 'user', content: 'fees?' }], [{ n: 1, url: 'u', text: "Lab fee $40, $& and $' stay" }]);
  assert.match(system.content, /Lab fee \$40, \$& and \$' stay/);
  assert.doesNotMatch(system.content, /\{\{(today|sources)\}\}/);
});

test('buildMessages: student record and unknown course codes go after the sources', () => {
  const [system] = buildMessages([{ role: 'user', content: 'CSC 4999?' }], [{ n: 1, url: 'u', text: 't' }], new Date('2027-01-05'), {
    record: 'Courses this student has already passed: CSC 1301.',
    unknown: ['CSC 4999'],
  });
  assert.match(system.content, /Never suggest a course they have passed or are taking:\nCourses this student has already passed: CSC 1301\./);
  assert.match(system.content, /Not in GSU's class search data: CSC 4999\./);
  const [plain] = buildMessages([{ role: 'user', content: 'hi' }], []);
  assert.doesNotMatch(plain.content, /student's record|class search data/);
});
