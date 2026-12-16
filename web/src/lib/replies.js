// Martin's built-in replies, recognized from what they contain (so history works the same): the schedule
// builder's table (api/_lib/schedule.js scheduleText) and the class plan (its two sources, PLAN_SOURCES).

// CRNs from the schedule table's CRN column, for PAWS > Enter CRNs.
export function scheduleCrns(text) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => /^\|.*\|\s*CRN\s*\|/.test(l));
  if (head < 0) return [];
  const col = lines[head].split('|').map((c) => c.trim()).indexOf('CRN');
  const crns = [];
  for (const line of lines.slice(head + 2)) {
    if (!line.startsWith('|')) break;
    const crn = line.split('|')[col]?.trim();
    if (/^\d{5}$/.test(crn) && !crns.includes(crn)) crns.push(crn);
  }
  return crns;
}

const isPlan = (m) => m.sources?.length === 2 && m.sources[0].title?.startsWith('GSU class search') && / requirements$/.test(m.sources[1].title ?? '');

// Next steps offered as chips under the latest answer. Each one is phrased so the API routes it without
// guessing: planning (api/_lib/plan.js) or the schedule builder (api/_lib/schedule.js).
export function followUps(m) {
  if (m.role !== 'assistant' || m.status !== 'done' || !m.content || m.stopped) return [];
  if (m.audit) {
    return m.audit.verdict === 'remaining'
      ? ['What should I take next semester?', 'Suggest CSC electives for me', 'Build my schedule']
      : ['How do I apply to graduate?'];
  }
  if (scheduleCrns(m.content).length) return ['No Fridays', 'Mornings only', 'Show me another option'];
  if (isPlan(m)) return ['Build my schedule', 'Make it 12 credits'];
  return [];
}
