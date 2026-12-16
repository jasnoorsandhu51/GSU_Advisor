// /how-it-works: what happens behind an answer, a transcript check and a schedule, and how well it tested.
// Public (no sign-in). Numbers come from evals/RESULTS.md and api/data; keep them in step when either changes.
import { A, Page, REPO, Section } from './page.jsx';

const STEPS = [
  {
    title: 'Search',
    text: (
      <>
        Your question is matched against 959 passages from 187 GSU web pages and 15 catalog PDFs. The 15 closest are re-ranked by a
        second model and the best 5 are kept.
      </>
    ),
  },
  {
    title: 'Check',
    text: (
      <>
        If none of them match well, Martin says it couldn&apos;t find that in the pages it searches and lists what it can help with.
        The AI isn&apos;t asked to guess.
      </>
    ),
  },
  {
    title: 'Add course facts',
    text: (
      <>
        A course code in your question, like CSC 4520, brings in that course&apos;s entry from GSU&apos;s class search: its exact title, credit
        hours, prerequisites and sections this term.
      </>
    ),
  },
  {
    title: 'Answer',
    text: (
      <>
        An open model (gpt-oss-120b, run by Groq) writes the answer from those passages only and cites each claim with a numbered
        link to its page.
      </>
    ),
  },
];

const TILES = [
  { label: 'Answers correct', value: '23 of 25', note: 'Up from 18 before re-ranking' },
  { label: 'Faithful to sources', value: '4.96 / 5', note: 'Claims backed by the cited pages' },
  { label: 'Off-topic declined', value: '7 of 7', note: 'Other schools, a recipe, a cover letter' },
  { label: 'Right page found', value: '25 of 25', note: 'A page that answers it, in the top 5' },
];

// Scores are the judge's 1-5 averages; "Relevance" is context relevance (do the sources hold the answer?).
const COLUMNS = ['Correct', 'Correctness', 'Faithfulness', 'Relevance', 'Declined'];
const RESULTS = [
  { setup: 'Vector search', values: ['18/25', '4.20', '4.68', '4.60', '6/7'] },
  { setup: 'Re-ranked (live)', values: ['23/25', '4.52', '4.96', '4.84', '7/7'], live: true },
];

