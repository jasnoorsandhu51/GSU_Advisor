// Schedule builder: the plan's courses (or the ones the student names) -> one section each, with CRNs, no time
// clashes, open seats and the student's day / time / online preferences, from the term's sections file
// (ingest/fetch_classes.py). Only the sections it picks get a live seat check against GSU's public class search.
// No LLM: the reply is built here, so CRNs are never retyped by a model and it costs no Groq quota.
import { readFileSync } from 'node:fs';

import COURSES from '../data/courses.json' with { type: 'json' };
import { CATALOG, codesIn, contextFor, LOGISTICS, makePlan, prereqCheck, studentRecord, TERM, TERM_NAME, TOOK } from './plan.js';

const BANNER = COURSES.source.replace(/\/classSearch\/classSearch$/, ''); // .../StudentRegistrationSsb/ssb
const UA = 'gsu-advisor/0.1 (unofficial student project)';

export const SCHEDULE_SOURCES = [
  { n: 1, title: `GSU class search, ${TERM_NAME}`, url: COURSES.source, section: 'Sections, times and seats', score: 1 },
];

// ---------- sections ----------

// Permission-only rows (no set times, not something to "pick") and Perimeter associate-degree sections.
const SKIP_TYPE = /directed study|independent study|thesis|dissertation|internship|practicum|practice teaching/i;
const ASSOCIATE = /associates/i;

