import assert from 'node:assert/strict';
import test from 'node:test';

import COURSES from '../data/courses.json' with { type: 'json' };
import { codesIn, courseSources, isPlanningRequest, makePlan, PLAN_ASK, planFacts, planningTurn, prereqCheck, takenFacts, TERM } from './plan.js';

const done = (code, hours) => ({ code, status: 'done', hours });
const ip = (code, hours) => ({ code, status: 'in_progress', hours });
const user = (content) => ({ role: 'user', content });
const bot = (content) => ({ role: 'assistant', content });

// A second-year CS student: intro sequence done, Data Structures and Calculus II in progress.
const SOPHOMORE = [
  done('ENGL 1101', 3), done('ENGL 1102', 3), done('MATH 1113', 3), done('MATH 2211', 4),
  done('CSC 1301', 3), done('CSC 1301L', 1), done('CSC 1302', 3), done('CSC 1302L', 1), done('CSC 2510', 3),
  ip('MATH 2212', 4), ip('CSC 2720', 3),
];

const ctxOf = (taken) => {
  // prereqCheck's ctx, built the way makePlan builds it (record + unknown Area F).
  const has = new Map(taken.map((t) => [t.code, { status: t.status, belowC: !!t.belowC }]));
  return { has, audit: null, hours: null, areaF: null };
};

test('planning requests are recognized; logistics and fact questions are not', () => {
  for (const q of [
    'Hello, Martin can you help me pick up my classes for my next semester?',
    'what classes should I take in spring?',
    'What should I take next?',
    'can you recommend some CS electives',
    'help me plan my schedule',
    'which courses can I take',
  ]) assert.ok(isPlanningRequest(q), q);
  for (const q of [
    'When does registration open for next semester classes?',
    'can I take classes pass/fail?',
    'how do I register for classes',
    'what are the prerequisites for CSC 4350?',
    'Is there a fee for dropping classes?',
    'what is the tuition for next semester',
  ]) assert.ok(!isPlanningRequest(q), q);
});

test('course codes in free text', () => {
  assert.deepEqual(codesIn("I've taken csc1301, CSC 1302L, Math 2211 and ENGL-1101"), ['CSC 1301', 'CSC 1302L', 'MATH 2211', 'ENGL 1101']);
  assert.deepEqual(codesIn('room 2211 and ABCD 1234'), []); // not a GSU subject
});

test('planningTurn: asks without a record, reads a course list in reply, uses the audit when there is one', () => {
  assert.equal(planningTurn([user('help me pick my classes')], null).mode, 'ask');
  assert.equal(planningTurn([user('when is the drop deadline?')], null), null);

  const reply = planningTurn([user('help me pick my classes'), bot(PLAN_ASK), user('CSC 1301, CSC 1302 and MATH 2211')], null);
  assert.equal(reply.mode, 'listed');
  assert.deepEqual(reply.taken.map((t) => t.code), ['CSC 1301', 'CSC 1302', 'MATH 2211']);

  // Codes in the request itself count only when the student says they took them.
  assert.equal(planningTurn([user('plan my classes, I want CSC 4350')], null).mode, 'ask');
  assert.equal(planningTurn([user("I've taken CSC 1301 and CSC 1302, what classes should I take?")], null).mode, 'listed');

  const audit = { areas: [], checks: [], hours: { done: 30, inProgress: 0 }, taken: [done('CSC 1301', 3)] };
  assert.equal(planningTurn([user('what should I take next')], audit).mode, 'audit');

  // A refinement right after a planning request stays in planning; an unrelated question does not.
  const asked = [user('help me pick my classes'), bot('...')];
  assert.ok(planningTurn([...asked, user('I like AI, 12 credits please')], audit));
  assert.equal(planningTurn([...asked, user('when is the drop deadline?')], audit), null);
});

test('prerequisite rules: met, missing, in progress, grade below C', () => {
  const base = [done('CSC 2720'), done('CSC 3210'), done('CSC 3210L'), done('CSC 3320')];
  assert.equal(prereqCheck('CSC 4350', ctxOf(base)).ok, true);

  const missing = prereqCheck('CSC 4350', ctxOf(base.filter((t) => t.code !== 'CSC 3320')));
  assert.equal(missing.ok, false);
  assert.ok(missing.need.some((n) => n.includes('CSC 3320')));

  const pending = prereqCheck('CSC 4350', ctxOf([...base.slice(1), ip('CSC 2720')]));
  assert.equal(pending.ok, true);
  assert.deepEqual(pending.assumes, ['CSC 2720']);

  const low = prereqCheck('CSC 4350', ctxOf([...base.slice(1), { ...done('CSC 2720'), belowC: true }]));
  assert.equal(low.ok, false);
  assert.ok(low.need.some((n) => /CSC 2720 with a C/.test(n)));
});

