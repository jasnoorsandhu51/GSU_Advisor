import assert from 'node:assert/strict';
import test from 'node:test';

import { isPlanningRequest, PLAN_ASK } from './plan.js';
import {
  courseEdits, emptyPrefs, isScheduleRequest, liveSeats, makeSchedule, normalize, parsePrefs, SCHEDULE_ASK, scheduleText, scheduleTurn, searchSchedule,
} from './schedule.js';

const user = (content) => ({ role: 'user', content });
const bot = (content) => ({ role: 'assistant', content });

// A section as fetch_classes.py writes it: days "MW", times "0930".
let crn = 10000;
const sec = (course, days, start, end, extra = {}) =>
  normalize({
    crn: String(crn++), course, seq: '001', title: course, hours: 3, type: 'Lecture', campus: 'Atlanta', mode: 'Tech enhanced',
    part_of_term: '1', seats: 10, capacity: 40, attributes: [], instructors: ['Doe, Jane'],
    meetings: days ? [{ days, start, end, building: 'Langdale Hall', room: '100', dates: ['01/11/2027', '05/04/2027'] }] : [],
    ...extra,
  });
const lookup = (sections) => (code) => sections.filter((s) => s.course === code);
const item = (code, kind = 'named') => ({ codes: [code], kind, why: 'test' });
const pickOf = (r, code) => r.picks.find((p) => p.item.codes.includes(code))?.section;

const overlaps = (a, b) =>
  a.meetings.some((x) => b.meetings.some((y) => [...x.days].some((d) => y.days.includes(d)) && x.start < y.end && y.start < x.end));

test('preferences in plain words', () => {
  const p = (t) => parsePrefs(t);
  assert.deepEqual([...p('no classes on Mondays or Fridays').noDays], ['M', 'F']);
  assert.deepEqual([...p("I don't want to come in on Wednesday").noDays], ['W']);
  assert.deepEqual([...p('I work Fridays').noDays], ['F']);
  assert.deepEqual([...p('keep fridays free').noDays], ['F']);
  assert.deepEqual([...p('only TTh').onlyDays], ['T', 'R']);
  assert.deepEqual([...p('only on mondays and wednesdays').onlyDays], ['M', 'W']);
  assert.equal(p('nothing before 10am').earliest, 600);
  assert.equal(p('no early classes').earliest, 600);
  assert.equal(p('no classes after 3').latest, 900);
  assert.equal(p('done by 12').latest, 720);
  assert.equal(p('mornings only').window, 'morning');
  assert.equal(p('no mornings').window, null);
  assert.equal(p('no mornings').earliest, 720);
  assert.equal(p('all online').mode, 'online');
  assert.equal(p('async online please').mode, 'async');
  assert.equal(p('no online classes').mode, 'in_person');
  assert.ok(p('as few days as possible').compact);
  // Words that only look like preferences.
  assert.equal(p('no monitoring before 2027').earliest, null);
  assert.equal(p("I'm free on mondays").noDays.size, 0);
});

test('course edits: drop, add, swap, instead of', () => {
  assert.deepEqual(courseEdits('swap CSC 4520 for CSC 4610'), [{ code: 'CSC 4520', op: 'remove' }, { code: 'CSC 4610', op: 'add' }]);
  assert.deepEqual(courseEdits('drop CSC 4520 and CSC 3320. add MATH 3020').map((e) => e.op), ['remove', 'remove', 'add']);
  assert.deepEqual(courseEdits('CSC 4610 instead of CSC 4520').map((e) => e.op), [null, 'remove']);
});

test('the search avoids clashes and full sections, and follows preferences', () => {
  const sections = [
    sec('CSC 1', 'MW', '0930', '1045'),
    sec('CSC 1', 'TR', '0930', '1045'),
    sec('CSC 2', 'MW', '0930', '1045'), // only section: CSC 1 has to move to TR
    sec('CSC 3', 'F', '0900', '1150'),
    sec('CSC 3', 'TR', '1300', '1415', { seats: 0 }), // full
    sec('CSC 3', 'MW', '1300', '1415'),
  ];
  const items = [item('CSC 1'), item('CSC 2'), item('CSC 3')];
  const r = searchSchedule(items, parsePrefs('no fridays'), { sectionsFor: lookup(sections) });
  const picked = r.picks.map((p) => p.section);
  assert.ok(picked.every(Boolean));
  for (const a of picked) for (const b of picked) if (a !== b) assert.ok(!overlaps(a, b), `${a.course} clashes with ${b.course}`);
  assert.equal(pickOf(r, 'CSC 1').meetings[0].days, 'TR');
  assert.equal(pickOf(r, 'CSC 3').meetings[0].days, 'MW');
  assert.ok(r.picks.every((p) => p.misses.length === 0));

  // A preference no section can meet is broken (and reported) rather than dropping the course.
  const only = searchSchedule([item('CSC 2')], parsePrefs('only TTh'), { sectionsFor: lookup(sections) });
  assert.ok(only.picks[0].section);
  assert.deepEqual(only.picks[0].misses, ['meets on Mon', 'meets on Wed']);
});

