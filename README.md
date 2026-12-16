# GSU Advisor

A retrieval-augmented assistant that answers Georgia State University questions with cited sources from official GSU pages.

> Work in progress. Unofficial student project, not affiliated with Georgia State University.

## Stack
React (Vite) · Express · Pinecone · Supabase (Auth + Postgres + Storage) · gpt-oss-120b via Groq · Gemini (eval judge) · Python (ingestion + evals) · Vercel

## Local setup
```bash
cp .env.example .env          # fill in keys
python3 -m venv .venv && source .venv/bin/activate
pip install -r ingest/requirements.txt
python ingest/check_env.py    # verifies every key
python ingest/create_index.py # creates the Pinecone index
python ingest/check_sources.py  # every source reachable + allowed by robots.txt
python ingest/scrape.py         # pages -> ingest/data/pages/ (local only)
python ingest/build_index.py    # chunk + load Pinecone namespace w300-o50
```
Then run `supabase/migrations/0001_chat_history.sql` and `0002_grants.sql` in the Supabase SQL editor.

API (Node 24, see `.nvmrc`):
```bash
nvm use && npm install
npm run api                   # http://localhost:3001
npm test -w api
```
`POST /api/chat` takes `{messages: [{role, content}]}` with a Supabase access token (`Authorization: Bearer ...`, guests included) and streams server-sent events: `sources`, `delta` (answer text, citations as `[n]`), then `done` or `error`.

## Credits
This is a revival of a class project I worked on with a team: Software Engineering Team 6 at Georgia State
([original repo](https://github.com/Juiccef/Software-Engineering-Team-6)). I picked it back up on my own and
rebuilt it: new retrieval pipeline, evals, transcript check, course planning and schedule builder.

Thanks to the original team:

- Ehikioya (EJ) Binitie
- Eden McKenzie
- Youssef Garas
- [Juiccef](https://github.com/Juiccef)
