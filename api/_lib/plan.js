// Course planning: "help me pick my classes" -> what the student can take next term, worked out in code from
// the courses they have taken, cs_requirements.json (CS B.S.) and courses.json (GoSOLAR class search, see
// ingest/fetch_classes.py). The LLM only explains the result (prompts/plan.md), so it can't invent courses.
// Unofficial: prerequisites the data can't decide (placement tests, consent, mixed and/or in catalog prose)
// come back as "check", never as a yes.
import COURSES from '../data/courses.json' with { type: 'json' };
import REQ from '../data/cs_requirements.json' with { type: 'json' };

export const CATALOG = COURSES.courses;
export const TERM = Object.keys(COURSES.terms).sort().at(-1);
const TERM_INFO = COURSES.terms[TERM];
export const TERM_NAME = TERM_INFO.desc.replace(' Semester', ''); // "Spring 2027"
const SUBJECTS = new Set(Object.keys(CATALOG).map((c) => c.split(' ')[0]));
const AREA = Object.fromEntries(REQ.areas.map((a) => [a.id, a]));
const DEFAULT_HOURS = 15;

export const PLAN_SOURCES = [
  { n: 1, title: `GSU class search, ${TERM_NAME}`, url: COURSES.source, section: `Sections and prerequisites as of ${TERM_INFO.fetched_at.slice(0, 10)}`, score: 1 },
  { n: 2, title: `${REQ.program} requirements`, url: REQ.source, section: REQ.catalog, score: 1 },
];

// ---------- intent ----------

const COURSE_WORD = String.raw`(?:class(?:es)?|courses?|schedule|electives?)`;
export const LOGISTICS = /^\s*(?:when|where|how\s+(?:do|does|can|much|many|long)|what\s+time|is\s+there|are\s+there)\b/i;
const PLAN_RES = [
  // "help me pick my classes", "plan my schedule", "recommend some electives"
  new RegExp(String.raw`\b(?:pick|choose|select|plan|planning|figure\s+out|decide\s+on|build|recommend|suggest)\b[^.?!]{0,40}?\b${COURSE_WORD}\b`, 'i'),
  // "what classes should I take", "what should I take next"
  new RegExp(String.raw`\b(?:what|which)\s+(?:${COURSE_WORD}\s+)?(?:should|can|could|do)\s+i\s+take\b`, 'i'),
  // "my classes for next semester"
  new RegExp(String.raw`\b(?:i|me|my)\b[^.?!]{0,40}\b${COURSE_WORD}\b[^.?!]{0,30}\b(?:next|upcoming|coming)\s+(?:semester|term)\b`, 'i'),
  new RegExp(String.raw`\b(?:next|upcoming|coming)\s+(?:semester|term)\b[^.?!]{0,30}\b${COURSE_WORD}\b[^.?!]{0,30}\b(?:i|me|my)\b`, 'i'),
];

export const isPlanningRequest = (text) => !LOGISTICS.test(text) && PLAN_RES.some((re) => re.test(text));

// Follow-ups that refine a plan just given: hours, interests, electives, course codes.
const REFINE = /\b(?:\d{1,2}\s*(?:credits?|credit\s+hours|hours|hrs)|interested|interest|i\s+(?:like|love|enjoy|prefer)|into\b|electives?|lighter|heavier|online|in\s+person|[A-Za-z]{2,4}\s?\d{4})/i;

// The ask sent when there is no record to plan from; a reply to it is read as the list of courses taken.
export const PLAN_ASK =
  `I can suggest classes for ${TERM_NAME} from what you've already taken. Either upload your unofficial transcript ` +
  'with the paperclip (PAWS > Student Records > Unofficial Transcript; it is read in memory and not stored), or ' +
  'list the courses you have passed, like "CSC 1301, CSC 1302, MATH 2211". This works for the Computer Science B.S. for now.';

// -> null (not a planning turn) or {mode: 'audit' | 'listed' | 'ask', ...}.
export function planningTurn(messages, audit) {
  const users = messages.filter((m) => m.role === 'user').map((m) => m.content);
  const last = users.at(-1);
  const prevAssistant = messages.at(-2)?.role === 'assistant' ? messages.at(-2).content : '';
  const answeredAsk = prevAssistant.startsWith(PLAN_ASK.slice(0, 60));
  const planning =
    isPlanningRequest(last) ||
    (answeredAsk && codesIn(last).length > 0) ||
    (users.length > 1 && isPlanningRequest(users.at(-2)) && !LOGISTICS.test(last) && REFINE.test(last));
  if (!planning) return null;

  const rec = studentRecord(messages, audit);
  return rec ? { ...rec, request: users.slice(-2).join('\n') } : { mode: 'ask' };
}

