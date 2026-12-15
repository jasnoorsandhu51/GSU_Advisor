import assert from 'node:assert/strict';
import test from 'node:test';

import { audit, auditFacts } from './audit.js';
import { isComputerScience, looksLikeTranscript, parseTranscript } from './transcript.js';

// Made-up transcript in the PAWS layout (as pdf-parse extracts it): wrapped titles, a grade glued to its title,
// a repeated course, transfer credit, an in-progress term and a page break.
const TRANSCRIPT = `Unofficial Academic Transcript
STUDENT INFORMATION
Name
Test Student
Program
BS COMPUTER SCIENCE
TRANSFER CREDIT ACCEPTED BY INSTITUTION
Term: Fall Semester 2021
Subject Course Title Grade Credit Hours Quality Points R
ENGL 1101 ENGLISH COMPOSITION I TA 3.000 0.00
CSC 1301K PRINCIPLES OF COMPUTER SCIENCE I TB 4.000 0.00
INSTITUTION CREDIT
Term: Fall Semester 2022
Subject Course Level Title Grade Credit
Hours
Quality
Points
R
MATH 2211 US CALCULUS OF ONE VARIABLE
I
A 4.000 16.00
FLME 1010 US FILM AESTHETICS & ANALYSISA- 3.000 11.10
CSC 3210 US COMPUTER ORG &
PROGRAMMING
F 4.000 0.00 E
HIST 2110 US SURVEY OF U.S. HISTORY D 3.000 3.00
-- 1 of 2 --
Unofficial Academic Transcript
Term Totals
Term: Spring Semester 2023
Subject Course Level Title Grade Credit
CSC 3210 US COMPUTER ORG &
PROGRAMMING
B 4.000 12.00
POLS 1101 US AMERICAN GOVERNMENT I 3.000 0.00
ECON 2105 US PRINCIPLES OF MACRO D+ 3.000 6.90
ACCT 2101 US PRINCIPLES OF ACCOUNTING I D 3.000 3.00
ACCT 2102 US PRINCIPLES OF ACCOUNTING II D- 3.000 2.10
ECON 2106 US PRINCIPLES OF MICRO D 3.000 3.00
TRANSCRIPT TOTALS
Total Institution 29.000 29.000 26.000 29.000 57.10 2.10
Total Transfer 7.000 7.000 7.000 0.000 0.00 0.00
Overall 36.000 36.000 33.000 29.000 57.10 2.10
COURSE(S) IN PROGRESS
Term: Fall Semester 2023
Subject Course Level Title Credit Hours Start and End Dates
CSC 1302 US PRINCIPLES OF COMPUTER
SCI II
4.000
MATH 2212 US CALCULUS OF ONE VARIABLE II 4.000
`;

const parsed = parseTranscript(TRANSCRIPT);
const byCode = (code) => parsed.courses.filter((c) => c.code === code);

test('reads every course row, including wrapped and glued ones', () => {
  assert.equal(parsed.unparsed, 0);
  assert.equal(parsed.courses.length, 14);
  assert.deepEqual(
    parsed.courses.map((c) => c.kind).reduce((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {}),
    { transfer: 2, gsu: 10, in_progress: 2 },
  );
  const calc = byCode('MATH 2211')[0];
  assert.equal(calc.grade, 'A'); // the wrapped "I" is part of the title, not an Incomplete
  assert.equal(calc.title, 'CALCULUS OF ONE VARIABLE I');
  assert.equal(byCode('FLME 1010')[0].grade, 'A-');
  assert.equal(byCode('CSC 1302')[0].title, 'PRINCIPLES OF COMPUTER SCI II');
  assert.deepEqual(parsed.gpa, { institutional: 2.1, overall: 2.1 });
});

test('never reads the student information block', () => {
  const text = JSON.stringify(parsed);
  assert.ok(!text.includes('Test Student'));
  assert.ok(looksLikeTranscript(TRANSCRIPT) && isComputerScience(TRANSCRIPT));
  assert.equal(looksLikeTranscript('Some other PDF'), false);
});

test('repeats: the registrar exclusion flag and the final attempt', () => {
  const [first, second] = byCode('CSC 3210');
  assert.equal(first.repeat, 'E');
  assert.equal(second.grade, 'B');
  const a = audit(parsed);
  const org = a.areas.find((x) => x.id === 'major_area').items.find((i) => i.label === 'CSC 3210 + CSC 3210L');
  assert.equal(org.status, 'done'); // final attempt B, 4 hours: the combined course covers the lab
});

test('audit: K courses, transfer credit, in-progress, D-grade and Incomplete rules', () => {
  const a = audit(parsed);
  const fos = a.areas.find((x) => x.id === 'field_of_study');
  const item = (l) => fos.items.find((i) => i.label === l);
  assert.equal(item('CSC 1301 + CSC 1301L').status, 'done'); // transfer CSC 1301K
  assert.equal(item('CSC 1302 + CSC 1302L').status, 'in_progress');
  assert.equal(item('MATH 2212').status, 'in_progress');
  assert.equal(item('CSC 2510 or MATH 2420').status, 'missing');

  const check = (id) => a.checks.find((c) => c.id === id);
  assert.equal(check('d_grades').status, 'warn'); // 15 hours of D
  assert.match(check('d_grades').detail, /^15 /);
  assert.equal(check('incompletes').status, 'warn');
  assert.equal(check('incompletes').detail, 'POLS 1101');
  assert.equal(check('hours').status, 'warn');
  assert.equal(a.gpa.institutional, 2.1);
});

test('audit output and summary facts carry no grades', () => {
  const a = audit(parsed);
  const facts = auditFacts(a);
  assert.ok(!/\b[A-D][+-]?\s+\d\.\d{3}/.test(JSON.stringify(a)));
  assert.ok(!facts.includes('FLME 1010')); // per-course detail stays out of the LLM prompt except requirement codes
  assert.match(facts, /CSC 2510 or MATH 2420: STILL NEEDS CSC 2510/);
  assert.match(facts, /^Overall: Some requirements are still missing/m);
});
