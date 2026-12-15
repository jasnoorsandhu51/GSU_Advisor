// Deterministic degree audit: parsed transcript courses vs api/data/cs_requirements.json (CS B.S.).
// An unofficial estimate: courses are placed greedily (required items first, then electives, then core by hours),
// which can differ from how the registrar places them. The output holds requirement status, hours and GPAs,
// never per-course grades.
import REQ from '../data/cs_requirements.json' with { type: 'json' };

const { rules } = REQ;
const EARNS = new Set([...rules.grades_that_earn_hours, 'K', 'T']); // K: credit by exam, T: transfer credit
const letter = (grade) => (grade ?? '').replace(/^T(?=[A-D])/, '').replace(/[+-]$/, '');
const earns = (grade) => EARNS.has(letter(grade));
const belowC = (grade) => /^T?(?:C-|D[+-]?)$/.test(grade ?? '');
const countsToward = (u) =>
  u.number >= rules.hours_excluded.course_number_below && !rules.hours_excluded.courses.includes(u.code);
const sum = (units, status) => units.filter((u) => !status || u.status === status).reduce((n, u) => n + u.hours, 0);
const round = (n) => Math.round(n * 100) / 100;

// Only the final attempt of a course counts (catalog 1460/1480); rows the registrar marked E (excluded) never do.
function finalAttempts(courses) {
  const last = new Map();
  const attempts = {};
  for (const c of courses) {
    attempts[c.code] = (attempts[c.code] ?? 0) + 1;
    if (c.repeat !== 'E') last.set(c.code, c);
  }
  return { finals: [...last.values()], attempts };
}

// A unit is one course that earned (or will earn) hours, with the catalog codes it satisfies.
function toUnit(c) {
  const status = c.kind === 'in_progress' ? 'in_progress' : earns(c.grade) ? 'done' : null;
  if (!status) return null;
  const provides = new Set([c.code, ...(REQ.equivalents[c.code] ?? [])]);
  if (!/[KL]$/.test(c.code) && c.hours >= rules.combined_lab_min_hours) provides.add(`${c.code}L`);
  return { ...c, status, provides, area: null };
}

function label(item) {
  if (typeof item === 'string') return item;
  if (item.all_of) return item.all_of.map(label).join(' + ');
  return item.one_of.map((x) => (x.all_of ? `(${label(x)})` : label(x))).join(' or ');
}

const rank = (u) => (u.status === 'done' ? 0 : 1);

// -> {units, missing}: the free units that satisfy `item` (done ones preferred) and the codes nothing covers.
function evaluate(item, pool, taken) {
  if (typeof item === 'string') {
    const u = pool.filter((x) => x.provides.has(item) && (!x.area || taken.has(x))).sort((a, b) => rank(a) - rank(b))[0];
    if (!u) return { units: [], missing: [item] };
    taken.add(u);
    return { units: [u], missing: [] };
  }
  if (item.all_of) {
    const parts = item.all_of.map((x) => evaluate(x, pool, taken));
    return { units: [...new Set(parts.flatMap((p) => p.units))], missing: parts.flatMap((p) => p.missing) };
  }
  let best;
  for (const alt of item.one_of) {
    const trial = new Set(taken);
    const r = { ...evaluate(alt, pool, trial), trial };
    const score = r.missing.length * 10 + r.units.filter((u) => u.status !== 'done').length;
    if (!best || score < best.score) best = { ...r, score };
  }
  for (const u of best.trial) taken.add(u);
  return { units: best.units, missing: best.missing };
}

function claimRequired(area, pool) {
  return (area.required ?? []).map((item) => {
    const { units, missing } = evaluate(item, pool, new Set());
    for (const u of units) u.area ??= area.id; // partial progress still belongs to this item
    const status = missing.length ? 'missing' : units.every((u) => u.status === 'done') ? 'done' : 'in_progress';
    return { label: label(item), status, courses: units.map((u) => u.code), missing };
  });
}

const flatCodes = (list = []) => list.flatMap((x) => (typeof x === 'string' ? [x] : flatCodes(x.one_of)));