test('a plan only suggests courses that are offered, ready and not taken, within the target load', () => {
  const p = makePlan({ taken: SOPHOMORE, request: 'help me pick my classes' });
  const takenCodes = new Set(SOPHOMORE.map((t) => t.code));
  assert.ok(p.suggested.length > 0);
  for (const c of p.suggested) {
    assert.ok(!takenCodes.has(c.code), `${c.code} already taken`);
    assert.ok(COURSES.courses[c.code].offered[TERM].sections > 0, `${c.code} not offered`);
    assert.notEqual(c.ok, false, `${c.code} not ready`);
  }
  const hours = p.suggested.reduce((n, c) => n + c.hours, 0);
  assert.ok(hours <= p.target + 1, `${hours} hours`);
  assert.ok(p.blocked.some((c) => c.code === 'CSC 4350'), 'capstone is not ready for a sophomore');
  // Suggestions that rely on current courses say so, and only ever lean on in-progress ones.
  const inProgress = SOPHOMORE.filter((t) => t.status === 'in_progress').map((t) => t.code);
  assert.ok(p.assumes.includes('CSC 2720'));
  assert.ok(p.assumes.every((c) => inProgress.includes(c)), p.assumes.join());

  const facts = planFacts(p);
  assert.match(facts, /SUGGESTED/);
  assert.ok(facts.length < 4000, 'facts stay small for the 8K TPM budget');
});

test('stated interests and hours shape the plan', () => {
  const p = makePlan({ taken: SOPHOMORE, request: 'I like AI, about 12 credits' });
  assert.equal(p.target, 12);
  assert.match(p.electives[0].title, /ARTIFICIAL INTELLIGENCE|AI\b/);
});

test('finished students get no suggestions; older audits without a taken list still plan', () => {
  const finished = makePlan({ taken: [], audit: { verdict: 'on_track', areas: [], hours: { done: 110, inProgress: 10 } } });
  assert.match(planFacts(finished), /no further courses are needed/);

  const old = { verdict: 'remaining', checks: [], hours: { done: 30, inProgress: 0 }, areas: [
    { id: 'major_area', status: 'missing', needed: 48, done: 0, inProgress: 0, items: [{ label: 'CSC 2720', status: 'missing', courses: [], missing: ['CSC 2720'] }], electives: { needed: 16, done: 0, inProgress: 0, minCourses: 4, count: 0, courses: [] } },
    { id: 'field_of_study', status: 'in_progress', needed: 18, done: 14, inProgress: 4, items: [{ label: 'CSC 1302 + CSC 1302L', status: 'done', courses: ['CSC 1302', 'CSC 1302L'], missing: [] }] },
  ] };
  const turn = planningTurn([user('what should I take next semester?')], old);
  assert.deepEqual(turn.taken.map((t) => t.code).sort(), ['CSC 1302', 'CSC 1302L']);
  assert.doesNotThrow(() => planFacts(makePlan(turn)));
});

test('courseSources: the class search entry for named courses, unknown codes apart', () => {
  const { sources, unknown } = courseSources('Is csc4520 hard? And what about CSC 4123 and ENGL 1101?');
  assert.deepEqual(sources.map((s) => s.title), ['CSC 4520 Design & Analysis: Algorithms', 'ENGL 1101 English Composition I']);
  assert.deepEqual(unknown, ['CSC 4123']);
  assert.match(sources[0].text, /4 credit hours/);
  assert.match(sources[0].text, /Prerequisites enforced at registration: \(CSC 2720 \(C\)/);
  assert.match(sources[1].text, /sections?, \d+ with open seats/);
  assert.equal(courseSources('what is the add/drop deadline').sources.length, 0);
});

test('takenFacts: codes only, passed and current apart', () => {
  const facts = takenFacts([done('CSC 1301', 3), { code: 'MATH 2211', status: 'done', hours: 4, belowC: true }, ip('CSC 2720', 3)]);
  assert.equal(facts, 'Courses this student has already passed: CSC 1301, MATH 2211.\nCourses this student is taking now: CSC 2720.');
  assert.doesNotMatch(facts, /belowC|grade/i);
});