test('a course that cannot fit stays out; an elective slot takes any of its choices', () => {
  const sections = [sec('CSC 1', 'MW', '0930', '1045'), sec('CSC 2', 'MW', '1000', '1115'), sec('CSC 9', 'TR', '1000', '1115'), sec('CSC 8', 'MW', '1000', '1050')];
  const r = searchSchedule([item('CSC 1'), { codes: ['CSC 8', 'CSC 9'], kind: 'elective', why: 'CSC elective' }, item('CSC 2', 'elective')], emptyPrefs(), { sectionsFor: lookup(sections) });
  assert.equal(pickOf(r, 'CSC 1').course, 'CSC 1');
  assert.equal(pickOf(r, 'CSC 9').course, 'CSC 9');
  const left = r.picks.find((p) => !p.section);
  assert.equal(left.code, 'CSC 2');
  assert.equal(left.reason, 'clash');
});

test('half-term sections at the same time do not clash; honors sections need asking', () => {
  const first = sec('CSC 1', 'MW', '0930', '1045', { part_of_term: 'A', meetings: [{ days: 'MW', start: '0930', end: '1045', dates: ['01/11/2027', '02/27/2027'] }] });
  const second = sec('CSC 2', 'MW', '0930', '1045', { part_of_term: 'B', meetings: [{ days: 'MW', start: '0930', end: '1045', dates: ['03/01/2027', '04/23/2027'] }] });
  const r = searchSchedule([item('CSC 1'), item('CSC 2')], emptyPrefs(), { sectionsFor: lookup([first, second]) });
  assert.ok(r.picks.every((p) => p.section));

  const hon = sec('CSC 5', 'TR', '0930', '1045', { attributes: ['HC'] });
  assert.equal(searchSchedule([item('CSC 5')], emptyPrefs(), { sectionsFor: lookup([hon]) }).picks[0].section, null);
  assert.ok(searchSchedule([item('CSC 5')], parsePrefs('honors is fine'), { sectionsFor: lookup([hon]) }).picks[0].section);
});

test('schedule turns: requests, follow-ups, the plan offer, and what is not one', () => {
  assert.ok(isScheduleRequest('can you build me a schedule for spring?'));
  assert.ok(isScheduleRequest('what CRNs should I register for'));
  assert.ok(!isScheduleRequest('what is a CRN?'));
  assert.ok(!isScheduleRequest('how do I find the CRN for my class'));
  assert.ok(!isScheduleRequest('when does registration open?'));
  // "plan my schedule" stays with the planner (it picks the courses; the schedule comes after).
  assert.ok(!isScheduleRequest('help me plan my schedule') && isPlanningRequest('help me plan my schedule'));

  assert.equal(scheduleTurn([user('build my schedule')], null).mode, 'ask');
  assert.equal(scheduleTurn([user('when is the drop deadline?')], null), null);

  const named = scheduleTurn([user('make me a schedule with CSC 3210, MATH 2212 and ENGL 1102, no fridays')], null);
  assert.equal(named.mode, 'build');
  assert.deepEqual(named.wanted, ['CSC 3210', 'MATH 2212', 'ENGL 1102']);
  assert.deepEqual([...named.prefs.noDays], ['F']);

  // A reply to the ask is the course list; later rounds keep earlier preferences and apply edits.
  const reply = "Here's a possible Spring 2027 schedule: 10 hours [1].\n| x | 12345 | y |";
  const msgs = [user('build my schedule'), bot(SCHEDULE_ASK), user('CSC 3210 and MATH 2212, nothing before 10'), bot(reply)];
  const again = scheduleTurn([...msgs, user('no fridays, and swap MATH 2212 for MATH 2641')], null);
  assert.deepEqual(again.wanted, ['CSC 3210', 'MATH 2641']);
  assert.ok(again.removed.has('MATH 2212'));
  assert.equal(again.prefs.earliest, 600);
  assert.deepEqual([...again.prefs.noDays], ['F']);
  assert.deepEqual([...scheduleTurn([...msgs, user('show me another option')], null).avoid], ['12345']);
  // Questions and thanks after a schedule are not rebuilds.
  assert.equal(scheduleTurn([...msgs, user('is CSC 3210 hard?')], null), null);
  assert.equal(scheduleTurn([...msgs, user('thanks!')], null), null);

  // The plan offers a schedule; "yes" (or a preference) takes it, with the listed courses as the record.
  const planned = [user("I've taken CSC 1301 and CSC 1302, what should I take?"), bot('... Want me to build a weekly schedule with times and CRNs?')];
  const yes = scheduleTurn([...planned, user('ok')], null);
  assert.equal(yes.mode, 'build');
  assert.equal(yes.record.mode, 'listed');
  assert.ok(scheduleTurn([...planned, user('yes, mornings only')], null));
  assert.equal(scheduleTurn([...planned, user('what is CSC 2720 about?')], null), null);

  // Listed in reply to the plan's ask: still the record, not courses to schedule.
  const t = scheduleTurn([user('help me pick my classes'), bot(PLAN_ASK), user('CSC 1301, CSC 1302'), bot('... a schedule with CRNs?'), user('yes')], null);
  assert.deepEqual(t.wanted, []);
  assert.deepEqual(t.record.taken.map((x) => x.code), ['CSC 1301', 'CSC 1302']);
});

