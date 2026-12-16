# GSU Advisor

Ask Martin about Georgia State: courses, degree requirements, deadlines, financial aid and campus services. Every answer
comes from GSU's own pages and links its sources. Martin can also check your transcript against the Computer Science
B.S., suggest next semester's classes and build a schedule with no time clashes, with CRNs ready for PAWS.

**[Try it](https://gsu-advisor.vercel.app)** · [How it works](https://gsu-advisor.vercel.app/how-it-works) ·
[Privacy](https://gsu-advisor.vercel.app/privacy)

> Unofficial student project. Not affiliated with or endorsed by Georgia State University.

<!-- Demo GIF goes here: docs/demo.gif (ask a question, check a transcript, build a schedule). -->

I revived this from a class project I once worked on with a team (see [Credits](#credits)) and rebuilt it on my own,
on free tiers only.

## What it does

- **Cited answers.** Questions are answered from GSU web pages and catalog sections, with a numbered link for each
  claim. When nothing relevant turns up, Martin says so instead of guessing.
- **Exact course facts.** Naming a course (CSC 4520) pulls its title, hours, prerequisites and this term's sections
  from GSU's public class search, so titles are never made up.
- **Transcript check.** Drop in the unofficial transcript PDF from PAWS and get a CS B.S. checklist: requirements,
  electives, hours, GPA and degree rules. The PDF is read in memory and never stored, and the AI never sees it.
- **Class suggestions.** From the transcript check or a list of courses, it works out what you still need, which
  prerequisites you meet and which courses unlock the most, then fills a semester.
- **Schedule builder.** Picks sections with no time clashes for those courses, honors "no Fridays" or "mornings
  only", checks live seats, and gives you CRN chips to copy into PAWS. No AI involved.
- **The rest:** guest mode or Google sign-in, chat history, voice input, dark mode, per-user daily limits, and
  "delete all my data".

## How it works

Anything that has to be exact is computed in code. The language model only puts results into words.

```mermaid
flowchart LR
  Q([Question]) --> R{What kind?}
  R -->|schedule| S[Schedule builder<br/>sections + live seats]
  R -->|class plan| P[Planner<br/>requirements + prerequisites]
  R -->|question| V[Pinecone search<br/>top 15, re-ranked to 5]
  V --> G{Good match?}
  G -->|no| N(["Couldn't find that"])
  G -->|yes| L[gpt-oss-120b on Groq]
  P --> L
  L --> A([Answer with citations])
  S --> T([Table with CRNs])
```

- **Corpus:** 187 GSU web pages and 15 catalog PDFs, split into 959 passages of about 300 words (Pinecone, integrated
  `llama-text-embed-v2`, `bge-reranker-v2-m3`). Sites that block bots (registrar, catalog) are not scraped; their
  catalog pages were saved by hand.
- **Class data:** every section of the term from GSU's public class search (10,072 for Spring 2027) plus course
  prerequisites, refreshed daily by a GitHub Action.
- **Transcript:** parsed and audited in code against `api/data/cs_requirements.json`. The model gets requirement
  status, hours and GPA only.
- **Rate limits:** Groq's free tier allows 100 requests a day per model. When the main model runs out, a smaller one
  (`gpt-oss-20b`) takes over, and schedules keep working without either.

More detail on the [How it works](https://gsu-advisor.vercel.app/how-it-works) page.

## Evals

25 real student questions, each labeled with the page that answers it, plus 7 off-topic requests. Gemini grades every
answer from 1 to 5; 4 or higher counts as correct.

| Setup | Correct | Faithfulness | Right page in top 5 | Off-topic declined |
|---|---|---|---|---|
| Vector search | 18/25 | 4.68 | 23/25 | 6/7 |
| **Re-ranked (live)** | **23/25** | **4.96** | **25/25** | **7/7** |

Method, caveats and the chunk-size grid: [evals/RESULTS.md](evals/RESULTS.md).

## Stack

| Part | Tools |
|---|---|
| Web | React, Vite, Tailwind CSS |
| API | Express 5 on Node 24, one Vercel function; `unpdf` for PDFs, Multer for uploads |
| Models | `gpt-oss-120b` / `gpt-oss-20b` and Whisper on Groq; Gemini as the eval judge |
| Search | Pinecone (integrated embeddings + reranking) |
| Accounts | Supabase Auth (guest + Google), Postgres with row-level security, Cloudflare Turnstile |
| Data | Python: trafilatura and pypdf for pages, Banner class search for sections |

```
api/          Express API: index.js (routes), _lib/ (RAG, audit, planner, schedule), prompts/, data/
web/          React app
ingest/       scraping, chunking, Pinecone index, class search fetch (sources.yaml lists every page)
evals/        retrieval and answer evals, RESULTS.md
supabase/     SQL migrations, run in order in the Supabase SQL editor
.github/      daily class data refresh, twice-weekly Supabase keep-alive
```

## Running it locally

You need Node 24 (`.nvmrc`), Python 3 (tested on 3.13) and free accounts on Groq, Pinecone and Supabase. Gemini (Google AI Studio)
is only needed for evals, and Turnstile is optional locally.

1. **Keys.** `cp .env.example .env` and fill it in. The comments say where each value comes from.
2. **Database.** In Supabase, run `supabase/migrations/0001` to `0008` in order in the SQL editor. Under
   Authentication, enable anonymous sign-ins, the Google provider and manual identity linking (guests keeping their
   chats when they sign in with Google).
3. **Search index.**
   ```bash
   python3 -m venv .venv && source .venv/bin/activate
   pip install -r ingest/requirements.txt
   python ingest/check_env.py       # checks every key
   python ingest/create_index.py    # creates the Pinecone index
   python ingest/scrape.py          # pages -> ingest/data/pages/ (local only, gitignored)
   python ingest/build_index.py     # chunks + uploads to namespace w300-o50
   ```
   The catalog PDFs listed under `manual:` in `ingest/sources.yaml` have to be saved by hand into
   `ingest/data/manual/` first (the catalog site blocks bots).
4. **Class data** is already in `api/data/`. To refresh it: `python ingest/fetch_classes.py`.
5. **Run.**
   ```bash
   nvm use && npm install
   npm run api        # http://localhost:3001
   npm run web        # http://localhost:5173
   npm test -w api    # unit tests
   ```

Evals: `pip install -r evals/requirements.txt`, then see the commands at the end of
[evals/RESULTS.md](evals/RESULTS.md). Searches and grades are cached, so re-runs only pay for what changed.

### Deploying

Vercel deploys `main` (`vercel.json` builds `web/` and serves `api/index.js` as one function). Set the `.env` values
in the Vercel dashboard, leaving `VITE_API_URL` empty. For the GitHub Actions, add `SUPABASE_URL` and
`SUPABASE_ANON_KEY` as repository secrets for the keep-alive; the class data refresh needs none.

## Credits

This is a revival of a class project I worked on with a team: Software Engineering Team 6 at Georgia State
([original repo](https://github.com/Juiccef/Software-Engineering-Team-6)). I picked it back up on my own and
rebuilt it: new retrieval pipeline, evals, transcript check, course planning and schedule builder.

Thanks to the original team:

- Ehikioya (EJ) Binitie
- Eden McKenzie
- Youssef Garas
- [Juiccef](https://github.com/Juiccef)
