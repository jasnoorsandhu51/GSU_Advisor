"""Turn hand-saved browser PDFs (sources.yaml `manual:`) into clean markdown pages.

Formats (`format:` per entry):
  catalog   a catalog page: print-view chrome removed, numbered sections (1330.10 ...) and
            area lines ("Major Area (48 Hours)") become headings; extra `headings:` optional.
  courses   catalog course listing: one page per course, so each course is its own chunk.
  calendar  registrar calendar widget dump: events parsed, deduped, grouped by session.
"""

import re
import unicodedata
from datetime import datetime

from pypdf import PdfReader

from common import CONFIG, MANUAL

DROP = re.compile(
    r"^(\d{4}-\d{4} Undergraduate Catalog.*|Catalog Search|Whole Word/Phrase|Advanced Search|"
    r"Catalog Navigation|Entire Catalog|Search Catalog|a|Georgia State University|Georgia State \(https.*|"
    r"\(HTTP://CALENDAR\.GSU\.EDU/\)|Return to:.*|Contract All Courses \|?|Description)$"
)
FOOTER = "About (https://www.gsu.edu/about/)"
SECTION = re.compile(r"^(1\d{3}(?:\.\d{2})?) \S")
AREA = re.compile(r"^[A-Z][^.()]{2,70} \((?:\d+(?:-\d+)? )?(?:Credit )?Hours\)$")
COURSE = re.compile(r"^([A-Z]{2,4} \d{4}[A-Z]?) - (.+)$")
EVENT = re.compile(r"^([A-Z]{3} \d{2})(?: - ([A-Z]{3} \d{2}))?(.+?) \(https?://calendar\.gsu\.edu")
TERM = re.compile(r"^(Fall|Spring|Summer) (\d{4})$")


def pdf_lines(path):
    text = "\n".join(p.extract_text() or "" for p in PdfReader(path).pages)
    text = unicodedata.normalize("NFKC", text)  # ligatures (ﬁ -> fi)
    text = "".join(c for c in text if unicodedata.category(c) != "Co")  # icon-font glyphs
    text = re.sub(r"(\w)-\n([a-z])", r"\1\2", text)  # words hyphenated across lines
    return [l.rstrip() for l in text.splitlines()]


def strip_chrome(lines):
    if FOOTER in lines:
        lines = lines[: lines.index(FOOTER)]
    return [l for l in lines if not DROP.match(l.strip())]


def drop_toc(lines):
    """Numbered catalog sections list their subsections first, then repeat them as headings.
    Drop the list: everything from the first listed code up to where that code reappears."""
    codes = [(i, SECTION.match(l.strip()).group(1)) for i, l in enumerate(lines) if SECTION.match(l.strip())]
    seen = {}
    for i, code in codes:
        if code in seen and "." in code:
            first = min(j for j, c in codes if "." in c)
            return lines[:first] + lines[i:], {c for _, c in codes if "." in c}
        seen[code] = i
    return lines, set()


def catalog(lines, extra_headings=()):
    lines, numbered = drop_toc(strip_chrome(lines))
    extra = {h.lower() for h in extra_headings}
    out = []
    for l in lines:
        s = l.strip()
        m = SECTION.match(s)
        if (m and m.group(1) in numbered) or s.lower() in extra or (AREA.match(s) and not COURSE.match(s)):
            out += ["", f"## {s}", ""]
        else:
            out.append(s)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def courses(lines):
    """[(course_code, title, text)]; the definitions preamble comes back with code None."""
    lines = strip_chrome(lines)
    found, cur = [], [None, "Course descriptions: definitions", []]
    for l in lines:
        s = re.sub(r" 20\d{4}$", "", l.strip())  # trailing catalog term codes like 202508
        m = COURSE.match(s)
        if m:
            found.append(cur)
            cur = [m.group(1), s, []]
        elif s:
            cur[2].append(s)
    found.append(cur)
    return [(code, title, "\n".join(body)) for code, title, body in found if body]


def calendar(lines):
    term, events, notes = None, {}, []
    for l in lines:
        s = l.strip()
        if m := TERM.match(s):
            term = (m.group(1), int(m.group(2)))
            continue
        if term and (m := EVENT.match(s)):
            start, end, name = m.group(1), m.group(2), m.group(3).strip()
            events.setdefault(term, set()).add((start, end, name))
        elif s.startswith("*") or s.startswith("Exam periods") or s.startswith("If exams") or s.startswith("appropriate contact"):
            notes.append(s)

    def date(term, md):
        season, year = term
        d = datetime.strptime(f"{md} {year}", "%b %d %Y")
        return d.replace(year=year - 1) if season == "Spring" and d.month >= 8 else d

    def fmt(term, start, end):
        a = date(term, start)
        return a.strftime("%b %-d, %Y") + (f" to {date(term, end).strftime('%b %-d, %Y')}" if end else "")

    sessions = [("Full Semester", "Full Semester"), ("Mini-Mester I (MMI)", "MMI"), ("Mini-Mester II (MMII)", "MMII")]
    out = []
    for term, evs in events.items():
        ordered = sorted(evs, key=lambda e: date(term, e[0]))
        name = f"{term[0]} {term[1]}"
        groups = [(f"{name} registration and payment dates (all sessions)",
                   [e for e in ordered if not any(re.search(rf"\b{tag}\b", e[2]) for _, tag in sessions)])]
        groups += [(f"{name} {label} calendar", [e for e in ordered if re.search(rf"\b{tag}\b", e[2])])
                   for label, tag in sessions]
        for heading, evs in groups:
            if evs:
                out += ["", f"## {heading}", ""] + [f"- {fmt(term, s, e)}: {n}" for s, e, n in evs]
    if notes:
        out += ["", "## Notes and final exam expectations", ""] + list(dict.fromkeys(notes))
    return "\n".join(out).strip()


def read_manual():
    """Yield page dicts {url, category, title, text} for every manual PDF that is on disk."""
    for name, info in (CONFIG.get("manual") or {}).items():
        path = MANUAL / name
        if not path.exists():
            print(f"SKIP  {name}: not saved in {MANUAL.name}/ yet")
            continue
        lines, kind = pdf_lines(path), info.get("format", "catalog")
        base = {"category": info.get("category", "manual")}
        if kind == "courses":
            for code, title, text in courses(lines):
                anchor = code.replace(" ", "") if code else "definitions"
                yield {**base, "url": f"{info['url']}#{anchor}", "title": title, "text": text}
        elif kind == "calendar":
            yield {**base, "url": info["url"], "title": info["title"], "text": calendar(lines)}
        else:
            yield {**base, "url": info["url"], "title": info["title"], "text": catalog(lines, info.get("headings", ()))}
