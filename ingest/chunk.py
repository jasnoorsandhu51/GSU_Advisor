"""Turn scraped pages into retrieval chunks that carry title / url / section.

- Boilerplate (contact footers etc. repeated across a site) is kept once per site, stripped elsewhere.
  Manual PDFs are already clean (manual.py).
- Markdown is split into blocks (paragraphs, lists, tables); blocks are packed up to `words`,
  with trailing blocks (up to `overlap` words) repeated at the start of the next chunk.
- Big tables are split by rows with the header row repeated, so every piece stays readable.
"""

import json
import re
from collections import Counter, defaultdict
from urllib.parse import urlparse

from common import PAGES, sources

HEADING = re.compile(r"^(#{1,6})\s+(.*)$")


def load_pages():
    order = {url: i for i, (url, _) in enumerate(sources())}
    pages = [json.loads(p.read_text()) for p in PAGES.glob("*.json")]
    return sorted(pages, key=lambda p: order.get(p["url"], len(order)))


def strip_boilerplate(pages):
    """Drop lines repeated on >=3 pages and >=40% of a host's pages, except on the host's first page.
    Manual PDFs are cleaned in manual.py and skipped here (course pages share lines like "3 Credit Hours")."""
    by_host = defaultdict(list)
    for p in pages:
        if p.get("manual"):
            continue
        by_host[urlparse(p["url"]).netloc].append(p)
    for host_pages in by_host.values():
        counts = Counter(l for p in host_pages for l in {x.strip() for x in p["text"].splitlines() if x.strip()})
        cutoff = max(3, 0.4 * len(host_pages))
        common = {l for l, c in counts.items() if c >= cutoff}
        for p in host_pages[1:]:
            p["text"] = "\n".join(l for l in p["text"].splitlines() if l.strip() not in common)
    return pages


def blocks(text):
    """Yield (heading_path, block_text, is_heading_change)."""
    path = []
    for raw in re.split(r"\n\s*\n", text):
        b = raw.strip()
        if not b:
            continue
        m = HEADING.match(b.splitlines()[0])
        if m:
            level, title = len(m.group(1)), m.group(2).strip("*# ").strip()
            path = path[: level - 1] + [""] * max(0, level - 1 - len(path)) + [title]
            rest = "\n".join(b.splitlines()[1:]).strip()
            yield [h for h in path if h], None, level <= 2
            if rest:
                yield [h for h in path if h], rest, False
        else:
            yield [h for h in path if h], b, False


def nwords(s):
    return len(s.split())


def split_big(block, words):
    """Split an oversized block by lines (tables keep their header) or by words."""
    lines = block.splitlines()
    if len(lines) > 2 and lines[0].lstrip().startswith("|"):
        header = lines[:2] if set(lines[1].replace("|", "").strip()) <= set("-: ") else lines[:1]
        rows, out, cur = lines[len(header):], [], []
        for row in rows:
            if cur and nwords("\n".join(header + cur + [row])) > words:
                out.append("\n".join(header + cur))
                cur = []
            cur.append(row)
        return out + (["\n".join(header + cur)] if cur else [])
    if len(lines) > 1:
        out, cur = [], []
        for line in lines:
            if cur and nwords("\n".join(cur + [line])) > words:
                out.append("\n".join(cur))
                cur = []
            cur.append(line)
        return out + (["\n".join(cur)] if cur else [])
    toks = block.split()
    return [" ".join(toks[i:i + words]) for i in range(0, len(toks), words)]


def chunk_page(page, words, overlap):
    chunks, cur, cur_section, need_section = [], [], "", True

    def flush():
        nonlocal cur, need_section
        need_section = True
        body = "\n\n".join(cur)
        if nwords(body) >= 15:
            chunks.append((cur_section, body))
        # carry trailing blocks as overlap
        carry, n = [], 0
        for b in reversed(cur):
            if n + nwords(b) > overlap:
                break
            carry.insert(0, b)
            n += nwords(b)
        cur = carry

    for path, text, major in blocks(page["text"]):
        if text is None:
            if major and sum(map(nwords, cur)) >= 0.4 * words:
                flush()
                cur = []  # no overlap across major sections
            continue
        pieces = split_big(text, words) if nwords(text) > words else [text]
        for piece in pieces:
            if cur and sum(map(nwords, cur)) + nwords(piece) > words:
                flush()
            if need_section:
                need_section = False
                cur_section = " > ".join(h for h in path if h.lower() != page["title"].lower())
            cur.append(piece)
    if cur:
        flush()

    out = []
    for i, (section, body) in enumerate(chunks):
        header = page["title"] + (f"\n{section}" if section else "")
        out.append({
            "_id": f"{page['id']}#{i:03d}",
            "chunk_text": f"{header}\n\n{body}",
            "title": page["title"],
            "url": page["url"],
            "section": section,
            "category": page["category"],
        })
    return out


def build_chunks(words=300, overlap=50):
    return [c for p in strip_boilerplate(load_pages()) for c in chunk_page(p, words, overlap)]
