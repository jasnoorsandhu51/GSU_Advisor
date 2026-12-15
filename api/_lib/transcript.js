// GSU unofficial transcript (PAWS, Banner layout) -> course list, parsed in code.
// Only course rows and GPA totals are read; the student information block (name, ID, birth date) is skipped,
// and nothing from the PDF is stored or sent to an LLM.
import { extractText, getDocumentProxy } from 'unpdf';

export async function pdfText(buffer) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  try {
    return (await extractText(pdf, { mergePages: true })).text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

const ROW = /^([A-Z]{2,4}) (\d{4})([A-Z]?)\b\s*(.*)$/;
// Lines that are never part of a course row: headers, totals, page markers.
const STOP = /^(Term|Subject|Attempt|Current Term|Cumulative|Total|Overall|TRANSCRIPT|INSTITUTION|TRANSFER|COURSE|College|Student|Academic|Additional|Hours|Quality|Points|Start|Dates|R$|\(|--|\*|Uno|This is not)/;
// Completed row: ... GRADE CREDIT QUALITY_POINTS [R]. The grade may be glued to the title ("ANALYSISA-").
const DONE_END = /\s?(\d+\.\d{3})\s+(\d+\.\d{2,3})(?:\s+([EIA]))?(?:\s+\d{2}\/\d{2}\/\d{4}.*)?$/;
const GRADE_END = /(WF|WU|IP|NR|AU|T[A-D][+-]?|[A-D][+-]|[A-DFIKSUPWT])$/;
// In-progress row: ... CREDIT [dates]
const IP_END = /\s(\d+\.\d{3})(?:\s+\d{2}\/\d{2}\/\d{4}.*)?$/;

function section(line, current) {
  if (/^INSTITUTION CREDIT/.test(line)) return 'gsu';
  if (/^TRANSFER CREDIT/.test(line)) return 'transfer';
  if (/^COURSES? ?\(?S?\)? IN PROGRESS/.test(line)) return 'in_progress';
  if (/^TRANSCRIPT TOTALS/.test(line)) return null;
  return current;
}

// Closes a row once its joined text ends like a completed / in-progress row; null while it is still open.
function finish(row, kind) {
  const text = row.text.replace(/\s+/g, ' ').trim();
  if (kind === 'in_progress') {
    const m = text.match(IP_END);
    if (!m) return null;
    return { ...row.base, title: text.slice(0, m.index).trim(), grade: null, hours: Number(m[1]), qp: null, repeat: null };
  }
  const m = text.match(DONE_END);
  if (!m) return null;
  const before = text.slice(0, m.index).trimEnd();
  const g = before.match(GRADE_END);
  if (!g) return null;
  return {
    ...row.base,
    title: before.slice(0, g.index).trim(),
    grade: g[1],
    hours: Number(m[1]),
    qp: Number(m[2]),
    repeat: m[3] ?? null,
  };
}

// -> {courses: [{code, subject, number, title, grade, hours, qp, repeat, kind, term, order}], gpa: {institutional, overall}, unparsed}
export function parseTranscript(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const courses = [];
  let kind = null;
  let term = null;
  let row = null;
  let unparsed = 0;
  const gpa = {};

  const close = () => {
    if (!row) return;
    const course = finish(row, row.kind);
    if (course) courses.push({ ...course, order: courses.length });
    else unparsed += 1;
    row = null;
  };

  for (const line of lines) {
    const totals = line.match(/^(Total Institution|Overall)\s+(?:[\d.]+\s+){5}([\d.]+)$/);
    if (totals) gpa[totals[1] === 'Overall' ? 'overall' : 'institutional'] = Number(totals[2]);

    const next = section(line, kind);
    if (next !== kind) {
      close();
      kind = next;
      continue;
    }
    if (!kind) continue;
    const t = line.match(/^Term: (.+)$/);
    if (t) {
      close();
      term = t[1].trim();
      continue;
    }

    const start = line.match(ROW);
    if (start) {
      close();
      const [, subject, num, suffix, rest] = start;
      // Institution and in-progress rows carry a level ("US") before the title; transfer rows may not.
      const body = kind === 'transfer' ? rest : rest.replace(/^[A-Z]{2}\s/, '');
      row = {
        kind,
        text: body,
        base: { code: `${subject} ${num}${suffix}`, subject, number: Number(num), kind, term },
      };
    } else if (row && !STOP.test(line)) {
      row.text += ` ${line}`; // wrapped title or the grade columns on the next line
    } else {
      close();
      continue;
    }
    const course = finish(row, row.kind);
    if (course) {
      courses.push({ ...course, order: courses.length });
      row = null;
    }
  }
  close();
  return { courses, gpa, unparsed };
}

export const looksLikeTranscript = (text) => /Academic Transcript/i.test(text) && /Term:/.test(text);
export const isComputerScience = (text) => /BS COMPUTER SCIENCE|Computer Science, B\.?S/i.test(text);