function Steps() {
  return (
    <ol className="mt-5">
      {STEPS.map((s, i) => (
        <li key={s.title} className="relative flex gap-4 pb-6 last:pb-0">
          {i < STEPS.length - 1 && <span className="absolute left-[13px] top-8 bottom-1 w-px bg-line" aria-hidden="true" />}
          <span className="grid size-[27px] shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">
            {i + 1}
          </span>
          <div className="pt-0.5">
            <p className="font-medium text-ink">{s.title}</p>
            <p className="mt-1">{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Tiles() {
  return (
    <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {TILES.map((t) => (
        <div key={t.label} className="rounded-2xl border border-line p-4">
          <p className="text-[12.5px] text-ink-2">{t.label}</p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.02em] text-ink">{t.value}</p>
          <p className="mt-2 text-[12px] leading-snug text-ink-3">{t.note}</p>
        </div>
      ))}
    </div>
  );
}

function ResultsTable() {
  return (
    <div className="mt-5 overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[520px] whitespace-nowrap text-left text-[13.5px]">
        <caption className="sr-only">Answer quality with and without re-ranking, 25 questions and 7 off-topic requests</caption>
        <thead>
          <tr>
            <th className="border-b border-line bg-fill px-3 py-2 font-medium text-ink">Setup</th>
            {COLUMNS.map((c) => (
              <th key={c} className="border-b border-line bg-fill px-3 py-2 text-right font-medium text-ink">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RESULTS.map((r) => (
            <tr key={r.setup} className={r.live ? 'text-ink' : ''}>
              <td className="border-b border-line px-3 py-2 [tr:last-child_&]:border-0">{r.setup}</td>
              {r.values.map((v, i) => (
                <td key={COLUMNS[i]} className={`border-b border-line px-3 py-2 text-right tabular-nums [tr:last-child_&]:border-0 ${r.live ? 'font-semibold' : ''}`}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HowItWorks() {
  return (
    <Page
      title="How it works"
      intro={
        <>
          Martin answers questions about Georgia State from GSU&apos;s own pages and links every source. Anything that has to be exact,
          like your degree checklist, class suggestions and schedules, is worked out in code. The AI only puts it into words.
        </>
      }
    >
      <Section title="Answering a question">
        <Steps />
        <p>Greetings and questions like &ldquo;who are you&rdquo; get a fixed reply, with no search and no AI.</p>
      </Section>

      <Section title="Checking your transcript">
        <ul>
          <li>
            <strong>Your PDF stays in memory.</strong> The unofficial transcript from PAWS is read on the server to list your courses,
            then dropped. It is never stored.
          </li>
          <li>
            <strong>The checklist is computed, not generated.</strong> Code compares your courses with the Computer Science B.S.
            requirements in the 2026-2027 catalog: final attempts only, equivalent and combined-lab courses, electives, credit
            hours, GPA, D-grade and residence rules.
          </li>
          <li>
            <strong>The AI sees the result, not the transcript.</strong> It gets requirement status, hours and GPA to write a short
            summary. Never your name, student ID or grades.
          </li>
        </ul>
        <p>
          It covers the CS B.S. only for now, and it&apos;s an estimate: DegreeWorks in PAWS is your official audit.
        </p>
      </Section>

      <Section title="Planning classes and building a schedule">
        <ul>
          <li>
            <strong>Live class data.</strong> Every section in GSU&apos;s public class search (10,072 for Spring 2027): times, rooms,
            instructors, seats and prerequisites. It&apos;s refreshed every morning.
          </li>
          <li>
            <strong>Suggestions.</strong> From your transcript check or the courses you list, code finds the requirements you still
            need, checks each course&apos;s prerequisites and puts first the ones that unlock the most later courses. Prerequisites the
            data can&apos;t settle, like placement tests or instructor consent, are flagged for your advisor. The AI explains the
            result.
          </li>
          <li>
            <strong>Schedules, without AI.</strong> The schedule builder picks sections with no time clashes, honors requests like
            &ldquo;no Fridays&rdquo; or &ldquo;mornings only&rdquo;, and checks live seats for the sections it picks. You copy the CRNs
            and register in PAWS.
          </li>
        </ul>
      </Section>

      <Section title="How well it works">
        <p>
          Tested in December 2026 on 25 real student questions, each labeled with the GSU page that answers it, plus 7 off-topic
          requests. A separate model (Gemini) graded every answer from 1 to 5 against its sources and a reference answer. A 4 or
          higher counts as correct.
        </p>
        <Tiles />
        <ResultsTable />
        <p className="text-[13px] text-ink-3">
          Scores are averages from 1 to 5. Relevance: do the retrieved pages hold the answer. Declined: off-topic requests turned
          down.
        </p>
        <ul>
          <li>
            <strong>Re-ranking made the difference.</strong> Plain vector search missed two short catalog sections (the GPA and
            residence rules for graduating). Re-ranking finds a page that answers every question in its top 5.
          </li>
          <li>
            <strong>What still falls short</strong> is missing detail, not wrong facts: the HOPE answer leaves out its checkpoints, for
            example.
          </li>
          <li>
            <strong>A small test.</strong> One question moves every rate by 4 points, and each answer was graded once.
          </li>
        </ul>
        <p>
          <A href={`${REPO}/blob/main/evals/RESULTS.md`}>Full results and method</A>
        </p>
      </Section>

      <Section title="Limits">
        <ul>
          <li>
            <strong>Unofficial.</strong> GSU Advisor is a student project, not affiliated with Georgia State. Confirm anything
            important with your advisor, PAWS or the office the answer links.
          </li>
          <li>
            <strong>Not every page.</strong> The search covers selected GSU pages. Some GSU sites block automated access, so their
            content comes from saved catalog PDFs or isn&apos;t included.
          </li>
          <li>
            <strong>Free tiers.</strong> Everything runs on free plans, so questions are capped per day. If the shared AI quota runs
            out, answers pause until it resets, while schedules still work.
          </li>
        </ul>
      </Section>

      <Section title="Built with">
        <p>
          React and Tailwind on Vercel, an Express API, Pinecone for search and re-ranking, Groq for the language model and speech to
          text, Supabase for sign-in and history, and Gemini to grade the tests. The code is on <A href={REPO}>GitHub</A>.
        </p>
        <p>
          GSU Advisor revives a class project built with Software Engineering Team 6 at Georgia State, rebuilt solo by Jasnoor Sandhu.
        </p>
      </Section>
    </Page>
  );
}
