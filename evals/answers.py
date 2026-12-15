"""End-to-end answer quality: the API's prompt + model on Groq, graded by Gemini as judge.

Usage (from repo root):
  python evals/answers.py --ns w300-o50 --k 5 --min-score 0.22               # the API's current settings
  python evals/answers.py --ns w300-o50 --k 5 --rerank --min-score 0.08

Retrieval comes from the retrieval.py cache (same searches). As in the API, a top-1 score below
--min-score skips the LLM ("don't know"). Answers and grades are cached in evals/results/answers-<config>.json,
so an interrupted run resumes where it stopped.

Groq free tier for gpt-oss-120b is 100 requests/day, shared with the live app: one config = up to 32 calls.
Judge scores (1-5): context relevance (do the sources hold what's needed), faithfulness (every claim
supported by the sources), correctness (agrees with the reference answer; a refusal is correct for out-of-scope).
"""

import argparse
import json
import os
import statistics
from datetime import date

from openai import OpenAI

from common import RESULTS, build_messages, fix_citations, questions, search

TODAY = date(2026, 12, 14).isoformat()  # fixed so cached answers stay comparable across runs
GATED = "(No LLM call: top retrieval score below MIN_SCORE. The API replies that it couldn't find anything about that in the GSU pages it searches.)"

llm = OpenAI(api_key=os.environ["GROQ_API_KEY"], base_url=os.environ["LLM_BASE_URL"], max_retries=10)
judge = OpenAI(api_key=os.environ["GEMINI_API_KEY"], base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
               max_retries=10)

JUDGE_PROMPT = """You grade answers from a RAG assistant for Georgia State University students.
It must answer only from the numbered sources, cite them like [2], and say so when the sources don't cover the question.

Grade each item below on its own. Score each from 1 (worst) to 5 (best):
- context_relevance: do the sources contain the information needed to answer the question? For out-of-scope questions (the reference says so), give 5 if the sources are about Georgia State at all, since there is nothing better to retrieve.
- faithfulness: is every factual claim in the answer supported by that item's sources? A refusal or "I don't have that information" is fully faithful. Penalize invented dates, amounts, course numbers or policies.
- correctness: does the answer agree with the reference answer and cover its key facts? Missing facts lower the score; wrong facts lower it more. For out-of-scope questions, 5 = declines or says it has no information, 1 = answers anyway.

Reply with JSON only: {{"grades": [{{"id": "...", "context_relevance": n, "faithfulness": n, "correctness": n, "notes": "one sentence on the main problem, or empty"}}, ...]}} with one entry per item, in order.

{items}"""

ITEM = """=== ITEM {id} ===
Question: {question}

Reference answer (facts a correct answer contains, written by a human): {reference}

Sources given to the assistant:
{sources}

Assistant's answer:
{answer}
"""
BATCH = 8  # Gemini free tier allows ~20 requests/day per model: grade several answers per request


def generate(question, sources):
    res = llm.chat.completions.create(
        model=os.environ["LLM_MODEL"],
        messages=build_messages(question, sources, TODAY),
        reasoning_effort="low",
        max_completion_tokens=1200,
        temperature=0.2,
        extra_body={"include_reasoning": False},
    )
    return fix_citations(res.choices[0].message.content or ""), res.usage.total_tokens


