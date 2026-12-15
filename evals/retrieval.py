"""Retrieval grid: hit@k and MRR per chunking namespace, with and without reranking.

Usage (from repo root):
  python evals/retrieval.py                          # all namespaces below, vector only
  python evals/retrieval.py --rerank                 # also bge-reranker-v2-m3 (25 rerank requests per namespace)
  python evals/retrieval.py --ns w300-o50 w500-o75

Labels are page URLs (questions.yaml), so a hit = any chunk from a relevant page.
One search per question per config; top-k values are cut from the same ranked list.
Also prints top-1 scores of in-scope vs out-of-scope questions, to calibrate MIN_SCORE.
Writes evals/results/retrieval.json.
"""

import argparse
import json
import statistics

from common import RESULTS, is_relevant, questions, search

NAMESPACES = ["w150-o25", "w300-o0", "w300-o50", "w500-o75"]
KS = (1, 3, 5, 10)


def first_rank(hits, q):
    """1-based rank of the first chunk from a relevant page, or None."""
    return next((i for i, h in enumerate(hits, 1) if is_relevant(h["url"], q)), None)


def evaluate(ns, rerank):
    qs = questions()
    rows = []
    for q in qs:
        hits = search(ns, q["question"], rerank)
        rows.append({
            "id": q["id"],
            "in_scope": bool(q["relevant"]),
            "rank": first_rank(hits, q) if q["relevant"] else None,
            "top_score": hits[0]["score"] if hits else 0.0,
            "top5_words": sum(len(h["text"].split()) for h in hits[:5]),
            "top3_pages": [h["url"] for h in hits[:3]],
        })
    scored = [r for r in rows if r["in_scope"]]
    oos = [r for r in rows if not r["in_scope"]]
    summary = {f"hit@{k}": sum(1 for r in scored if r["rank"] and r["rank"] <= k) / len(scored) for k in KS}
    summary["mrr@10"] = sum(1 / r["rank"] for r in scored if r["rank"] and r["rank"] <= 10) / len(scored)
    summary["ctx_words@5"] = statistics.mean(r["top5_words"] for r in scored)
    summary["min_top_in_scope"] = min(r["top_score"] for r in scored)
    summary["max_top_out_of_scope"] = max((r["top_score"] for r in oos), default=None)
    return {"namespace": ns, "rerank": rerank, "summary": summary, "questions": rows}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ns", nargs="+", default=NAMESPACES)
    ap.add_argument("--rerank", action="store_true")
    args = ap.parse_args()

    runs = [evaluate(ns, False) for ns in args.ns]
    if args.rerank:
        runs += [evaluate(ns, True) for ns in args.ns]

    print("| namespace | rerank | hit@1 | hit@3 | hit@5 | hit@10 | MRR@10 | words in top 5 | min top-1 (in scope) | max top-1 (out of scope) |")
    print("|---|---|---|---|---|---|---|---|---|---|")
    for r in runs:
        s = r["summary"]
        print(f"| {r['namespace']} | {'yes' if r['rerank'] else 'no'} | "
              + " | ".join(f"{s[f'hit@{k}']:.2f}" for k in KS)
              + f" | {s['mrr@10']:.3f} | {s['ctx_words@5']:.0f} | {s['min_top_in_scope']:.3f} | {s['max_top_out_of_scope']:.3f} |")

    print("\nMisses (first relevant rank > 5):")
    for r in runs:
        miss = [f"{q['id']}({q['rank'] or '-'})" for q in r["questions"] if q["in_scope"] and not (q["rank"] and q["rank"] <= 5)]
        print(f"  {r['namespace']}{' +rerank' if r['rerank'] else ''}: {', '.join(miss) or 'none'}")

    RESULTS.mkdir(exist_ok=True)
    out = RESULTS / "retrieval.json"
    old = {(r["namespace"], r["rerank"]): r for r in json.loads(out.read_text())} if out.exists() else {}
    old.update({(r["namespace"], r["rerank"]): r for r in runs})
    out.write_text(json.dumps(list(old.values()), indent=1))


if __name__ == "__main__":
    main()