// What the student has taken: the transcript check when there is one, else the courses they listed
// ("I've taken ...", or a reply to PLAN_ASK). -> {mode: 'audit' | 'listed', taken, audit} or null.
export function studentRecord(messages, audit) {
  if (audit?.areas) return { mode: 'audit', taken: takenFromAudit(audit), audit };
  const listed = [];
  messages.forEach((m, i) => {
    if (m.role !== 'user') return;
    const answersAsk = messages[i - 1]?.role === 'assistant' && messages[i - 1].content.startsWith(PLAN_ASK.slice(0, 60));
    if (answersAsk || TOOK.test(m.content)) for (const c of codesIn(m.content)) if (!listed.includes(c)) listed.push(c);
  });
  return listed.length ? { mode: 'listed', taken: listed.map((code) => ({ code, status: 'done', listed: true })), audit: null } : null;
}

export const TOOK = /\b(?:taken|took|passed|completed|finished|done\s+with|already\s+have|i\s+have\s+had)\b/i;

export function codesIn(text) {
  const out = [];
  for (const [, subj, num] of text.matchAll(/\b([A-Za-z]{2,4})\s?-?(\d{4}[A-Za-z]?)\b/g)) {
    const code = `${subj.toUpperCase()} ${num.toUpperCase()}`;
    if (SUBJECTS.has(subj.toUpperCase()) && !out.includes(code)) out.push(code);
  }
  return out;
}

// Older stored audits have no `taken` list: rebuild it from the courses placed in each area.
function takenFromAudit(a) {
  if (Array.isArray(a.taken)) return a.taken.filter((t) => typeof t?.code === 'string');
  const out = new Map();
  for (const ar of a.areas ?? []) {
    for (const it of ar.items ?? []) for (const code of it.courses ?? []) out.set(code, { code, status: it.status === 'done' ? 'done' : 'in_progress' });
    for (const c of ar.electives?.courses ?? []) out.set(c.code, { code: c.code, status: c.status });
  }
  return [...out.values()];
}

// ---------- record ----------

// code -> {status, belowC}; a course also provides its equivalents (K = lecture + lab) and, at 4+ hours,
// its lab (the pre-split CSC 1301/1302/3210). Listed courses are assumed to include their labs.
function record(taken) {
  const has = new Map();
  const put = (code, t) => {
    const cur = has.get(code);
    if (!cur || (cur.status !== 'done' && t.status === 'done')) has.set(code, { status: t.status, belowC: !!t.belowC });
  };
  for (const t of taken) {
    put(t.code, t);
    for (const eq of REQ.equivalents[t.code] ?? []) put(eq, t);
    const hours = t.hours ?? CATALOG[t.code]?.hours;
    if (!/[KL]$/.test(t.code) && (t.listed || hours >= REQ.rules.combined_lab_min_hours)) put(`${t.code}L`, t);
  }
  return has;
}

// ---------- prerequisites ----------

const NEEDS_C = (min) => /^[ABC]\+?$/.test(min ?? 'C'); // C- or D minimums are met by any passing grade
const num = (code) => Number.parseInt(code.split(' ')[1], 10);

