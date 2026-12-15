"""Shared eval helpers: questions, cached Pinecone searches, and the API's prompt.

Every Pinecone search is cached in evals/.cache/ (keyed by namespace, mode and question text),
so re-running a report costs nothing. Starter plan: 500 rerank requests/month, so this matters.
"""

import json
import os
import re
import time
from pathlib import Path

import yaml
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
EVALS = ROOT / "evals"
CACHE = EVALS / ".cache"
RESULTS = EVALS / "results"
load_dotenv(ROOT / ".env")

POOL = 20             # vector hits fetched per question; every top-k <= POOL is scored from one search
RERANK_POOL = 15      # what the API reranks with TOP_K=5 (TOP_K * 3)
RERANK_MODEL = "bge-reranker-v2-m3"


def questions():
    return yaml.safe_load((EVALS / "questions.yaml").read_text())


def is_relevant(url, q):
    return any(url.endswith(s) for s in q["relevant"])


_index = None


def index():
    global _index
    if _index is None:
        from pinecone import Pinecone

        _index = Pinecone(api_key=os.environ["PINECONE_API_KEY"]).Index(os.environ["PINECONE_INDEX"])
    return _index


def _cache(name):
    path = CACHE / f"{name}.json"
    return path, (json.loads(path.read_text()) if path.exists() else {})


def search(ns, question, rerank=False):
    """Ranked hits [{id, url, title, section, score, text}] for one question, from cache when possible."""
    path, cache = _cache(f"{ns}-{'rerank' if rerank else 'vector'}")
    if question in cache:
        return cache[question]
    kwargs = {}
    if rerank:
        kwargs["rerank"] = {"model": RERANK_MODEL, "rank_fields": ["chunk_text"], "top_n": RERANK_POOL,
                            "parameters": {"truncate": "END"}}  # same as the API: 1024-token pair limit
    for attempt in range(5):
        try:
            res = index().search(
                namespace=ns,
                query={"inputs": {"text": question}, "top_k": RERANK_POOL if rerank else POOL},
                fields=["chunk_text", "title", "url", "section"],
                **kwargs,
            )
            break
        except Exception as e:  # noqa: BLE001 - rate limits surface as different exception types
            if "429" not in str(e) or attempt == 4:
                raise
            time.sleep(10 * (attempt + 1))
    hits = [
        {"id": h.id, "url": h.fields["url"], "title": h.fields["title"], "section": h.fields.get("section", ""),
         "score": round(h.score, 4), "text": h.fields["chunk_text"]}
        for h in res.result.hits
    ]
    CACHE.mkdir(exist_ok=True)
    cache[question] = hits
    path.write_text(json.dumps(cache))
    return hits


# --- Prompt: mirrors api/_lib/rag.js buildMessages (same system.md, same source block format) ---

SYSTEM = (ROOT / "api" / "prompts" / "system.md").read_text()


def build_messages(question, sources, today):
    block = "\n\n---\n\n".join(f"[{i}] {s['url']}\n{s['text']}" for i, s in enumerate(sources, 1))
    system = SYSTEM.replace("{{today}}", today).replace("{{sources}}", block)
    return [{"role": "system", "content": system}, {"role": "user", "content": question}]


def fix_citations(text):
    """gpt-oss native citations 【1†L3-L5】 -> [1], as the API does while streaming."""
    return re.sub(r"【(\d+)[^】]*】", r"[\1]", text)
