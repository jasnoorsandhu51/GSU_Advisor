"""Fetch every source and save clean markdown to ingest/data/pages/<id>.json.

Usage (from repo root):  python ingest/scrape.py
Web pages: robots.txt respected, honest user agent, one request at a time per host.
Manual PDFs (sources.yaml `manual:`) are read from ingest/data/manual/.
Prints counts only.
"""

import json
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urlparse

import requests
import trafilatura
from pypdf import PdfReader

from common import CONFIG, DELAY, MANUAL, PAGES, UA, page_id, robots_for, session, sources

MIN_WORDS = 80  # below this the page is probably a nav shell; flagged, still saved


def extract_html(html, url):
    text = trafilatura.extract(
        html, url=url, output_format="markdown", include_tables=True,
        include_links=False, include_comments=False, favor_recall=True,
    )
    meta = trafilatura.extract_metadata(html)
    title = (meta.title if meta and meta.title else url).strip()
    # Site suffixes like " - College of Arts & Sciences" add nothing to retrieval.
    return title.split(" - ")[0].strip(), text or ""


def scrape_host(urls):
    rp = robots_for(urlparse(urls[0][0]).netloc)
    out = []
    for url, cat in urls:
        if not rp.can_fetch(UA, url):
            out.append((url, cat, None, "blocked by robots.txt"))
            continue
        try:
            r = session.get(url, timeout=30)
            r.raise_for_status()
            out.append((url, cat, extract_html(r.text, url), None))
        except requests.RequestException as e:
            out.append((url, cat, None, f"{type(e).__name__}: {e}"[:120]))
        time.sleep(DELAY)
    return out


def read_manual():
    out = []
    for name, info in (CONFIG.get("manual") or {}).items():
        path = MANUAL / name
        if not path.exists():
            print(f"SKIP  {name}: not saved in {MANUAL.name}/ yet")
            continue
        pages = [p.extract_text() or "" for p in PdfReader(path).pages]
        out.append((info["url"], info.get("category", "manual"), (info["title"], "\n\n".join(pages)), None))
    return out


def main():
    PAGES.mkdir(parents=True, exist_ok=True)
    by_host = defaultdict(list)
    for url, cat in sources():
        by_host[urlparse(url).netloc].append((url, cat))

    with ThreadPoolExecutor(max_workers=8) as ex:
        results = [r for batch in ex.map(scrape_host, by_host.values()) for r in batch]
    results += read_manual()

    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    saved, failed, thin, words = 0, [], [], 0
    for url, cat, got, err in results:
        if err:
            failed.append((url, err))
            continue
        title, text = got
        n = len(text.split())
        if n < MIN_WORDS:
            thin.append((url, n))
        words += n
        rec = {"id": page_id(url), "url": url, "category": cat, "title": title, "text": text, "fetched_at": now}
        (PAGES / f"{rec['id']}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1))
        saved += 1

    for url, err in failed:
        print(f"FAIL  {url}: {err}")
    for url, n in thin:
        print(f"THIN  {url}: {n} words")
    print(f"\nsaved {saved}/{len(results)} pages, {words:,} words total -> {PAGES.relative_to(PAGES.parents[2])}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