// Banner rule tree -> {ok: true | false | null, need: [text], assumes: [codes in progress], together: [codes]}.
function evalRule(node, ctx) {
  if (node.all_of || node.one_of) {
    const parts = (node.all_of ?? node.one_of).map((n) => evalRule(n, ctx));
    if (node.all_of) {
      const ok = parts.some((p) => p.ok === false) ? false : parts.some((p) => p.ok === null) ? null : true;
      return merge(ok, parts.filter((p) => p.ok !== true), parts);
    }
    const yes = parts.filter((p) => p.ok === true).sort((a, b) => a.assumes.length - b.assumes.length)[0];
    if (yes) return yes;
    const ok = parts.some((p) => p.ok === null) ? null : false;
    const need = parts.map((p) => (p.need.length > 1 ? `(${p.need.join(' and ')})` : p.need[0])).filter(Boolean);
    return { ok, need: need.length ? [need.length > 1 ? `(${need.join(' or ')})` : need[0]] : [], assumes: [], together: parts.flatMap((p) => p.together) };
  }
  if (node.course || node.course_range) {
    const [lo, hi] = node.course_range ?? [node.course, node.course];
    const match = [...ctx.has.keys()].find((c) => c === lo || (node.course_range && c.split(' ')[0] === lo.split(' ')[0] && num(c) >= num(lo) && num(c) <= num(hi) && !/L$/.test(c)));
    const label = node.course ?? `${lo}-${hi.split(' ')[1]}`;
    if (match) {
      const t = ctx.has.get(match);
      if (t.belowC && NEEDS_C(node.min_grade)) return leaf(false, `${label} with a ${node.min_grade} or higher`);
      return { ok: true, need: [], assumes: t.status === 'in_progress' ? [match] : [], together: [] };
    }
    if (node.concurrent) return { ok: null, need: [`${label} (can be taken at the same time)`], assumes: [], together: [label] };
    return leaf(false, label);
  }
  if (node.attribute) {
    if (/meets\s+csc\s+area\s+f/i.test(node.attribute)) return ctx.areaF === null ? leaf(null, 'Field of Study (Area F) complete') : leaf(ctx.areaF, 'Field of Study (Area F) complete');
    if (/^exception/i.test(node.attribute)) return leaf(false, 'a department exception');
    return leaf(null, `program condition: ${node.attribute}`);
  }
  if (node.credits) return ctx.hours == null ? leaf(null, `${node.credits} credit hours earned`) : leaf(ctx.hours >= node.credits, `${node.credits} credit hours earned`);
  if (node.test) return leaf(null, `${node.test} placement score`);
  return leaf(null, 'a condition the class search does not spell out');
}

const leaf = (ok, need) => ({ ok, need: ok ? [] : [need], assumes: [], together: [] });
const merge = (ok, failed, all) => ({
  ok,
  need: failed.flatMap((p) => p.need),
  assumes: ok === false ? [] : all.flatMap((p) => p.assumes),
  together: all.flatMap((p) => p.together),
});

// Courses with no Banner rule: only the catalog sentence. All its courses taken -> yes; none -> no;
// some -> yes if it only says "or", otherwise a check (and/or can't be read reliably from prose).
function evalCatalog(entry, ctx) {
  const text = (entry.prereqs_catalog ?? '').split(/(?<=\.)\s+(?=(?:Co|Pre- ?or)\w*)/i)[0];
  const codes = entry.prereqs_catalog_courses ?? [];
  if (!codes.length) {
    return /consent|permission|approval|standing|admission/i.test(text) ? leaf(null, text.replace(/^Prerequisites?:\s*/i, '')) : leaf(true);
  }
  const have = codes.filter((c) => ctx.has.has(c));
  const assumes = have.filter((c) => ctx.has.get(c).status === 'in_progress');
  const sentence = text.replace(/^Prerequisites?:\s*/i, '');
  if (!have.length) return leaf(false, sentence);
  if (have.length === codes.length || (/\bor\b/i.test(sentence) && !/\band\b/i.test(sentence))) return { ok: true, need: [], assumes, together: [] };
  return { ok: null, need: [sentence], assumes, together: [] };
}

export function prereqCheck(code, ctx) {
  const entry = CATALOG[code];
  if (!entry || !('description' in entry || entry.prereqs)) return leaf(null, 'prerequisites not in the class data');
  let r = entry.prereqs ? evalRule(entry.prereqs, ctx) : evalCatalog(entry, ctx);
  // Banner's rule can be looser than the catalog (CSC 4227: rule checks Area F, catalog also names CSC 4220).
  // A yes that the catalog sentence contradicts becomes a check.
  if (entry.prereqs && r.ok !== false && entry.prereqs_catalog) {
    const extra = (entry.prereqs_catalog_courses ?? []).filter((c) => !(entry.prereq_courses ?? []).includes(c));
    if (extra.length && evalCatalog(entry, ctx).ok === false) {
      r = { ...r, ok: null, need: [...r.need, `catalog: ${entry.prereqs_catalog.replace(/^Prerequisites?:\s*/i, '')}`] };
    }
  }
  const coreqs = (entry.coreqs_catalog_courses ?? []).filter((c) => !ctx.has.has(c));
  return { ...r, need: [...new Set(r.need)], assumes: [...new Set(r.assumes)], together: [...new Set([...r.together, ...coreqs])] };
}

// ---------- requirements ----------

