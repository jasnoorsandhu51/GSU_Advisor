# Eval results (December 2026)

**Decision:** keep 300-word chunks with 50-word overlap and top-5, and turn reranking on (`bge-reranker-v2-m3`) with a cutoff of 0.08. With those settings, 23 of 25 answers were correct, up from 18 with plain vector search. Faithfulness rose from 4.68 to 4.96, and all 7 out-of-scope questions were declined.

## Setup

- **Questions** ([questions.yaml](questions.yaml)): 25 real student questions on catalog rules, CS major, financial aid, calendar, health, parking, international students and more, plus 7 out-of-scope questions (other schools, sports scores, a cover letter, a recipe, a greeting, the weather). Each in-scope question is labeled with the page(s) that answer it and a reference answer taken from those pages.
- **Retrieval metrics:** hit@k means a chunk from a labeled page appears in the top k. MRR@10 is the mean of 1/rank of the first labeled chunk.
- **Answer metrics:** the production prompt ([api/prompts/system.md](../api/prompts/system.md)) and model (`openai/gpt-oss-120b` on Groq) answer each question. `gemini-3.7-flash` then grades each answer from 1 to 5 on three scores. *Context relevance:* do the sources hold the answer? *Faithfulness:* is every claim supported by the sources? *Correctness:* does the answer match the reference? An answer counts as correct at a correctness score of 4 or higher.

## Retrieval: chunk size, overlap and reranking

Each search fetched the top 15 chunks, and with reranking `bge-reranker-v2-m3` re-sorted those 15. Every k is cut from that one ranked list.

| chunks | rerank | hit@1 | hit@3 | hit@5 | hit@10 | MRR@10 | words in top 5 |
|---|---|---|---|---|---|---|---|
| 150 words, 25 overlap | no | 0.80 | 0.88 | 0.92 | 0.96 | 0.850 | 622 |
| 300 words, no overlap | no | 0.84 | 0.84 | 0.96 | 0.96 | 0.868 | 1121 |
| 300 words, 50 overlap | no | 0.80 | 0.88 | 0.92 | 0.96 | 0.850 | 1108 |
| 500 words, 75 overlap | no | 0.84 | 0.92 | 0.96 | 0.96 | 0.875 | 1727 |
| 150 words, 25 overlap | yes | 0.76 | 0.96 | 0.96 | 0.96 | 0.840 | 634 |
| 300 words, no overlap | yes | 0.84 | 0.96 | **1.00** | 1.00 | **0.910** | 1170 |
| 300 words, 50 overlap | yes | 0.84 | 0.96 | **1.00** | 1.00 | **0.910** | 1182 |
| 500 words, 75 overlap | yes | 0.76 | 0.88 | 1.00 | 1.00 | 0.848 | 1867 |

- **Chunk size barely matters here.** Without reranking, every size lands within one question of the others: 0.04 is one question out of 25.
- **Reranking does matter.** With reranking, every in-scope question has a relevant page in its top 5 for the 300 and 500-word sizes. The two misses it fixes are short catalog sections (1460 GPA, 1440 residence, about 130 to 300 words each) that vector search ranked 6th and 13th, below longer pages that mention GPAs and graduation.
- **Why 300 words and not 500:** 500-word chunks reach the same hit@5 with reranking but have a worse first-place hit (hit@1 0.76) and send 58% more text to the LLM. That matters under Groq's free limit of 8K tokens a minute.
- **Why keep the existing 50-word overlap:** 300 words with and without overlap tie, so there was no reason to rebuild the index.

## Cutoff for "not in my sources"

When the top score is below the cutoff, the API answers "I couldn't find that" without calling the LLM. Vector and rerank scores are on different scales, so each mode has its own cutoff. The numbers below are for 300 words with 50 overlap.

| top-1 score | lowest in-scope | out-of-scope (7) |
|---|---|---|
| vector | 0.436 | 0.099 to 0.398, plus Georgia Tech at 0.583 |
| rerank | 0.109 | 0.002 to 0.047, plus Georgia Tech at 0.947 |

- **Vector scores overlap.** Any cutoff that stops the off-topic questions would also come within 0.04 of blocking a real question. The old cutoff (0.22) stops only the greeting and the recipe.
- **Rerank scores separate cleanly,** so `RERANK_MIN_SCORE=0.08` stops 6 of the 7 out-of-scope questions before the LLM.
- **Caveat:** 0.08 was chosen from these same questions, so its margin is optimistic.
- **Georgia Tech CS admissions** looks like a real CS-admissions question to both scoring modes, so no cutoff can stop it. The prompt has to: the LLM declined it in both runs.

## Answers: before and after reranking

| config | correct (≥4) | correctness | faithfulness | context relevance | out-of-scope declined | Groq calls | tokens/answer |
|---|---|---|---|---|---|---|---|
| vector, cutoff 0.22 (old default) | 18/25 | 4.20 | 4.68 | 4.60 | 6/7 | 30 | 2241 |
| rerank, cutoff 0.08 (new default) | **23/25** | **4.52** | **4.96** | **4.84** | **7/7** | 26 | 2325 |

**What went wrong with vector search alone:**
- *GPA to graduate and residence requirement:* the right catalog sections weren't retrieved, so the answers leaned on financial-aid and graduation pages (correctness 3 and 2).
- *Financial-aid eligibility (SAP):* the scraped table reads "Certificate Programs Bachelor's Degree | 2.0" and then "Non-law graduates | 3.0". The model took the 3.0, meant for graduate students, as the bachelor's requirement.
- *Payment plan:* the answer mixed up the Fall 2026 and Spring 2027 enrollment windows.
- *Cover letter:* the model wrote one, despite the prompt's rule to decline unrelated requests. With reranking, this request is stopped before the LLM (score 0.016).

**What still falls short with reranking:** every remaining miss is a missing detail, not a wrong fact. Examples: the HOPE answer leaves out the checkpoints, and the parking answer leaves out M Deck permit prices.

## Limits and caveats

- **Small sample:** 25 in-scope questions means one question is 4 points on every rate.
- **Single run:** each answer was generated and graded once. The judge graded in batches of 8 at temperature 0.
- **Reference answers** were written from the pages as scraped in December 2026. The date-dependent ones assume today is 2026-12-14, which the eval passes to the prompt.
- **Rerank quota:** Pinecone Starter allows 500 rerank requests a month, and this eval used 128 of them. The API uses one per chat, so in a busy month it will fall back to vector search (cutoff 0.22). That fallback is exactly where the cover-letter failure happens, so the prompt's off-topic rule needs work.
- **Other free-tier limits found:** Groq allows 100 requests a day for `gpt-oss-120b` on this key, a limit shared with the live app. Gemini allows 20 requests a day per model. `gemini-2.5-flash` is retired for new keys.

## Reproduce

```bash
pip install -r evals/requirements.txt
python ingest/build_index.py --words 150 --overlap 25    # and 300/0, 500/75 (300/50 is the live namespace)
python evals/retrieval.py --rerank                       # 32 rerank requests per namespace; cached in evals/.cache/
python evals/answers.py --ns w300-o50 --k 5 --min-score 0.22
python evals/answers.py --ns w300-o50 --k 5 --rerank --min-score 0.08
```

Searches, answers and grades are cached, so a re-run only pays for what changed. Raw results are in [results/](results/).