function matches(u, spec) {
  if (spec.exclude?.includes(u.code)) return false;
  if (flatCodes(spec.courses).includes(u.code)) return true;
  return (spec.patterns ?? []).some(
    (p) =>
      (!p.subject || p.subject === u.subject) &&
      (p.level_min == null || u.number >= p.level_min) &&
      (p.level_max == null || u.number <= p.level_max) &&
      (!p.number_in || p.number_in.includes(u.number)),
  );
}

const free = (pool, accept) => pool.filter((u) => !u.area && countsToward(u) && accept(u));
const ipHours = (u) => (u.status === 'done' ? 0 : u.hours);

// Takes free matching units (done first, then in transcript order) until `hours` and `minCourses` are reached.
function fill(areaId, pool, accept, { hours, minCourses = 0 }) {
  const taken = [];
  const candidates = free(pool, accept).sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  for (const u of candidates) {
    if (sum(taken) >= hours && taken.length >= minCourses) break;
    u.area = areaId;
    taken.push(u);
  }
  return taken;
}

// Hours-only areas: the set of free matching units that reaches `need` at the lowest cost, compared as
// (sum of first(u), hours over `need`, sum of then(u)). A small subset-sum over hour totals: a transcript has
// a few dozen courses and areas need at most ~40 hours. If everything together falls short, takes everything.
function bestFit(areaId, pool, accept, need, { first, then }) {
  const units = free(pool, accept);
  if (need <= 0) return [];
  if (sum(units) <= need) {
    for (const u of units) u.area = areaId;
    return units;
  }
  const key = (n) => Math.round(n * 1000) / 1000;
  let states = new Map([[0, { a: 0, b: 0, pick: [] }]]);
  for (const u of units) {
    const next = new Map(states);
    for (const [hours, s] of states) {
      if (hours >= need) continue;
      const h = key(hours + u.hours);
      const cand = { a: s.a + first(u), b: s.b + then(u), pick: [...s.pick, u] };
      const cur = next.get(h);
      if (!cur || cand.a < cur.a || (cand.a === cur.a && cand.b < cur.b)) next.set(h, cand);
    }
    states = next;
  }
  const [, best] = [...states]
    .filter(([h]) => h >= need)
    .sort(([h1, x], [h2, y]) => x.a - y.a || h1 - h2 || x.b - y.b)[0];
  for (const u of best.pick) u.area = areaId;
  return best.pick;
}

function electiveSummary(units, needed, extra = {}) {
  const e = { needed, done: sum(units, 'done'), inProgress: sum(units, 'in_progress'), courses: units.map((u) => ({ code: u.code, status: u.status })), ...extra };
  const enough = !e.minCourses || e.count >= e.minCourses;
  e.status = e.done >= needed && enough && units.every((u) => u.status === 'done') ? 'done' : e.done + e.inProgress >= needed && enough ? 'in_progress' : 'missing';
  return e;
}

// done: complete; in_progress: complete once current courses pass; missing: still needs something.
function areaStatus(a) {
  const parts = [...a.items.map((i) => i.status), ...(a.electives ? [a.electives.status] : [])];
  if (parts.includes('missing') || a.done + a.inProgress < a.needed) return 'missing';
  return parts.includes('in_progress') || a.done < a.needed ? 'in_progress' : 'done';
}