function label(item) {
  if (typeof item === 'string') return item;
  if (item.all_of) return item.all_of.map(label).join(' + ');
  return item.one_of.map((x) => (x.all_of ? `(${label(x)})` : label(x))).join(' or ');
}

// -> {status: done | in_progress | missing, options: codes that would complete it}
function reqStatus(item, has) {
  if (typeof item === 'string') {
    const t = has.get(item);
    return t ? { status: t.status === 'done' ? 'done' : 'in_progress', options: [] } : { status: 'missing', options: [item] };
  }
  const parts = (item.all_of ?? item.one_of).map((x) => reqStatus(x, has));
  const rank = { done: 0, in_progress: 1, missing: 2 };
  if (item.all_of) {
    const worst = parts.reduce((w, p) => (rank[p.status] > rank[w] ? p.status : w), 'done');
    return { status: worst, options: parts.flatMap((p) => p.options) };
  }
  const best = parts.reduce((b, p) => (rank[p.status] < rank[b] ? p.status : b), 'missing');
  return { status: best, options: best === 'missing' ? parts.flatMap((p) => p.options) : [] };
}

const flat = (list = []) => list.flatMap((x) => (typeof x === 'string' ? [x] : flat(x.one_of ?? x.all_of)));
const MAJOR_REQUIRED = new Set(flat(AREA.major_area.required));

function majorElective(code) {
  const e = AREA.major_area.electives;
  const [subj, n] = [code.split(' ')[0], num(code)];
  if (e.exclude.includes(code) || MAJOR_REQUIRED.has(code) || /L$/.test(code)) return false;
  return flat(e.courses).includes(code) || e.patterns.some((p) => (!p.subject || p.subject === subj) && n >= p.level_min && n <= p.level_max);
}

// Hours still needed in an area's electives: from the audit when there is one, else counted from the record.
function electiveNeed(areaId, ctx) {
  const e = ctx.audit?.areas?.find((a) => a.id === areaId)?.electives;
  if (e) {
    return {
      hours: Math.max(0, e.needed - e.done - e.inProgress),
      courses: e.minCourses ? Math.max(0, e.minCourses - (e.count ?? 0)) : 0,
    };
  }
  if (areaId !== 'major_area') return null; // not countable from a list of codes
  const used = [...ctx.has.keys()].filter((c) => CATALOG[c] && majorElective(c));
  const hours = used.reduce((n, c) => n + (CATALOG[c].hours ?? 3), 0);
  const spec = AREA.major_area.electives;
  return { hours: Math.max(0, spec.hours - hours), courses: Math.max(0, spec.min_courses - used.length) };
}

function areaHoursLeft(areaId, ctx) {
  const ar = ctx.audit?.areas?.find((a) => a.id === areaId);
  return ar ? Math.max(0, ar.needed - ar.done - ar.inProgress) : null;
}

// ---------- the plan ----------

const offered = (code) => {
  const o = CATALOG[code]?.offered?.[TERM];
  return o?.sections ? o : null;
};

function describeCourse(code, ctx, extra = {}) {
  const entry = CATALOG[code] ?? {};
  const o = offered(code);
  return {
    code,
    title: entry.title ?? null,
    hours: entry.hours ?? null,
    sections: o?.sections ?? 0,
    openSections: o?.open ?? 0,
    online: !!o?.online,
    ...prereqCheck(code, ctx),
    ...extra,
  };
}

const STOP = new Set(('the and for with about into like love enjoy prefer interested interest want some more less class classes course courses ' +
  'elective electives what which that this next semester term hours credits take taking also really very most stuff things topics ' +
  'help pick choose select plan planning recommend suggest schedule please would could should need spring fall summer year martin ' +
  'can you your have been just good best easy hard').split(' '));
const SYNONYMS = { ai: ['ai', 'artificial intelligence', 'machine learning', 'neural'], ml: ['ml', 'machine learning'], security: ['security', 'cyber', 'crypt'], web: ['web', 'internet'], data: ['data', 'database'], games: ['game', 'graphics'], mobile: ['mobile', 'android', 'ios'] };

// Each stated interest is one topic (with synonyms): a title match counts 3, a description match 1.
function interestTerms(text) {
  const words = (text.toLowerCase().match(/[a-z]{2,}/g) ?? []).filter((w) => !STOP.has(w) && (w.length > 3 || SYNONYMS[w]));
  return [...new Set(words)].map((w) => SYNONYMS[w] ?? [w]);
}

