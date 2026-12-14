"""Check every URL in sources.yaml: allowed by robots.txt, reachable, real HTML.

Usage (from repo root):  python ingest/check_sources.py
Exit code 1 if any URL fails. Polite: one request at a time per host, honest user agent.
"""

import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import requests
import yaml

CONFIG = yaml.safe_load((Path(__file__).parent / "sources.yaml").read_text())
UA = CONFIG["user_agent"]
DELAY = 0.5  # seconds between requests to the same host
MIN_BYTES = 2000  # smaller than this is a stub, error shell, or bot challenge

session = requests.Session()
session.headers["User-Agent"] = UA


def robots_for(host):
    rp = RobotFileParser()
    try:
        r = session.get(f"https://{host}/robots.txt", timeout=15)
    except requests.RequestException:
        rp.allow_all = True  # unreachable robots.txt: the page fetch will report the real problem
        return rp
    if r.status_code in (401, 403):
        rp.disallow_all = True
    elif r.status_code >= 400:
        rp.allow_all = True
    else:
        rp.parse(r.text.splitlines())
    return rp


def check(url, rp):
    if not rp.can_fetch(UA, url):
        return "blocked by robots.txt"
    try:
        r = session.get(url, timeout=20)
    except requests.RequestException as e:
        return f"error: {type(e).__name__}"
    if r.status_code != 200:
        return f"HTTP {r.status_code}"
    if "html" not in r.headers.get("content-type", "") and not url.endswith(".pdf"):
        return f"unexpected content-type {r.headers.get('content-type')}"
    if len(r.content) < MIN_BYTES:
        return f"tiny response ({len(r.content)} bytes)"
    if r.url.rstrip("/") != url.rstrip("/"):
        return f"ok, redirects to {r.url}"
    return "ok"


def check_host(host, urls):
    rp = robots_for(host)
    out = []
    for url in urls:
        out.append((url, check(url, rp)))
        time.sleep(DELAY)
    return out


def main():
    category_of = {}
    for cat, urls in CONFIG["sources"].items():
        for url in urls:
            if url in category_of:
                print(f"DUP   {url} ({category_of[url]} and {cat})")
            category_of[url] = cat

    by_host = defaultdict(list)
    for url in category_of:
        by_host[urlparse(url).netloc].append(url)

    with ThreadPoolExecutor(max_workers=8) as ex:
        results = [r for batch in ex.map(lambda h: check_host(h, by_host[h]), by_host) for r in batch]

    failed = [(u, s) for u, s in results if not s.startswith("ok")]
    for u, s in results:
        if s != "ok":
            print(f"{'WARN' if s.startswith('ok') else 'FAIL'}  {u}: {s}")

    per_cat = Counter(category_of[u] for u, s in results if s.startswith("ok"))
    print()
    for cat, urls in CONFIG["sources"].items():
        print(f"{cat:24} {per_cat[cat]}/{len(urls)} ok")
    print(f"{'total':24} {len(results) - len(failed)}/{len(results)} ok across {len(by_host)} hosts")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
