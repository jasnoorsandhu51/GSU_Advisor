"""Chunk the scraped pages and (re)load one Pinecone namespace.

Usage (from repo root):
  python ingest/build_index.py                      # 300-word chunks, 50 overlap -> namespace w300-o50
  python ingest/build_index.py --words 150 --overlap 25
  python ingest/build_index.py --dry-run            # chunk stats only, no Pinecone calls
  python ingest/build_index.py --smoke              # test searches against an existing namespace

The namespace is wiped and rebuilt, so re-running is safe. Pinecone embeds `chunk_text` itself.
"""

import argparse
import os
import statistics
import time

from dotenv import load_dotenv
from pinecone import Pinecone
from pinecone.errors.exceptions import NotFoundError, RateLimitError

from chunk import build_chunks
from common import ROOT

load_dotenv(ROOT / ".env")

BATCH = 96  # max records per upsert_records call with integrated embeddings
SMOKE = [
    "What are the requirements for the computer science BS?",
    "How do I keep the HOPE scholarship?",
    "Where can I get free tutoring?",
]


def upsert(index, namespace, batch):
    for attempt in range(6):
        try:
            return index.upsert_records(namespace=namespace, records=batch)
        except RateLimitError:
            if attempt == 5:
                raise
            time.sleep(2 ** attempt * 5)  # embedding rate limit on the free tier


def smoke(index, ns):
    for q in SMOKE:
        hits = index.search(namespace=ns, query={"inputs": {"text": q}, "top_k": 3}, fields=["title", "section"])
        print(f"\n  Q: {q}")
        for h in hits.result.hits:
            print(f"    {h.score:.3f}  {h.fields['title']}  /  {h.fields.get('section', '')[:60]}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--words", type=int, default=300)
    ap.add_argument("--overlap", type=int, default=50)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--smoke", action="store_true", help="only run the test searches")
    args = ap.parse_args()
    ns = f"w{args.words}-o{args.overlap}"

    chunks = build_chunks(args.words, args.overlap)
    sizes = [len(c["chunk_text"].split()) for c in chunks]
    print(f"{ns}: {len(chunks)} chunks from {len({c['url'] for c in chunks})} pages, "
          f"median {statistics.median(sizes):.0f} words, ~{int(sum(sizes) * 1.35):,} embed tokens")
    if args.dry_run:
        return

    index = Pinecone(api_key=os.environ["PINECONE_API_KEY"]).Index(os.environ["PINECONE_INDEX"])
    if args.smoke:
        return smoke(index, ns)
    try:
        index.delete(delete_all=True, namespace=ns)
    except NotFoundError:
        pass  # namespace doesn't exist yet: nothing to wipe

    for i in range(0, len(chunks), BATCH):
        upsert(index, ns, chunks[i:i + BATCH])
        print(f"\r  upserted {min(i + BATCH, len(chunks))}/{len(chunks)}", end="", flush=True)
    print()

    # Freshly upserted records take a few seconds to become searchable.
    for _ in range(30):
        count = index.describe_index_stats().namespaces.get(ns, {})
        count = getattr(count, "vector_count", 0) if count else 0
        if count >= len(chunks):
            break
        time.sleep(2)
    print(f"  namespace {ns}: {count} records live")

    smoke(index, ns)

if __name__ == "__main__":
    main()