function interestScore(code, topics) {
  const entry = CATALOG[code] ?? {};
  const title = (entry.title ?? '').toLowerCase();
  const desc = (entry.description ?? '').toLowerCase();
  const hit = (hay, t) => (t.length <= 3 ? new RegExp(String.raw`\b${t}\b`).test(hay) : hay.includes(t)); // "ai" is not "maintain"
  return topics.reduce((n, syn) => n + (syn.some((t) => hit(title, t)) ? 3 : syn.some((t) => hit(desc, t)) ? 1 : 0), 0);
}

// The last "N credits" wins: "15 credits" then "actually 12 hours" -> 12.
function targetHours(text) {
  const m = [...text.matchAll(/\b(\d{1,2})\s*(?:credits?|credit\s+hours|hours|hrs)\b/gi)].at(-1);
  const n = m && Number(m[1]);
  return n >= 3 && n <= 21 ? n : DEFAULT_HOURS;
}

// What prereqCheck needs: the record, hours earned (audit only) and whether Area F is complete.
export function contextFor(taken, audit = null) {
  const has = record(taken);
  const fos = audit?.areas?.find((a) => a.id === 'field_of_study');
  const fosItems = AREA.field_of_study.required.map((i) => reqStatus(i, has).status);
  return {
    has,
    audit,
    hours: audit ? audit.hours.done + audit.hours.inProgress : null,
    areaF: fos ? fos.status !== 'missing' : fosItems.includes('missing') ? false : null,
  };
}

export function makePlan({ taken, audit = null, request = '' }) {
  const ctx = contextFor(taken, audit);
  const { has } = ctx;

  if (audit && (audit.verdict === 'complete' || audit.verdict === 'on_track')) {
    return { term: TERM_NAME, finished: audit.verdict, mode: 'audit', inProgress: taken.filter((t) => t.status === 'in_progress').map((t) => t.code) };
  }

  // 1. Named requirements still missing -> candidate courses.
  const requirements = [];
  for (const area of REQ.areas) {
    for (const item of area.required ?? []) {
      const s = reqStatus(item, has);
      if (s.status === 'missing') requirements.push({ area: area.name, label: label(item), options: [...new Set(s.options)] });
    }
  }
  const requiredCodes = new Set(requirements.flatMap((r) => r.options));

  // Unlock count: how many other missing required courses list this one as a prerequisite.
  const prereqsOf = (c) => new Set([...(CATALOG[c]?.prereq_courses ?? []), ...(CATALOG[c]?.prereqs_catalog_courses ?? [])]);
  const unlocks = (code) => [...requiredCodes].filter((c) => c !== code && prereqsOf(c).has(code));

  const required = [];
  const notOffered = [];
  for (const r of requirements) {
    const anyOffered = r.options.some(offered); // "4351 + 4352 or 4350": not offered only matters if no way is
    for (const code of r.options) {
      if (!offered(code)) {
        if (!anyOffered) notOffered.push({ code, title: CATALOG[code]?.title ?? null, for: r.label });
        continue;
      }
      required.push(describeCourse(code, ctx, { for: `${r.area}: ${r.label}`, unlocks: unlocks(code) }));
    }
  }
  required.sort((a, b) => b.unlocks.length - a.unlocks.length || num(a.code) - num(b.code));

  // 2. Electives: upper-level CSC the student qualifies for, ranked by stated interests.
  const terms = interestTerms(request);
  const need = electiveNeed('major_area', ctx);
  let electives = [];
  if (need && (need.hours > 0 || need.courses > 0)) {
    electives = Object.keys(CATALOG)
      .filter((c) => c.startsWith('CSC ') && majorElective(c) && !has.has(c) && !requiredCodes.has(c) && offered(c))
      .map((c) => describeCourse(c, ctx, { interest: interestScore(c, terms) }))
      .filter((e) => e.ok !== false)
      .sort((a, b) => b.interest - a.interest || (b.ok === true) - (a.ok === true) || num(a.code) - num(b.code));
  }

  // 3. Suggested load: ready required courses (with their labs/coreqs), most unlocking first, then slots.
  const target = targetHours(request);
  const picked = [];
  const hoursOf = (c) => CATALOG[c]?.hours ?? 3;
  const total = () => picked.reduce((n, c) => n + hoursOf(c), 0);
  const ready = required.filter((r) => r.ok === true);
  for (const r of ready) {
    if (picked.includes(r.code)) continue;
    const group = [r.code, ...r.together.filter((c) => offered(c) && !picked.includes(c))];
    const hours = group.reduce((n, c) => n + hoursOf(c), 0);
    if (total() + hours > target + 1) continue;
    picked.push(...group);
    if (total() >= target - 1) break;
  }
  // Open slots fill the rest of the load. One that would push past target + 1 is still offered as optional
  // (a 13-hour load plus a 4-hour elective) rather than silently dropped.
  const slots = [];
  const planned = () => total() + slots.filter((x) => !x.optional).reduce((n, x) => n + x.hours, 0);
  const addSlot = (kind, hours, choices = []) => {
    if (target - planned() < 2) return;
    slots.push({ kind, hours, choices, optional: planned() + hours > target + 1, totalWith: planned() + hours });
  };
  if (need && need.hours > 0) {
    const choices = electives.filter((e) => e.ok === true).slice(0, 6).map((e) => e.code);
    if (choices.length) addSlot('CSC elective (3000-4999)', Math.min(4, need.hours), choices);
  }
  const coreLeft = areaHoursLeft('core', ctx);
  if (coreLeft) addSlot('core course (any core area still short of hours)', 3);
  const addLeft = areaHoursLeft('additional_courses', ctx);
  if (addLeft) addSlot('Additional Courses Area course (2000-4999 level)', 3);

  // A blocked course that only waits on something not offered this term is noise (CSC 4352 needs 4351).
  const unavailable = new Set(notOffered.map((c) => c.code));
  const blocked = required.filter((r) => r.ok === false && !r.need.every((n) => [...unavailable].some((u) => n.includes(u))));

  const assumes = [...new Set([...required, ...electives].filter((c) => picked.includes(c.code) || c.ok === true).flatMap((c) => c.assumes))];
  return {
    term: TERM_NAME,
    fetchedAt: TERM_INFO.fetched_at.slice(0, 10),
    mode: audit ? 'audit' : 'listed',
    target,
    suggested: picked.map((c) => required.find((r) => r.code === c) ?? describeCourse(c, ctx)),
    slots,
    check: required.filter((r) => r.ok === null),
    blocked,
    notOffered,
    electives: electives.slice(0, 10),
    electiveNeed: need,
    coreHoursLeft: coreLeft,
    additionalHoursLeft: addLeft,
    interests: terms,
    assumes,
  };
}