export function audit({ courses, gpa = {}, unparsed = 0 }) {
  const { finals, attempts } = finalAttempts(courses);
  const pool = finals.map(toUnit).filter(Boolean);
  const area = Object.fromEntries(REQ.areas.map((a) => [a.id, a]));
  const out = {};

  // 1. Named requirements, most specific first.
  for (const id of ['core', 'field_of_study', 'major_area']) out[id] = { items: claimRequired(area[id], pool) };

  // 2. Major electives: upper-level CSC (16 hours, at least 4 courses).
  const me = area.major_area.electives;
  const majorElectives = fill('major_area', pool, (u) => matches(u, me), { hours: me.hours, minCourses: me.min_courses });
  out.major_area.electives = electiveSummary(majorElectives, me.hours, { label: 'CSC electives (3000-4999)', minCourses: me.min_courses, count: majorElectives.length });

  // 3. Field of Study electives up to its 18 hours.
  const fos = area.field_of_study;
  const fosRequired = pool.filter((u) => u.area === 'field_of_study');
  const fosNeed = Math.max(0, fos.hours - sum(fosRequired));
  const fosElectives = bestFit('field_of_study', pool, (u) => matches(u, fos.electives), fosNeed, { first: ipHours, then: (u) => u.number });
  out.field_of_study.electives = electiveSummary(fosElectives, fosNeed, { label: 'Field of Study electives' });

  // 4. Additional Courses Area (2000-4999, 12 hours): upper-level courses first, since only this area can use
  //    them; 2000-level ones are also core material. 5. Core by hours: lower-level courses, completed first.
  //    6. Whatever is left is a free elective.
  const add = area.additional_courses;
  const lower = (u) => (u.number < 3000 ? u.hours : 0);
  const addFill = bestFit('additional_courses', pool, (u) => matches(u, add.electives), add.hours, { first: lower, then: ipHours });
  out.additional_courses = { items: [], electives: electiveSummary(addFill, add.hours, { label: '2000-4999 level courses' }) };
  const coreNeed = Math.max(0, area.core.hours - sum(pool.filter((u) => u.area === 'core')));
  const coreFill = bestFit('core', pool, (u) => u.number < 3000, coreNeed, { first: ipHours, then: (u) => u.number });
  out.core.electives = electiveSummary(coreFill, coreNeed, { label: 'Other core courses (hours only)' });
  const free = pool.filter((u) => !u.area && countsToward(u));

  const areas = REQ.areas.map((a) => {
    const units = pool.filter((u) => u.area === a.id && countsToward(u));
    const area = { id: a.id, name: a.name, needed: a.hours, done: sum(units, 'done'), inProgress: sum(units, 'in_progress'), ...out[a.id] };
    return { ...area, status: areaStatus(area) };
  });

  // Degree-wide rules.
  const counted = pool.filter(countsToward);
  const done = sum(counted, 'done');
  const inProgress = sum(counted, 'in_progress');
  const need = rules.total_hours_min;
  const checks = [];
  const check = (id, title, status, detail) => checks.push({ id, label: title, status, detail });

  check('hours', `${need} hours`, done >= need ? 'ok' : done + inProgress >= need ? 'pending' : 'warn',
    `${done} earned${inProgress ? `, ${inProgress} in progress` : ''}` + (done + inProgress < need ? `: ${need - done - inProgress} more needed` : ''));

  const graded = (units) => units.filter((u) => u.status === 'done' && u.qp != null && /^[A-F]$/.test(letter(u.grade)) && u.kind === 'gsu');
  const gpaOf = (units) => {
    const g = graded(units);
    const hrs = sum(g);
    return hrs ? round(g.reduce((n, u) => n + u.qp, 0) / hrs) : null;
  };
  const instGpa = gpa.institutional ?? gpaOf(pool);
  if (instGpa != null) {
    check('gpa', `Institutional GPA ${rules.institutional_gpa_min.toFixed(2)}+`, instGpa >= rules.institutional_gpa_min ? 'ok' : 'warn', instGpa.toFixed(2));
  }
  const majorGpa = gpaOf(pool.filter((u) => rules.major_gpa_areas.includes(u.area)));
  if (majorGpa != null) {
    check('major_gpa', `Major GPA ${rules.major_gpa_min.toFixed(2)}+`, majorGpa >= rules.major_gpa_min ? 'ok' : 'warn', `${majorGpa.toFixed(2)} (estimate: Major Area and Additional Courses)`);
  }

  const dHours = sum(finals.filter((c) => c.kind !== 'in_progress' && letter(c.grade) === 'D'));
  check('d_grades', `At most ${rules.d_grade_hours_max} hours of D`, dHours <= rules.d_grade_hours_max ? 'ok' : 'warn', `${dHours} hours of D`);

  const incompletes = finals.filter((c) => c.grade === 'I').map((c) => c.code);
  check('incompletes', 'No Incomplete (I) grades', incompletes.length ? 'warn' : 'ok', incompletes.length ? incompletes.join(', ') : 'none');

  const res = rules.residence;
  const gsu = counted.filter((u) => u.kind !== 'transfer');
  const gsuDone = sum(gsu, 'done');
  const gsuNeed = Math.ceil(need * res.gsu_hours_min_fraction);
  check('residence', `${gsuNeed}+ hours at GSU`, gsuDone >= gsuNeed ? 'ok' : gsuDone + sum(gsu, 'in_progress') >= gsuNeed ? 'pending' : 'warn', `${gsuDone} at GSU`);
  const upper = pool.filter((u) => u.area === 'major_area' && u.number >= 3000);
  if (upper.length) {
    const share = sum(upper.filter((u) => u.kind !== 'transfer')) / sum(upper);
    check('major_residence', 'Half of upper-level major hours at GSU', share >= res.major_upper_level_gsu_fraction ? 'ok' : 'warn', `${Math.round(share * 100)}%`);
  }

  const over = rules.max_attempts.courses.filter((code) => (attempts[code] ?? 0) > rules.max_attempts.limit);
  if (over.length) check('attempts', `At most ${rules.max_attempts.limit} attempts`, 'warn', over.join(', '));
  if (unparsed) check('unparsed', 'Transcript read fully', 'warn', `${unparsed} course row${unparsed === 1 ? '' : 's'} could not be read`);

  const states = [...areas.map((a) => a.status), ...checks.map((c) => c.status)];
  const verdict = states.some((x) => x === 'missing' || x === 'warn') ? 'remaining' : states.some((x) => x === 'in_progress' || x === 'pending') ? 'on_track' : 'complete';

  return {
    program: REQ.program,
    verdict,
    catalog: REQ.catalog,
    source: REQ.source,
    hours: { done, inProgress, needed: need, free: sum(free) },
    gpa: { institutional: instGpa, major: majorGpa },
    // For course planning (prerequisites, "already taken"): codes only. belowC marks a passing grade under C
    // (C-, D), since most prerequisites need a C; letter grades themselves are never stored.
    taken: pool.map((u) => ({ code: u.code, status: u.status, hours: u.hours, ...(belowC(u.grade) && { belowC: true }) })),
    areas,
    checks,
    notes: [
      `Checked against the ${REQ.catalog}. If you started under an earlier catalog, your requirements may differ.`,
      'Unofficial estimate. Your official audit is DegreeWorks in PAWS; confirm with your advisor.',
      ...area.major_area.notes.filter((n) => /manual check/i.test(n)),
    ],
  };
}