const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2));
const isoDate = (mdy) => (mdy ? mdy.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$1-$2') : null);

// "Islam, S M Towhidul (Towhid)" -> "Towhid Islam"; "Venkateswara, Hemanth (Hemanth Venkateswara)" -> as given.
function person(name) {
  const m = name.trim().replace(/\s*\.$/, '').match(/^([^,]+),\s*([^(]*?)\s*(?:\(([^)]+)\).*)?$/);
  if (!m) return name.trim();
  const [, last, given, preferred] = m;
  if (preferred?.includes(' ')) return preferred;
  return `${preferred || given.split(' ')[0]} ${last}`.trim();
}

export function normalize(s) {
  const online = /^online/i.test(s.campus ?? '') || /fully distance|entirely at a distance/i.test(s.mode ?? '');
  const meetings = (s.meetings ?? [])
    .filter((m) => m.days && m.start && m.end)
    .map((m) => ({
      days: m.days,
      start: toMin(m.start),
      end: toMin(m.end),
      from: isoDate(m.dates?.[0]),
      to: isoDate(m.dates?.[1]),
      where: online ? 'Online' : [m.building, m.room].filter((x) => x && !/^(?:NA|TBA|Not Applicable)$/i.test(x)).join(' ') || 'TBA',
    }));
  if (!meetings.length && !online) return null; // in person with times to be announced: can't place it in a week
  const dates = s.meetings?.[0]?.dates;
  return {
    crn: s.crn,
    course: s.course,
    hours: CATALOG[s.course]?.hours ?? s.hours ?? 3,
    seats: s.seats ?? 0,
    capacity: s.capacity ?? null,
    honors: (s.attributes ?? []).includes('HC') || /^HON\b/.test(s.title ?? ''),
    campus: online ? 'Online' : s.campus,
    online,
    async: online && !meetings.length,
    meetings,
    instructors: (s.instructors ?? []).map(person),
    partTerm: s.part_of_term && s.part_of_term !== '1' && dates?.[0] ? [isoDate(dates[0]), isoDate(dates[1])] : null,
  };
}

let DATA;
function data() {
  if (!DATA) {
    const raw = JSON.parse(readFileSync(new URL(`../data/sections-${TERM}.json`, import.meta.url), 'utf8'));
    const byCourse = new Map();
    for (const s of raw.sections) {
      if (ASSOCIATE.test(s.campus ?? '') || SKIP_TYPE.test(s.type ?? '')) continue;
      const sec = normalize(s);
      if (!sec) continue;
      if (!byCourse.has(s.course)) byCourse.set(s.course, []);
      byCourse.get(s.course).push(sec);
    }
    DATA = { byCourse, fetchedAt: raw.fetched_at };
  }
  return DATA;
}

const sectionsOf = (code) => data().byCourse.get(code) ?? [];

// ---------- preferences ----------

const DAY_NAMES = { M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri', S: 'Sat', U: 'Sun' };
const DAY = String.raw`(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?\b`;
const DAYS = String.raw`${DAY}(?:\s*(?:,|\/|&|and|or)\s*${DAY})*`;
const ABBR = String.raw`(?:MWF|MW|TR|TTh|TuTh)`;
const TIME = String.raw`(?:noon|\d{1,2}(?::\d{2})?(?!\d)\s*(?:[ap]\.?m\.?)?)`;

function dayLetters(list) {
  const out = new Set();
  for (const [w] of list.toLowerCase().matchAll(new RegExp(DAY, 'g'))) {
    out.add(w.startsWith('thu') ? 'R' : w.startsWith('sun') ? 'U' : w.startsWith('tu') ? 'T' : w[0].toUpperCase());
  }
  return out;
}
const abbrLetters = (a) => new Set(/^T/i.test(a) ? ['T', 'R'] : a.toUpperCase().split(''));

// "10", "10:30", "2pm", "noon" -> minutes after midnight. No am/pm: 8-11 are morning, 12 noon, 1-7 afternoon.
function minutes(t) {
  if (/noon/i.test(t)) return 720;
  const [, h, m = '0', ap = ''] = t.match(/(\d{1,2})(?::(\d{2}))?\s*([ap])?/i);
  let hour = Number(h) % 12;
  if (/p/i.test(ap) || (!ap && ((hour >= 1 && hour <= 7) || Number(h) === 12))) hour += 12;
  return hour * 60 + Number(m);
}

export const emptyPrefs = () => ({ noDays: new Set(), onlyDays: null, earliest: null, latest: null, window: null, mode: null, campus: null, compact: false, honors: false });

const RESET = /\b(?:start\s+over|reset|from\s+scratch|forget\s+(?:that|those|my\s+preferences))\b/i;

// One message -> the preferences it states, merged into prefs (later messages win).
export function parsePrefs(text, prefs = emptyPrefs()) {
  let t = ` ${text.toLowerCase()} `;
  const re = (s) => new RegExp(s, 'gi');
  const each = (pattern, fn) => {
    t = t.replace(re(pattern), (...m) => {
      fn(...m);
      return ' ';
    });
  };

  // days
  each(String.raw`\bno\s+(?:classes?\s+(?:on\s+)?)?(?:the\s+)?weekends?\b|\bnot\s+on\s+(?:the\s+)?weekends?\b`, () => { prefs.noDays.add('S'); prefs.noDays.add('U'); });
  each(String.raw`\b(?:only|just)\s+(?:on\s+)?(${ABBR})\b|\b(${ABBR})\s+only\b`, (_, a, b) => { prefs.onlyDays = abbrLetters(a ?? b); });
  each(String.raw`\b(?:only|just)\s+(?:on\s+)?(${DAYS})|\b(${DAYS})\s+only\b`, (_, a, b) => { prefs.onlyDays = dayLetters(a ?? b); });
  each(
    String.raw`\b(?:no|not\s+on|nothing\s+on|none\s+on|without|avoid|skip|free|off\s+on|work(?:ing)?(?:\s+on)?)\s+(?:class(?:es)?\s+(?:on\s+)?)?(?:the\s+)?(${DAYS})|\b(?:don'?t|do\s+not|can'?t|cannot)\b[^.?!,]{0,30}?\bon\s+(${DAYS})|\bkeep\s+(${DAYS})\s+(?:free|open|off|clear)|\b(${DAYS})\s+(?:off|free)\b`,
    (_, a, b, c, d) => dayLetters(a ?? b ?? c ?? d).forEach((x) => prefs.noDays.add(x)),
  );
  each(String.raw`\b(?:two|2|three|3)\s+days?\s+(?:a|per)\s+week\b|\b(?:fewer|fewest|less)\s+days\b|\bas\s+few\s+days\b|\bcompact\b|\bcondensed\b|\bno\s+gaps\b|\bback\s+to\s+back\b`, () => { prefs.compact = true; });

  // times
  each(String.raw`\b(?:no(?:thing)?|not|none)\s+(?:class(?:es)?\s+)?(?:before|earlier\s+than|until)\s+(${TIME})|\b(?:start(?:ing)?|begin(?:ning)?)\s+(?:no\s+earlier\s+than|after|at\s+or\s+after)\s+(${TIME})|\bwork(?:ing)?\s+(?:until|till|til)\s+(${TIME})`, (_, a, b, c) => { prefs.earliest = minutes(a ?? b ?? c); });
  each(String.raw`\b(?:no(?:thing)?|not|none)\s+(?:class(?:es)?\s+)?(?:after|later\s+than|past)\s+(${TIME})|\b(?:done|finish(?:ed)?|out|free|end(?:ing)?)\s+(?:by|before)\s+(${TIME})|\bwork(?:ing)?\s+(?:at|from|after|starting(?:\s+at)?)\s+(${TIME})`, (_, a, b, c) => { prefs.latest = minutes(a ?? b ?? c); });
  each(String.raw`\bno\s+mornings?(?:\s+class(?:es)?)?\b|\bno\s+morning\s+class(?:es)?\b`, () => { prefs.earliest = 720; });
  each(String.raw`\bno\s+early(?:\s+(?:class(?:es)?|mornings?))?\b|\bnot\s+a\s+morning\s+person\b|\bsleep\s+in\b`, () => { prefs.earliest = Math.max(prefs.earliest ?? 0, 600); });
  each(String.raw`\bno\s+afternoons?(?:\s+class(?:es)?)?\b`, () => { prefs.latest = 720; });
  each(String.raw`\bno\s+(?:evening|night|late)(?:s|\s+class(?:es)?)?\b|\bnot?\s+at\s+night\b`, () => { prefs.latest = 1050; });
  each(String.raw`\bmornings?\b`, () => { prefs.window = 'morning'; });
  each(String.raw`\bafternoons?\b`, () => { prefs.window = 'afternoon'; });
  each(String.raw`\b(?:evenings?|nights?|after\s+work)\b`, () => { prefs.window = 'evening'; });

  // how and where
  each(String.raw`\b(?:no|not|without|avoid)\s+online\b|\bin[-\s]person\b|\bon[-\s]campus\b|\bface[-\s]to[-\s]face\b|\bf2f\b`, () => { prefs.mode = 'in_person'; });
  each(String.raw`\bonline\b|\bremote(?:ly)?\b|\bvirtual\b`, () => { prefs.mode = 'online'; });
  each(String.raw`\basync(?:hronous)?\b|\bself[-\s]paced\b|\bno\s+set\s+times?\b`, () => { prefs.mode = 'async'; });
  each(String.raw`\balpharetta\b`, () => { prefs.campus = 'Alpharetta'; });
  each(String.raw`\b(?:atlanta|downtown)\b`, () => { prefs.campus = 'Atlanta'; });
  each(String.raw`\bhonors?\b`, () => { prefs.honors = true; });
  return prefs;
}

export function hasPrefs(text) {
  const p = parsePrefs(text);
  return !!(p.noDays.size || p.onlyDays || p.earliest != null || p.latest != null || p.window || p.mode || p.campus || p.compact || p.honors);
}

// ---------- course edits: "drop CSC 4520", "swap CSC 4520 for CSC 4610", "add MATH 3020" ----------

const REMOVE = /\b(?:drop|remove|without|skip|no|not|minus|except|exclude|swap(?:\s+out)?|replace|instead\s+of|get\s+rid\s+of|take\s+out|cut)\b/gi;
const ADD = /\b(?:add|include|also|plus|with|for|want|take|taking|swap\s+in|instead|and\s+then)\b/gi;

// -> [{code, op: 'add' | 'remove' | null}] in order. A code takes the last add/remove word before it in its
// sentence; "and" / "," carry the previous word on ("drop CSC 4520 and CSC 3320").
export function courseEdits(text) {
  const out = [];
  for (const m of text.matchAll(/\b([A-Za-z]{2,4})\s?-?(\d{4}[A-Za-z]?)\b/g)) {
    const [code] = codesIn(m[0]);
    if (!code) continue;
    const before = text.slice(0, m.index);
    const sentence = before.slice(before.search(/[^.;!?]*$/));
    const last = (re) => [...sentence.matchAll(re)].reduce((best, x) => Math.max(best, x.index + x[0].length), -1);
    const [rm, add] = [last(REMOVE), last(ADD)];
    const op = rm < 0 && add < 0 ? null : rm >= add ? 'remove' : 'add';
    if (!out.some((e) => e.code === code)) out.push({ code, op });
  }
  return out;
}

// ---------- intent ----------

export const SCHEDULE_ASK =
  `I can build a ${TERM_NAME} schedule with CRNs and no time clashes. Tell me the courses you want, like ` +
  '"CSC 2720, CSC 3210, MATH 2212", and any preferences (no Fridays, mornings, online). Or upload your unofficial ' +
  "transcript with the paperclip and I'll pick the courses too (Computer Science B.S.).";

const REPLY_HEAD = /^(?:Here's a possible|I couldn't build a) [A-Z][a-z]+ \d{4} schedule/;
export const isScheduleReply = (text) => REPLY_HEAD.test(text) || text.startsWith(SCHEDULE_ASK.slice(0, 50));

const SCHEDULE_RES = [
  /\bcrns?\b/i,
  /\b(?:build|make|create|put\s+together|generate|draft|set\s+up|design|give|show|plan\s+out|map\s+out|arrange|work\s+out)\b[^.?!]{0,40}?\b(?:schedule|timetable)\b/i,
  /\b(?:which|what|pick|choose|find|best)\b[^.?!]{0,30}\bsections?\b/i,
  /\bschedule\s+(?:me|my|these|those|them)\b/i,
  /^\s*(?:(?:please|can\s+you|could\s+you|pls)\s+)?schedule\s+(?:[a-z]{2,4}\s?\d{4}|classes|courses)\b/i, // "schedule CSC 3320 and MATH 2641"
  /\bfit\b[^.?!]{0,40}\b(?:into|in)\s+(?:a|my|one)\s+schedule\b/i,
];
const CRN_QUESTION = /\bwhat\s+(?:is|are|does)\s+(?:a\s+)?crns?\b|\bcrns?\s+(?:mean|stand)/i;
export const isScheduleRequest = (text) => !CRN_QUESTION.test(text) && !LOGISTICS.test(text) && SCHEDULE_RES.some((re) => re.test(text));

const QUESTION = /^\s*(?:what|why|who|whose|how|is|are|does|do|did|tell\s+me|explain|where|when)\b/i;
const REDO = /\b(?:different|another|other|rebuild|redo|again|reshuffle|shuffle|alternative|change|swap|switch|move)\b/i;
const ANOTHER = /\b(?:different|another|other\s+(?:option|one|schedule|sections?|times?)|alternative|reshuffle|shuffle)\b/i;
const HOURS = /\b\d{1,2}\s*(?:credits?|credit\s+hours|hours|hrs)\b/i;
const INTEREST = /\b(?:interested|i\s+(?:like|love|enjoy|prefer))\b/i;
const AFFIRM = /^\s*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|please|do\s+it|go\s+ahead|let'?s\s+do\s+it|sounds\s+good)\b/i;

// A follow-up that changes the schedule just given ("no Fridays", "swap CSC 4520", "12 credits").
export const isRefine = (text) =>
  !QUESTION.test(text) && (hasPrefs(text) || courseEdits(text).some((e) => e.op) || REDO.test(text) || HOURS.test(text) || INTEREST.test(text));

// -> null (not a schedule turn), {mode: 'ask'} or {mode: 'build', record, wanted, removed, prefs, request}.
export function scheduleTurn(messages, audit) {
  const last = messages.at(-1).content;
  const prev = messages.at(-2)?.role === 'assistant' ? messages.at(-2).content : '';
  // The plan reply ends by offering a schedule with CRNs: "yes" or a preference takes it up.
  const offered = !isScheduleReply(prev) && /\bschedule\b/i.test(prev) && /\bCRNs?\b/.test(prev);

  let start;
  if (isScheduleReply(prev) && (isScheduleRequest(last) || isRefine(last) || (prev.startsWith(SCHEDULE_ASK.slice(0, 50)) && codesIn(last).length))) {
    start = messages.length - 1;
    // Back over the earlier rounds of this schedule, so their preferences and edits still apply.
    while (start >= 2 && messages[start - 1].role === 'assistant' && isScheduleReply(messages[start - 1].content) && messages[start - 2].role === 'user' && !RESET.test(messages[start].content)) start -= 2;
  } else if (isScheduleRequest(last) || (offered && (AFFIRM.test(last) || hasPrefs(last)))) {
    start = messages.length - 1;
  } else {
    return null;
  }

  const prefs = emptyPrefs();
  const state = new Map(); // code -> 'in' | 'out', in order of first mention
  for (let i = start; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    if (RESET.test(m.content)) {
      Object.assign(prefs, emptyPrefs());
      state.clear();
    }
    parsePrefs(m.content, prefs);
    if (TOOK.test(m.content)) continue; // "I've taken ...": the record, not the courses wanted
    const initial = i === start || messages[i - 1]?.content.startsWith(SCHEDULE_ASK.slice(0, 50));
    const edits = courseEdits(m.content);
    const swapping = edits.some((e) => e.op === 'remove');
    for (const { code, op } of edits) {
      if (op === 'remove') state.set(code, 'out');
      else if (op === 'add' || initial || swapping) state.set(code, 'in');
    }
  }
  const wanted = [...state].filter(([, v]) => v === 'in').map(([c]) => c);
  const removed = new Set([...state].filter(([, v]) => v === 'out').map(([c]) => c));
  const record = studentRecord(messages, audit);
  if (!record && !wanted.length) return { mode: 'ask' };
  const request = messages.filter((m) => m.role === 'user').slice(-6).map((m) => m.content).join('\n');
  // "Another option": steer away from the sections in the schedule just shown (CRNs are read from its table).
  const avoid = new Set(ANOTHER.test(last) && isScheduleReply(prev) ? [...prev.matchAll(/\|\s*(\d{5})\s*\|/g)].map((m) => m[1]) : []);
  return { mode: 'build', record, wanted, removed, prefs, request, avoid };
}

// ---------- which courses ----------

const hoursOf = (code) => CATALOG[code]?.hours ?? 3;

// -> {items: [{codes, kind, why}], notes, plan}. An item is one course, or an elective slot (any one of its codes).
export function scheduleItems(turn, sectionsFor = sectionsOf) {
  const { record, wanted, removed } = turn;
  const notes = [];
  const items = [];
  const seen = new Set();
  const ctx = record ? contextFor(record.taken, record.audit) : null;
  const plan = record ? makePlan({ taken: record.taken, audit: record.audit, request: turn.request }) : null;
  if (plan?.finished && !wanted.length) return { items, notes, plan };

  const hours = () => items.reduce((n, it) => n + (it.hours ?? hoursOf(it.codes[0])), 0);
  const addCourse = (code, kind, why) => {
    if (seen.has(code) || removed.has(code)) return;
    seen.add(code);
    const sections = sectionsFor(code);
    if (!sections.length) {
      notes.push(CATALOG[code] ? `${code} has no sections you can pick in ${TERM_NAME}.` : `${code} isn't in the ${TERM_NAME} class search.`);
      return;
    }
    if (ctx?.has.get(code)?.status === 'done') notes.push(`Your record shows ${code} already passed; I included it because you asked.`);
    if (ctx && kind !== 'plan') {
      const r = prereqCheck(code, ctx);
      if (r.ok === false) notes.push(`${code}: your record doesn't show its prerequisites (${r.need.join(' and ')}), so PAWS may not let you register.`);
    }
    items.push({ codes: [code], kind, why });
    const coreqs = (CATALOG[code]?.coreqs_catalog_courses ?? []).filter((c) => !ctx?.has.has(c) && !wanted.includes(c));
    for (const c of coreqs) addCourse(c, 'coreq', `taken with ${code}`);
  };

  for (const code of wanted) addCourse(code, 'named', 'you asked for it');
  if (plan && !plan.finished) {
    const top = plan.target + 1;
    for (const c of plan.suggested) {
      const group = [c.code, ...(CATALOG[c.code]?.coreqs_catalog_courses ?? []).filter((x) => !seen.has(x) && !ctx.has.has(x))];
      if (seen.has(c.code) || removed.has(c.code) || hours() + group.reduce((n, x) => n + hoursOf(x), 0) > top) continue;
      addCourse(c.code, 'plan', c.for);
    }
    for (const slot of plan.slots) {
      const choices = slot.choices.filter((c) => !seen.has(c) && !removed.has(c) && sectionsFor(c).length);
      if (hours() + slot.hours > top) continue;
      if (choices.length) {
        items.push({ codes: choices, kind: 'elective', why: slot.kind, hours: slot.hours });
        choices.forEach((c) => seen.add(c));
      } else if (!slot.choices.length) {
        notes.push(`Room for one more ${slot.kind} (~${slot.hours} h): I can't choose it for you, but name it ("add HIST 2110") and I'll fit it in.`);
      }
    }
    if (plan.assumes.length) notes.push(`Assumes your current courses (${plan.assumes.join(', ')}) end with a C or higher.`);
  }
  if (!record && items.length) notes.push("I didn't check prerequisites (no transcript or course list): PAWS blocks courses you aren't cleared for.");
  return { items, notes, plan };
}

// ---------- the search ----------

const clash = (a, b) =>
  a.meetings.some((x) =>
    b.meetings.some(
      (y) => [...x.days].some((d) => y.days.includes(d)) && x.start < y.end && y.start < x.end && (!x.from || !y.from || (x.from <= y.to && y.from <= x.to)),
    ),
  );

const WINDOWS = { morning: [0, 780], afternoon: [720, 1080], evening: [1020, 1440] };
const HARD = 100;

// Penalty for one section against the preferences, with the reasons a student would care about.
function sectionPenalty(s, prefs) {
  let penalty = 0;
  const misses = [];
  const miss = (points, why) => {
    penalty += points;
    if (!misses.includes(why)) misses.push(why);
  };
  for (const m of s.meetings) {
    for (const d of m.days) {
      if (prefs.noDays.has(d)) miss(HARD, `meets on ${DAY_NAMES[d]}`);
      else if (prefs.onlyDays && !prefs.onlyDays.has(d)) miss(HARD, `meets on ${DAY_NAMES[d]}`);
      else if (d === 'S' || d === 'U') penalty += 10;
    }
    if (prefs.earliest != null && m.start < prefs.earliest) miss(HARD, `starts at ${clock(m.start)} ${ampm(m.start)}`);
    if (prefs.latest != null && m.end > prefs.latest) miss(HARD, `ends at ${clock(m.end)} ${ampm(m.end)}`);
    const w = prefs.window && WINDOWS[prefs.window];
    if (w && (m.start < w[0] || m.end > w[1])) miss(15, `isn't in the ${prefs.window}`);
    if (m.start < 480) penalty += 3; // before 8 am
    if (m.end > 1170) penalty += 3; // past 7:30 pm
  }
  if (prefs.mode === 'online' && !s.online) miss(HARD, 'is in person');
  if (prefs.mode === 'async' && !s.async) miss(s.online ? 30 : HARD, s.online ? 'is online at set times' : 'is in person');
  if (prefs.mode === 'in_person' && s.online) miss(HARD, 'is online');
  if (prefs.campus && !s.online && s.campus !== prefs.campus) miss(HARD, `is at the ${s.campus} campus`);
  if (s.seats <= 2) penalty += 2; // likely gone by registration
  return { penalty, misses };
}

// Days on campus (fewer is better, much better when asked), idle gaps, and two physical campuses in a day.
function weekPenalty(picked, prefs) {
  const byDay = new Map();
  for (const s of picked) for (const m of s.meetings) for (const d of m.days) {
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push({ ...m, campus: s.campus });
  }
  let penalty = byDay.size * (prefs.compact ? 25 : 4);
  for (const ms of byDay.values()) {
    ms.sort((a, b) => a.start - b.start);
    for (let i = 1; i < ms.length; i++) {
      const gap = ms[i].start - ms[i - 1].end;
      if (gap > 20) penalty += (gap / 60) * (prefs.compact ? 6 : 1.5);
    }
    if (new Set(ms.filter((m) => m.campus !== 'Online').map((m) => m.campus)).size > 1) penalty += 40;
  }
  return penalty;
}

const SKIP_COST = { named: 1000, plan: 1000, coreq: 900, elective: 300 };
const MAX_CANDIDATES = 14;
const MAX_NODES = 60000;

// items -> {picks: [{item, section, misses} | {item, section: null, reason}]}: the lowest-penalty set of sections
// with no time clash. A course that can't fit stays unscheduled (at a cost), so there is always an answer.
export function searchSchedule(items, prefs, { sectionsFor = sectionsOf, exclude = new Set(), avoid = new Set() } = {}) {
  const groups = items.map((item) => {
    const byPattern = new Map();
    let all = 0;
    let open = 0;
    item.codes.forEach((code, rank) => {
      for (const s of sectionsFor(code)) {
        if (s.honors && !prefs.honors) continue;
        all++;
        if (s.seats <= 0 || exclude.has(s.crn)) continue;
        open++;
        const { penalty, misses } = sectionPenalty(s, prefs);
        // Same course at the same times in the same way: keep the one with the most seats.
        const key = `${s.course}|${s.campus}|${s.async}|${s.meetings.map((m) => `${m.days}${m.start}-${m.end}${m.from}`).join(',')}`;
        const cand = { s, cost: penalty + rank * 4 + (avoid.has(s.crn) ? 20 : 0), misses };
        const cur = byPattern.get(key);
        if (!cur || s.seats > cur.s.seats) byPattern.set(key, cand);
      }
    });
    const cands = [...byPattern.values()]
      .sort((a, b) => a.cost - b.cost || b.s.seats - a.s.seats || a.s.crn.localeCompare(b.s.crn))
      .slice(0, MAX_CANDIDATES);
    const reason = !all ? 'no sections' : !open ? 'full' : 'clash';
    return { item, cands, skip: SKIP_COST[item.kind] ?? 1000, reason };
  });

  const order = groups.map((_, i) => i).sort((a, b) => groups[a].cands.length - groups[b].cands.length);
  const dayWeight = prefs.compact ? 25 : 4;
  const chosen = new Array(groups.length).fill(null);
  let best = { cost: Infinity, picks: null };
  let nodes = 0;

  const days = (list) => new Set(list.flatMap((s) => s.meetings.flatMap((m) => [...m.days]))).size;
  function dfs(k, cost, picked) {
    if (++nodes > MAX_NODES) return;
    if (cost + days(picked) * dayWeight >= best.cost) return; // days only grow: a valid lower bound
    if (k === order.length) {
      const total = cost + weekPenalty(picked, prefs);
      if (total < best.cost) best = { cost: total, picks: [...chosen] };
      return;
    }
    const g = groups[order[k]];
    for (const c of g.cands) {
      if (picked.some((p) => clash(p, c.s))) continue;
      chosen[order[k]] = c;
      dfs(k + 1, cost + c.cost, [...picked, c.s]);
    }
    chosen[order[k]] = null;
    dfs(k + 1, cost + g.skip, picked);
  }
  dfs(0, 0, []);

  return {
    picks: groups.map((g, i) => {
      const c = best.picks?.[i];
      return c ? { item: g.item, section: c.s, misses: c.misses } : { item: g.item, section: null, reason: g.reason, code: g.item.codes[0] };
    }),
  };
}

// ---------- live seats ----------

const LIVE_TTL = 3 * 60 * 1000;
const liveCache = new Map(); // crn -> {seats, capacity, at}

async function fetchSeats(crn) {
  const res = await fetch(`${BANNER}/searchResults/getEnrollmentInfo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: new URLSearchParams({ term: TERM, courseReferenceNumber: crn }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`class search ${res.status}`);
  const html = await res.text();
  // GSU hides "Seats Available" on this page; it is maximum minus actual.
  // <span class="status-bold">Enrollment Actual:</span> <span dir="ltr">30</span>
  const num = (label) => Number(html.match(new RegExp(String.raw`${label}:\s*(?:</span>)?\s*<span[^>]*>\s*(\d+)`))?.[1]);
  const [actual, max] = [num('Enrollment Actual'), num('Enrollment Maximum')];
  if (!Number.isFinite(actual) || !Number.isFinite(max)) throw new Error('unexpected enrollment page');
  return { seats: Math.max(0, max - actual), capacity: max };
}

// crns -> {crn: {seats, capacity, at} | null}. Four at a time, cached for a few minutes; a failed lookup is null.
export async function liveSeats(crns) {
  const out = {};
  const todo = [];
  for (const crn of crns) {
    const hit = liveCache.get(crn);
    if (hit && Date.now() - hit.at < LIVE_TTL) out[crn] = hit;
    else todo.push(crn);
  }
  for (let i = 0; i < todo.length; i += 4) {
    await Promise.all(
      todo.slice(i, i + 4).map(async (crn) => {
        try {
          const r = { ...(await fetchSeats(crn)), at: Date.now() };
          liveCache.set(crn, r);
          out[crn] = r;
        } catch (err) {
          console.error('seat check failed:', crn, err?.message);
          out[crn] = null;
        }
      }),
    );
  }
  return out;
}

// ---------- the schedule ----------

// turn -> the schedule, with seats checked live for the chosen sections. A section that has filled since the
// sections file was fetched is swapped out and the search runs again (at most 3 rounds of checks).
export async function makeSchedule(turn, { check = liveSeats, sectionsFor = sectionsOf, now = new Date() } = {}) {
  const { items, notes, plan } = scheduleItems(turn, sectionsFor);
  const base = { term: TERM_NAME, fetchedAt: data().fetchedAt, notes, prefs: turn.prefs };
  if (plan?.finished && !items.length) return { ...base, finished: plan.finished };
  if (!items.length) return { ...base, picks: [] };

  const exclude = new Set();
  const live = {};
  const filled = [];
  let result;
  for (let round = 0; round < 3; round++) {
    result = searchSchedule(items, turn.prefs, { sectionsFor, exclude, avoid: turn.avoid });
    const crns = result.picks.filter((p) => p.section && !(p.section.crn in live)).map((p) => p.section.crn);
    if (!crns.length) break;
    try {
      Object.assign(live, await check(crns));
    } catch {
      break; // no live seats: the file's seats stand, and the reply says so
    }
    const full = result.picks.filter((p) => p.section && live[p.section.crn]?.seats === 0);
    if (!full.length || round === 2) break;
    for (const p of full) {
      exclude.add(p.section.crn);
      filled.push(`${p.section.course} CRN ${p.section.crn}`);
    }
  }
  const checked = result.picks.filter((p) => p.section).map((p) => live[p.section.crn]);
  return {
    ...base,
    picks: result.picks.map((p) => (p.section && live[p.section.crn] ? { ...p, live: live[p.section.crn] } : p)),
    filled,
    liveAt: checked.length && checked.every(Boolean) ? now : null,
    livePartly: checked.some(Boolean) && !checked.every(Boolean),
  };
}

// ---------- the reply ----------

function clock(min) {
  const h = Math.floor(min / 60);
  return `${((h + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')}`;
}
const ampm = (min) => (min < 720 ? 'am' : 'pm');
const span = (a, b) => (ampm(a) === ampm(b) ? `${clock(a)}–${clock(b)} ${ampm(b)}` : `${clock(a)} ${ampm(a)}–${clock(b)} ${ampm(b)}`);
const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayList = (days) => [...days].map((d) => DAY_NAMES[d]).join(' ');

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const KEEP_WORDS = new Set(['CTW', 'AI', 'US', 'UX', 'GIS', 'HCI', 'IOT', 'API']);
function titleCase(t) {
  return t
    .split(/(\s+|-|\/|&|:)/)
    .map((w, i) => {
      if (/^(?:I{1,3}|IV|V|VI)$/.test(w) || KEEP_WORDS.has(w)) return w;
      const lower = w.toLowerCase();
      return i > 0 && SMALL.has(lower) ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join('');
}

const when = (s) => {
  if (s.async) return 'Online, no set times';
  const text = s.meetings.map((m) => `${dayList(m.days)} ${span(m.start, m.end)}`);
  const unique = [...new Set(text)].join('; ');
  return s.partTerm ? `${unique} (${shortDate(s.partTerm[0])}–${shortDate(s.partTerm[1])})` : unique;
};
const where = (s) => {
  if (s.online) return s.async ? 'Online' : 'Online, live';
  const places = [...new Set(s.meetings.map((m) => m.where))].join('; ');
  return s.campus && s.campus !== 'Atlanta' ? `${s.campus}: ${places}` : places;
};
const cell = (x) => String(x).replace(/\|/g, '/');

function preferenceText(p) {
  const parts = [];
  if (p.noDays.size) parts.push(`no ${dayList([...p.noDays].sort((a, b) => 'MTWRFSU'.indexOf(a) - 'MTWRFSU'.indexOf(b)))}`);
  if (p.onlyDays) parts.push(`only ${dayList(p.onlyDays)}`);
  if (p.earliest != null) parts.push(`nothing before ${clock(p.earliest)} ${ampm(p.earliest)}`);
  if (p.latest != null) parts.push(`done by ${clock(p.latest)} ${ampm(p.latest)}`);
  if (p.window) parts.push(`${p.window}s`);
  if (p.mode) parts.push({ online: 'online', async: 'online, no set times', in_person: 'in person' }[p.mode]);
  if (p.campus) parts.push(`${p.campus} campus`);
  if (p.compact) parts.push('fewer days on campus');
  if (p.honors) parts.push('honors sections allowed');
  return parts.join(', ');
}

const timeIn = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).toLowerCase();
const dayOf = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

const CLOSING =
  'Register in PAWS (Register for Classes > Enter CRNs); seats change by the minute. This is an unofficial suggestion: ' +
  'confirm your courses with your advisor. To change it, tell me things like "no Fridays", "mornings only", "online", ' +
  '"swap CSC 4520" or "add MATH 3020".';

export function scheduleText(r) {
  if (r.finished) {
    return `I couldn't build a ${r.term} schedule from your transcript check: it shows ${r.finished === 'complete' ? 'every requirement met' : 'every requirement met once your current courses are passed'}, so there's nothing left to schedule. If you still want classes, name them (like "schedule CSC 4520 and MATH 3030").`;
  }
  const picked = r.picks.filter((p) => p.section);
  const missing = r.picks.filter((p) => !p.section);
  const notes = [...r.notes];
  if (!picked.length) {
    const why = missing.map((p) => `${p.code} (${p.reason === 'full' ? 'every section full' : 'no sections'})`).join(', ');
    return [`I couldn't build a ${r.term} schedule${why ? `: ${why}` : ''} [1].`, ...notes.map((n) => `- ${n}`), '', CLOSING].join('\n');
  }

  const hours = picked.reduce((n, p) => n + p.section.hours, 0);
  const prefs = preferenceText(r.prefs);
  const seatsWhen = r.liveAt
    ? `Seats checked live at ${timeIn(r.liveAt)}.`
    : `Seats as of ${dayOf(r.fetchedAt)}${r.livePartly ? ' (live check worked for some sections only)' : ' (the live check didn\'t answer)'}.`;
  const lines = [
    `Here's a possible ${r.term} schedule: ${hours} hours, no time clashes${prefs ? `, ${prefs}` : ''} [1]. ${seatsWhen}`,
    '',
    '| Course | CRN | When | Where | Instructor | Seats |',
    '|---|---|---|---|---|---|',
    ...picked.map(({ section: s, live }) => {
      const title = titleCase(CATALOG[s.course]?.title ?? '');
      const seats = live ?? s;
      return `| **${s.course}** ${cell(title)} (${s.hours} h) | ${s.crn} | ${cell(when(s))} | ${cell(where(s))} | ${cell(s.instructors.join(', ') || 'TBA')} | ${seats.seats}${seats.capacity ? ` of ${seats.capacity}` : ''} |`;
    }),
  ];

  // Week at a glance: classes per day, then the days left free.
  const week = [];
  for (const d of 'MTWRFSU') {
    const today = picked
      .flatMap(({ section: s }) => s.meetings.filter((m) => m.days.includes(d)).map((m) => ({ ...m, course: s.course })))
      .sort((a, b) => a.start - b.start);
    if (today.length) week.push(`- **${DAY_NAMES[d]}** ${today.map((m) => `${span(m.start, m.end)} ${m.course}`).join(' · ')}`);
  }
  const free = [...'MTWRF'].filter((d) => !picked.some(({ section: s }) => s.meetings.some((m) => m.days.includes(d))));
  if (week.length && free.length) week.push(`- **Free:** ${dayList(free)}`);
  const async = picked.filter(({ section: s }) => s.async).map(({ section: s }) => s.course);
  if (async.length) week.push(`- **Online, no set times:** ${async.join(', ')}`);
  if (week.length) lines.push('', '**Your week**', ...week);

  // Preferences no open section could meet, one note per kind of miss: "CSC 3210, MATH 2212: ... these are in person."
  const byMiss = new Map();
  for (const p of picked) if (p.misses.length) {
    const key = p.misses.join(', ');
    byMiss.set(key, [...(byMiss.get(key) ?? []), p.section.course]);
  }
  for (const [miss, codes] of byMiss) {
    const plural = miss.split(', ').map((x) => x.replace(/^is /, 'are ').replace(/^isn't /, "aren't ").replace(/^(meet|start|end)s /, '$1 ')).join(', ');
    const these = codes.length > 1 ? `these ${plural}` : `this one ${miss}`;
    notes.push(`${codes.join(', ')}: no open section fits every preference, so ${these}.`);
  }
  for (const p of picked) {
    if (p.item.kind === 'elective') notes.push(`${p.section.course} fills the ${p.item.why}; other choices: ${p.item.codes.filter((c) => c !== p.section.course).slice(0, 4).join(', ')}.`);
    if (p.item.kind === 'coreq') notes.push(`${p.section.course} is ${p.item.why}.`);
    if (p.live?.seats === 0) notes.push(`${p.section.course} CRN ${p.section.crn} is full right now: join the waitlist in PAWS or check back.`);
  }
  for (const p of missing) {
    const name = p.item.kind === 'elective' ? `The ${p.item.why}` : p.code;
    notes.push(
      p.reason === 'full'
        ? `${name}: every section was full as of ${dayOf(r.fetchedAt)}. Check PAWS for waitlists or openings.`
        : p.reason === 'clash'
          ? `${name}: couldn't fit it without a time clash${prefs ? ' or breaking your preferences' : ''}. Say "drop" another course to make room.`
          : `${name}: no sections to pick.`,
    );
  }
  if (r.filled.length) notes.push(`Filled since ${dayOf(r.fetchedAt)}, so I picked other sections: ${r.filled.join(', ')}.`);
  if (picked.some(({ section: s }) => s.partTerm)) notes.push('Dates in brackets are half-term sections.');
  if (notes.length) lines.push('', '**Notes**', ...notes.map((n) => `- ${n}`));
  lines.push('', CLOSING);
  return lines.join('\n');
}