// ---------- facts for the prompt ----------

const course = (c) => `${c.code} ${c.title ?? ''} (${c.hours ?? '?'} h)`.replace(/\s+\(/, ' (');
const where = (c) => `${c.sections} section${c.sections === 1 ? '' : 's'}${c.openSections < c.sections ? `, ${c.openSections} with open seats` : ''}${c.online ? ', online option' : ''}`;

export function planFacts(p) {
  if (p.finished) {
    return p.finished === 'complete'
      ? 'The transcript check shows every requirement met: no more courses are needed for the degree.'
      : `The transcript check shows every requirement will be met once the current courses (${p.inProgress.join(', ')}) are passed: no further courses are needed. Suggest applying to graduate and confirming with an advisor.`;
  }
  const lines = [
    `Term: ${p.term}. Section counts from the GSU class search as of ${p.fetchedAt}; seats change daily.`,
    p.mode === 'listed'
      ? 'Based only on the courses the student listed (labs assumed taken with their lectures; grades unknown, assumed C or higher).'
      : 'Based on the student\'s transcript check.',
    p.assumes.length ? `Assumes these in-progress courses are passed with a C or higher: ${p.assumes.join(', ')}.` : '',
    `Target load: ${p.target} hours.`,
    '\nSUGGESTED (prerequisites met, offered this term):',
    ...(p.suggested.length ? p.suggested.map((c) => `- ${course(c)}: ${c.for ?? 'corequisite'}${c.unlocks?.length ? `; unlocks ${c.unlocks.join(', ')}` : ''}; ${where(c)}`) : ['- none of the remaining required courses are ready this term']),
    `Suggested total: ${p.suggested.reduce((n, c) => n + (c.hours ?? 0), 0)} hours.`,
    '\nSLOTS:',
    ...(p.slots.length
      ? p.slots.map((s) => `- ${s.optional ? 'OPTIONAL SLOT' : 'OPEN SLOT'}: one ${s.kind}, ~${s.hours} h (total would be ${s.totalWith} h)${s.choices.length ? `. Choices the student qualifies for: ${s.choices.map((c) => `${c} ${CATALOG[c]?.title ?? ''}`.trim()).join('; ')}` : ''}`)
      : ['- none']),
  ];
  const section = (title, items, fmt) => lines.push(`\n${title}:`, ...(items.length ? items.map(fmt) : ['- none']));
  section('MAY BE POSSIBLE (needs a check with an advisor)', p.check, (c) => `- ${course(c)}: ${c.for}; check: ${c.need.join('; ')}`);
  section('NOT YET (prerequisites missing)', p.blocked.slice(0, 8), (c) => `- ${course(c)}: needs ${c.need.join(' and ')}`);
  section(`REQUIRED BUT NOT OFFERED IN ${p.term.toUpperCase()}`, p.notOffered, (c) => `- ${c.code}${c.title ? ` ${c.title}` : ''} (${c.for})`);
  if (p.electiveNeed && (p.electiveNeed.hours || p.electiveNeed.courses)) {
    lines.push(`\nCSC electives still needed: ${p.electiveNeed.hours} hours${p.electiveNeed.courses ? `, at least ${p.electiveNeed.courses} courses` : ''}.`);
    if (p.electives.length) {
      lines.push(
        p.interests.length && p.electives[0].interest ? `Electives matching the student's interests first (${p.interests.map((t) => t[0]).join(', ')}):` : 'Electives offered that the student qualifies for:',
        ...p.electives.slice(0, 8).map((e) => `- ${course(e)}${e.ok === null ? ` (check: ${e.need.join('; ')})` : ''}`),
      );
    }
  }
  if (p.coreHoursLeft) lines.push(`Core: ${p.coreHoursLeft} more hours needed (any approved core courses).`);
  if (p.additionalHoursLeft) lines.push(`Additional Courses Area: ${p.additionalHoursLeft} more hours (any 2000-4999 level courses).`);
  return lines.filter(Boolean).join('\n');
}

// ---------- course facts for ordinary answers ----------

const MAX_COURSES = 3;

function courseText(code, e) {
  const o = e.offered?.[TERM];
  return [
    `${code} ${titleCase(e.title ?? '')} (${e.hours ?? '?'} credit hours).`,
    e.description && `Catalog description: ${e.description.slice(0, 700)}`,
    e.prereqs_text && `Prerequisites enforced at registration: ${e.prereqs_text}.`,
    o?.sections
      ? `${TERM_NAME}: ${o.sections} section${o.sections === 1 ? '' : 's'}, ${o.open} with open seats as of ${TERM_INFO.fetched_at.slice(0, 10)}${o.online ? ', online option' : ''}.`
      : `Not offered in ${TERM_NAME}.`,
  ].filter(Boolean).join('\n');
}

// Courses named in the question -> sources holding the class search's own entry (exact title, hours,
// prerequisites, this term's sections), so answers never invent a title. Codes the data doesn't have come back
// in `unknown`: courses not offered recently, or not real.
export function courseSources(text) {
  const sources = [];
  const unknown = [];
  for (const code of codesIn(text).slice(0, MAX_COURSES)) {
    const e = CATALOG[code];
    if (!e) unknown.push(code);
    else sources.push({ title: `${code} ${titleCase(e.title ?? '')}`.trim(), url: COURSES.source, section: `GSU class search, ${TERM_NAME}`, score: 1, text: courseText(code, e) });
  }
  return { sources, unknown };
}

// The student's courses as codes only (no grades), so answers never suggest one they have passed or are taking.
export function takenFacts(taken) {
  const done = taken.filter((t) => t.status === 'done').map((t) => t.code);
  const current = taken.filter((t) => t.status !== 'done').map((t) => t.code);
  return [
    done.length && `Courses this student has already passed: ${done.join(', ')}.`,
    current.length && `Courses this student is taking now: ${current.join(', ')}.`,
  ].filter(Boolean).join('\n');
}

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const KEEP_WORDS = new Set(['CTW', 'AI', 'US', 'UX', 'GIS', 'HCI', 'IOT', 'API']);
export function titleCase(t) {
  return t
    .split(/(\s+|-|\/|&|:)/)
    .map((w, i) => {
      if (/^(?:I{1,3}|IV|V|VI)$/.test(w) || KEEP_WORDS.has(w)) return w;
      const lower = w.toLowerCase();
      return i > 0 && SMALL.has(lower) ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join('');
}