// The audit as plain facts for the summary prompt: no grades, no names.
const VERDICT = {
  complete: 'All requirements are met. No more courses are needed for this degree.',
  on_track: 'Every requirement will be met once the current (in-progress) courses are passed. No further courses are needed beyond them.',
  remaining: 'Some requirements are still missing (listed below as STILL NEEDS).',
};
const STATE = { done: 'COMPLETE', in_progress: 'COMPLETE ONCE CURRENT COURSES PASS', missing: 'STILL NEEDS' };

function needs(e) {
  const hours = Math.max(0, e.needed - e.done - e.inProgress);
  const courses = e.minCourses ? Math.max(0, e.minCourses - e.count) : 0;
  return [hours && `${hours} more hours`, courses && `${courses} more courses`].filter(Boolean).join(' and ');
}

export function auditFacts(a) {
  const lines = [
    `Program: ${a.program} (${a.catalog})`,
    `Overall: ${VERDICT[a.verdict]}`,
    `Hours: ${a.hours.done} earned + ${a.hours.inProgress} in progress = ${a.hours.done + a.hours.inProgress} of ${a.hours.needed} needed`,
  ];
  for (const ar of a.areas) {
    lines.push(`\n${ar.name}: ${STATE[ar.status]} (${ar.done} done + ${ar.inProgress} in progress, ${ar.needed} needed)`);
    for (const it of ar.items) {
      lines.push(`- ${it.label}: ${STATE[it.status]}${it.missing.length ? ` ${it.missing.join(', ')}` : ''}`);
    }
    const e = ar.electives;
    if (e) lines.push(`- ${e.label}: ${STATE[e.status]}${e.status === 'missing' ? ` ${needs(e)}` : ''}`);
  }
  lines.push('\nDegree rules:');
  for (const c of a.checks) lines.push(`- ${c.label}: ${c.status === 'ok' ? 'met' : c.status === 'pending' ? 'met once current courses pass' : 'NOT met'} (${c.detail})`);
  lines.push('\nNotes:', ...a.notes.map((n) => `- ${n}`));
  return lines.join('\n');
}