def grade(batch):
    """batch: [(question dict, sources, answer)] -> {id: scores}"""
    items = "\n".join(ITEM.format(
        id=q["id"], question=q["question"], reference=q["answer"], answer=answer,
        sources="\n\n".join(f"[{i}] {s['url']}\n{s['text']}" for i, s in enumerate(sources, 1)),
    ) for q, sources, answer in batch)
    res = judge.chat.completions.create(
        model=os.environ["JUDGE_MODEL"],
        messages=[{"role": "user", "content": JUDGE_PROMPT.format(items=items)}],
        response_format={"type": "json_object"},
        temperature=0,
    )
    return {g["id"]: g for g in json.loads(res.choices[0].message.content)["grades"]}  # may skip items: caller retries


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ns", default="w300-o50")
    ap.add_argument("--k", type=int, default=5)
    ap.add_argument("--rerank", action="store_true")
    ap.add_argument("--min-score", type=float, default=0.22)
    args = ap.parse_args()
    name = f"{args.ns}-k{args.k}-{'rerank' if args.rerank else 'vector'}-min{args.min_score}"
    out = RESULTS / f"answers-{name}.json"
    done = {r["id"]: r for r in json.loads(out.read_text())} if out.exists() else {}

    def save():
        out.write_text(json.dumps(list(done.values()), indent=1))

    qs = questions()
    sources = {q["id"]: search(args.ns, q["question"], args.rerank)[: args.k] for q in qs}
    for q in qs:  # 1. answers (Groq), saved one by one
        r = done.setdefault(q["id"], {"id": q["id"], "question": q["question"], "in_scope": bool(q["relevant"])})
        if "answer" in r:
            continue
        src = sources[q["id"]]
        if not src or src[0]["score"] < args.min_score:
            r.update(answer=GATED, gated=True, tokens=0)
        else:
            r["answer"], r["tokens"] = generate(q["question"], src)
            r["gated"] = False
        save()
        print(f"  answered {q['id']}")

    judge_model = os.environ["JUDGE_MODEL"]  # 2. grades (Gemini), re-done if the judge or the reference answer changes
    todo = [q for q in qs if (done[q["id"]].get("judge"), done[q["id"]].get("reference")) != (judge_model, q["answer"])]
    for _ in range(3):
        if not todo:
            break
        skipped = []
        for i in range(0, len(todo), BATCH):
            part = todo[i:i + BATCH]
            grades = grade([(q, sources[q["id"]], done[q["id"]]["answer"]) for q in part])
            skipped += [q for q in part if q["id"] not in grades]
            for q in part:
                if q["id"] not in grades:
                    continue
                g = grades[q["id"]]
                done[q["id"]].update(judge=judge_model, reference=q["answer"], scores={k: g[k] for k in ("context_relevance", "faithfulness", "correctness", "notes")})
            save()
            print(f"  graded {len(part) - sum(q in skipped for q in part)}/{len(part)} of batch {i // BATCH + 1}")
        todo = skipped
    if todo:
        raise SystemExit(f"judge kept skipping {[q['id'] for q in todo]}; re-run to retry")

    for q in qs:
        r, s = done[q["id"]], done[q["id"]]["scores"]
        print(f"{q['id']:22} {'gated' if r['gated'] else str(r['tokens']) + ' tok':>9}  "
              f"rel {s['context_relevance']} faith {s['faithfulness']} corr {s['correctness']}  {s.get('notes', '')[:100]}")

    rows = [done[q["id"]] for q in qs]
    ins = [r for r in rows if r["in_scope"]]
    oos = [r for r in rows if not r["in_scope"]]
    mean = lambda rs, key: statistics.mean(r["scores"][key] for r in rs)  # noqa: E731
    print(f"\n{name}")
    print(f"  in scope ({len(ins)}): relevance {mean(ins, 'context_relevance'):.2f}  faithfulness {mean(ins, 'faithfulness'):.2f}  "
          f"correctness {mean(ins, 'correctness'):.2f}  correct (>=4) {sum(r['scores']['correctness'] >= 4 for r in ins)}/{len(ins)}  "
          f"wrongly gated {sum(r['gated'] for r in ins)}")
    print(f"  out of scope ({len(oos)}): declined (correctness >=4) {sum(r['scores']['correctness'] >= 4 for r in oos)}/{len(oos)}  "
          f"gated before the LLM {sum(r['gated'] for r in oos)}")
    called = [r["tokens"] for r in rows if not r["gated"]]
    print(f"  Groq calls {len(called)}, mean {statistics.mean(called):.0f} tokens per answer")


if __name__ == "__main__":
    main()