// A second-year CS student (same as plan.test.js), listed instead of a transcript.
const SOPHOMORE = "I've taken ENGL 1101, ENGL 1102, MATH 1113, MATH 2211, CSC 1301, CSC 1302, CSC 2510, CSC 2720 and MATH 2212.";
const seats = (n) => async (crns) => Object.fromEntries(crns.map((c) => [c, { seats: n, capacity: 40, at: 0 }]));

test('a schedule from a record: planned courses, labs with lectures, no clashes, preferences kept', async () => {
  const turn = scheduleTurn([user(`${SOPHOMORE} Build my schedule, no Fridays, nothing before 10am`)], null);
  const r = await makeSchedule(turn, { check: seats(5), now: new Date('2026-12-15T22:00:00Z') });
  const picked = r.picks.filter((p) => p.section).map((p) => p.section);
  assert.ok(picked.length >= 3, `${picked.length} sections`);
  for (const a of picked) for (const b of picked) if (a !== b) assert.ok(!overlaps(a, b), `${a.course} clashes with ${b.course}`);
  for (const s of picked) for (const m of s.meetings) {
    assert.ok(!m.days.includes('F'), `${s.course} on Friday`);
    assert.ok(m.start >= 600, `${s.course} before 10`);
  }
  const codes = picked.map((s) => s.course);
  if (codes.includes('CSC 3210')) assert.ok(codes.includes('CSC 3210L'), 'lab goes with the lecture');
  assert.ok(picked.reduce((n, s) => n + s.hours, 0) <= 16);

  const text = scheduleText(r);
  assert.match(text, /^Here's a possible Spring 2027 schedule/);
  assert.match(text, /Seats checked live at 5:00 pm/);
  for (const s of picked) assert.ok(text.includes(`| ${s.crn} |`), s.crn);
  assert.match(text, /\*\*Free:\*\* Fri/);
});

test('sections that filled since the fetch are swapped; a failed live check falls back to the file', async () => {
  const turn = scheduleTurn([user('schedule CSC 3320 for me')], null);
  const first = (await makeSchedule(turn, { check: seats(5) })).picks[0].section.crn;
  const full = new Set([first]);
  const r = await makeSchedule(turn, { check: async (crns) => Object.fromEntries(crns.map((c) => [c, { seats: full.has(c) ? 0 : 7, capacity: 40 }])) });
  assert.notEqual(r.picks[0].section.crn, first);
  assert.match(scheduleText(r), new RegExp(`picked other sections: CSC 3320 CRN ${first}`));

  const down = await makeSchedule(turn, { check: async (crns) => Object.fromEntries(crns.map((c) => [c, null])) });
  assert.equal(down.liveAt, null);
  assert.match(scheduleText(down), /Seats as of .*the live check didn't answer/);
});

test('courses that are not offered, or not real, are named in the notes', async () => {
  const r = await makeSchedule(scheduleTurn([user('schedule CSC 3320, CSC 9999 and CSC 1234')], null), { check: seats(5) });
  assert.match(scheduleText(r), /CSC 1234 isn't in the Spring 2027 class search/);
  assert.match(scheduleText(r), /CSC 9999 has no sections you can pick/); // permission-only (dissertation)
});

test("live seats are read from the class search's enrollment page (maximum minus actual)", async () => {
  const page = '<section aria-labelledby="enrollmentInfo">\r\n<span class="status-bold">Enrollment Actual:</span> <span\r\n dir="ltr">30</span><br/>\r\n' +
    '<span class="status-bold">Enrollment Maximum:</span> <span\r\n dir="ltr">44</span><br/>';
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push(String(init.body));
    return new Response(init.body.get('courseReferenceNumber') === '00002' ? '<html>maintenance</html>' : page, { status: 200 });
  };
  try {
    const seats = await liveSeats(['00001', '00002']);
    assert.deepEqual({ seats: seats['00001'].seats, capacity: seats['00001'].capacity }, { seats: 14, capacity: 44 });
    assert.equal(seats['00002'], null); // an unexpected page is "unknown", never "0 seats"
    assert.ok(asked.every((b) => b.includes('term=202701')));
  } finally {
    globalThis.fetch = real;
  }
});
