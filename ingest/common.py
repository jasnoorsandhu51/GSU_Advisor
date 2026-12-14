"""Shared config + polite HTTP for the ingest scripts."""

import hashlib
from pathlib import Path
from urllib.robotparser import RobotFileParser

import requests
import yaml

ROOT = Path(__file__).resolve().parents[1]
INGEST = ROOT / "ingest"
DATA = INGEST / "data"
PAGES = DATA / "pages"    # one JSON per scraped page
MANUAL = DATA / "manual"  # PDFs saved by hand from sites that block bots

CONFIG = yaml.safe_load((INGEST / "sources.yaml").read_text())
UA = CONFIG["user_agent"]
DELAY = 0.5  # seconds between requests to the same host

session = requests.Session()
session.headers["User-Agent"] = UA


def robots_for(host):
    rp = RobotFileParser()
    try:
        r = session.get(f"https://{host}/robots.txt", timeout=15)
    except requests.RequestException:
        rp.allow_all = True  # unreachable robots.txt: the page fetch reports the real problem
        return rp
    if r.status_code in (401, 403):
        rp.disallow_all = True
    elif r.status_code >= 400:
        rp.allow_all = True
    else:
        rp.parse(r.text.splitlines())
    return rp


def sources():
    """[(url, category)] in file order, first category wins on duplicates."""
    seen = {}
    for cat, urls in CONFIG["sources"].items():
        for url in urls:
            seen.setdefault(url, cat)
    return list(seen.items())


def page_id(url):
    return hashlib.sha1(url.encode()).hexdigest()[:12]
