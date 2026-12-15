"""Fetch GSU's public class search (Banner 9 "Browse Classes") into JSON for the API.

Usage (from repo root):
  python ingest/fetch_classes.py                 # newest term open for registration
  python ingest/fetch_classes.py --term 202701   # a specific term
  python ingest/fetch_classes.py --refresh       # re-fetch cached course details too

Writes
  api/data/sections-<term>.json  every section of the term: CRN, campus, mode, seats, meetings, instructors
  api/data/courses.json          per course: title, hours, description, terms seen, offered[term] (section
                                 counts, campuses, online; associate-only Perimeter sections apart), and prerequisites as
                                 prereqs (Banner's enforced rule as an all_of/one_of tree, or null),
                                 prereqs_text (that rule in words) and prereqs_catalog (the catalog
                                 sentence from the description; often the only source)
Course details are only fetched for subjects named in api/data/cs_requirements.json (plus --detail-subjects)
and are cached: later runs only fetch courses not seen before. Polite: one request at a time, DELAY apart.
"""

import argparse
import html
import json
import re
import sys
import time
import uuid
from collections import Counter
from datetime import datetime, timezone

import requests

from common import DELAY, ROOT, robots_for, session

HOST = "registration.gosolar.gsu.edu"
BASE = f"https://{HOST}/StudentRegistrationSsb/ssb"
OUT = ROOT / "api" / "data"
PAGE = 500  # Banner's max page size
SESSION_SEARCHES = 20  # a Banner session silently returns 0 results after ~45 searches: renew well before
DAYS = [("monday", "M"), ("tuesday", "T"), ("wednesday", "W"), ("thursday", "R"),
        ("friday", "F"), ("saturday", "S"), ("sunday", "U")]


def get(path, **params):
    time.sleep(DELAY)
    r = session.get(f"{BASE}/{path}", params=params, timeout=60)
    r.raise_for_status()
    return r


def post(path, **data):
    time.sleep(DELAY)
    r = session.post(f"{BASE}/{path}", data=data, timeout=60)
    r.raise_for_status()
    return r


def text(fragment):
    t = re.sub(r"<[^>]+>", " ", fragment)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def code(subject, number):
    return f"{subject} {number}"


# ---------- term + session ----------

def pick_term(wanted):
    terms = get("classSearch/getTerms", searchTerm="", offset=1, max=50).json()
    if wanted:
        match = [t for t in terms if t["code"] == wanted]
        if not match:
            sys.exit(f"term {wanted} not offered; have: {', '.join(t['code'] for t in terms)}")
        return match[0]
    open_terms = [t for t in terms if "view only" not in t["description"].lower()]
    return max(open_terms or terms, key=lambda t: t["code"])


def start_session(term):
    session.cookies.clear()
    get("classSearch/classSearch")  # sets JSESSIONID
    sid = uuid.uuid4().hex[:12]
    post("term/search?mode=search", term=term, studyPath="", studyPathText="",
         startDatepicker="", endDatepicker="", uniqueSessionId=sid)
    return sid


# ---------- sections ----------

def meeting(m):
    t = m["meetingTime"]
    return {
        "days": "".join(letter for day, letter in DAYS if t.get(day)),
        "start": t.get("beginTime"),  # "1000" = 10:00, None = no set time (online)
        "end": t.get("endTime"),
        "building": html.unescape(t.get("buildingDescription") or "") or None,
        "room": t.get("room"),
        "type": t.get("meetingTypeDescription"),
        "dates": [t.get("startDate"), t.get("endDate")],
    }


def section(s):
    lo, hi = s.get("creditHourLow"), s.get("creditHourHigh")
    return {
        "crn": s["courseReferenceNumber"],
        "course": code(s["subject"], s["courseNumber"]),
        "seq": s["sequenceNumber"],
        "title": html.unescape(s["courseTitle"]),
        "hours": hi if hi and hi != lo else (lo if lo is not None else s.get("creditHours")),
        "hours_range": [lo, hi] if hi and hi != lo else None,
        "type": s.get("scheduleTypeDescription"),
        "campus": html.unescape(s.get("campusDescription") or "") or None,
        "mode": html.unescape(s.get("instructionalMethodDescription") or "") or None,
        "part_of_term": s.get("partOfTerm"),
        "seats": s.get("seatsAvailable"),
        "capacity": s.get("maximumEnrollment"),
        "waitlist": s.get("waitCount"),
        "open": s.get("openSection"),
        "linked": s.get("isSectionLinked"),  # needs a linked lab/recitation section
        "meetings": [meeting(m) for m in s.get("meetingsFaculty") or [] if m.get("meetingTime")],
        "instructors": [f["displayName"].strip() for f in s.get("faculty") or []],
        "attributes": [a["code"] for a in s.get("sectionAttributes") or []],
    }


def fetch_subject(term, subject, sid):
    post("classSearch/resetDataForm")  # Banner keeps the last search in the session
    out, offset = [], 0
    while True:
        d = get("searchResults/searchResults", txt_subject=subject, txt_term=term,
                uniqueSessionId=sid, pageOffset=offset, pageMaxSize=PAGE,
                sortColumn="subjectDescription", sortDirection="asc").json()
        if not d.get("success", True):
            raise RuntimeError(f"search failed for {subject}: {d}")
        rows = d.get("data") or []
        out.extend(rows)
        offset += PAGE
        if offset >= (d.get("totalCount") or 0) or not rows:
            return out


# ---------- course details ----------

COURSE_ITEM = re.compile(r"^(?:Course or Test|Course|Test):\s*(.+?)\.?\s*$")
OTHER_ITEM = re.compile(r"^(Student Attributes|Required Credits|General Requirements|Minimum GPA|"
                        r"Level|Classification|Major|Program|Degree|College|Cohort):\s*(.+?)\s*$")


def course_item(raw, subject_codes):
    """'COMPUTER SCIENCE 2720' -> CSC 2720; '... 2211 to 2212' -> a range; else a test name."""
    m = re.match(r"^(.*?\S)\s+(\d{4}[A-Z]?)(?:\s+to\s+(\d{4}[A-Z]?))?$", raw)
    subj = m and (subject_codes.get(m.group(1).upper()) or
                  (m.group(1).upper() if m.group(1).upper() in subject_codes.values() else None))
    if not subj:
        return {"test": raw}
    if m.group(3):
        return {"course_range": [code(subj, m.group(2)), code(subj, m.group(3))]}
    return {"course": code(subj, m.group(2))}


TEST_SCORE = re.compile(r"^(.*\S)\s+(\d[\d.]*)\s+to\s+(\d[\d.]*)$")  # "ACT Math 21 to 36"


def tokenize(lines, subject_codes):
    tokens, unparsed = [], []

    def add_test(item):
        # Banner lists placement tests one after another with no connector: any one qualifies.
        if tokens and (isinstance(tokens[-1], dict) or tokens[-1] == ")"):
            tokens.append("or")
        tokens.append(item)

    for line in lines:
        if not line or line.startswith("Prerequisites:") or line.startswith("Required Courses:") or line == "credits":
            continue
        if line in ("(", ")", "and", "or"):
            tokens.append(line)
        elif m := COURSE_ITEM.match(line):
            tokens.append(course_item(m.group(1), subject_codes))
        elif m := TEST_SCORE.match(line):
            add_test({"test": m.group(1), "score_range": [m.group(2), m.group(3)]})
        elif m := OTHER_ITEM.match(line):
            kind, val = m.groups()
            if kind in ("Required Credits", "General Requirements"):
                tokens.append({"credits": float(re.match(r"[\d.]+", val).group())})
            elif kind == "Student Attributes":
                tokens.append({"attribute": val})
            else:
                tokens.append({kind.lower().replace(" ", "_"): val})
        elif tokens and isinstance(tokens[-1], dict) and (m := re.match(r"^Minimum (Grade|Score) of (\S+)", line)):
            tokens[-1]["min_" + m.group(1).lower()] = m.group(2).rstrip("%")
        elif tokens and isinstance(tokens[-1], dict) and line.startswith("May be taken concurrently"):
            tokens[-1]["concurrent"] = True
        elif line.startswith("May not be taken concurrently"):
            pass
        else:
            unparsed.append(line)
    return tokens, unparsed


def balance(tokens):
    """Banner sometimes drops a rule's first "(" (or last ")"): add the missing ones at the ends."""
    depth = low = 0
    for t in tokens:
        depth += (t == "(") - (t == ")")
        low = min(low, depth)
    return ["("] * -low + tokens + [")"] * (depth - low)


def to_tree(tokens):
    """Infix tokens -> {"all_of": [...]} / {"one_of": [...]} / item.

    Banner's rules mix and/or without full parentheses, e.g.
      (CSC 2720) and (CSC 3210) or (CSC 3210 and CSC 3210L) and (CSC 3320)
    They only read as intended (CSC 2720 is required) with "or" binding tighter than
    "and", so that is the precedence used. Items with no connector between them are and-ed
    (duplicated credit lines).
    """
    tokens = balance(tokens)
    pos = 0

    def peek():
        return tokens[pos] if pos < len(tokens) else None

    def atom():
        nonlocal pos
        t = peek()
        if t == "(":
            pos += 1
            node = all_of()
            if peek() == ")":
                pos += 1
            return node
        if isinstance(t, dict):
            pos += 1
            return t
        raise ValueError(f"unexpected {t!r}")

    def one_of():
        nonlocal pos
        parts = [atom()]
        while peek() == "or":
            pos += 1
            parts.append(atom())
        return merge("one_of", parts)

    def all_of():
        nonlocal pos
        parts = [one_of()]
        while peek() == "and" or isinstance(peek(), dict) or peek() == "(":
            if peek() == "and":
                pos += 1
            parts.append(one_of())
        return merge("all_of", parts)

    tree = all_of()
    if pos != len(tokens):
        raise ValueError(f"trailing tokens {tokens[pos:]}")
    return tree


def merge(kind, parts):
    flat = []
    for p in parts:
        for q in (p[kind] if kind in p else [p]):
            if q not in flat:
                flat.append(q)
    return flat[0] if len(flat) == 1 else {kind: flat}


def describe(node, top=True):
    """Tree -> 'CSC 2720 (C) and (CSC 3210 (C) or ...)' for prompts."""
    for kind, word in (("all_of", " and "), ("one_of", " or ")):
        if kind in node:
            s = word.join(describe(n, False) for n in node[kind])
            return s if top else f"({s})"
    notes = [n for n in (node.get("min_grade"), node.get("min_score") and f"score {node['min_score']}",
                         node.get("concurrent") and "may be concurrent") if n]
    if "course" in node:
        label = node["course"]
    elif "course_range" in node:
        label = " to ".join(node["course_range"])
    elif "credits" in node:
        label = f"{node['credits']:g} credit hours earned"
    elif "score_range" in node:
        label = f"{node['test']} score {node['score_range'][0]}-{node['score_range'][1]}"
    else:
        k, v = next(iter(node.items()))
        label = f"{k.replace('_', ' ')}: {v}"
    return label + (f" ({', '.join(notes)})" if notes else "")


def courses_in(node):
    if "course" in node:
        return [node["course"]]
    return [c for kind in ("all_of", "one_of") for n in node.get(kind, []) for c in courses_in(n)]


def parse_prereqs(fragment, subject_codes):
    """Banner's prerequisite <pre> blocks -> (tree, unparsed lines). Several rule blocks are and-ed."""
    rules = re.split(r"<pre>\s*Prerequisites:", fragment)[1:]
    trees, unparsed = [], []
    for rule in rules:
        lines = [html.unescape(l).strip()
                 for b in re.findall(r"<pre>(.*?)</pre>", "<pre>" + rule, flags=re.S) for l in b.splitlines()]
        tokens, bad = tokenize(lines[1:], subject_codes)  # lines[0] is the rule name
        unparsed += bad
        if tokens:
            try:
                trees.append(to_tree(tokens))
            except ValueError as e:
                unparsed.append(f"unparseable rule: {e}")
    if not trees:
        return None, unparsed
    return merge("all_of", trees), unparsed


def fetch_details(term, crn, subject_codes):
    desc = text(post("searchResults/getCourseDescription", term=term, courseReferenceNumber=crn).text)
    pre = post("searchResults/getSectionPrerequisites", term=term, courseReferenceNumber=crn).text
    tree, unparsed = parse_prereqs(pre, subject_codes)
    return {
        "description": desc or None,
        "prereqs": tree,  # same all_of / one_of vocabulary as cs_requirements.json
        "prereqs_text": describe(tree) if tree else None,
        "prereq_courses": sorted(set(courses_in(tree))) if tree else [],
    }, unparsed


CATALOG_PREREQ = re.compile(r"\b((?:Prerequisites?|Corequisites?|Pre- ?or corequisites?)\s*:.*?)(?:\.\s+(?=[A-Z])|\.?$)",
                            flags=re.I)
DESC_COURSE = re.compile(r"\b([A-Za-z]{2,4})\s?(\d{4}[A-Za-z]?)\b")


def catalog_prereqs(description, known_subjects):
    """'Prerequisite: Math 2201 or Math 2211 with a C or higher.' from the course description.

    Banner enforces rules for only some courses; for the rest the catalog sentence is all there
    is. Returns {text, prereq courses, coreq courses}; and/or meaning is left to the reader.
    Pre- or corequisites count as coreqs: they can be taken in the same term.
    """
    parts = [p.strip().rstrip(".") + "." for p in CATALOG_PREREQ.findall(description or "")]
    if not parts:
        return {"prereqs_catalog": None, "prereqs_catalog_courses": [], "coreqs_catalog_courses": []}

    def codes(ps):
        found = (code(s.upper(), n.upper()) for p in ps for s, n in DESC_COURSE.findall(p))
        return sorted({c for c in found if c.split()[0] in known_subjects})

    co = [p for p in parts if re.match(r"(?:pre- ?or )?co", p, re.I)]
    return {"prereqs_catalog": " ".join(parts),
            "prereqs_catalog_courses": codes([p for p in parts if p not in co]),
            "coreqs_catalog_courses": codes(co)}


ASSOCIATE_CAMPUS = re.compile(r"associates", re.I)  # Perimeter sections limited to associate-degree students


def offering(secs):
    """What the API plans with: the full sections file is only needed to build schedules."""
    bachelor = [s for s in secs if not ASSOCIATE_CAMPUS.search(s["campus"] or "")]
    return {
        "sections": len(bachelor),
        "open": sum(1 for s in bachelor if (s["seats"] or 0) > 0),
        "campuses": sorted({s["campus"] for s in bachelor if s["campus"]}),
        "online": any((s["campus"] or "").startswith("Online") or "distance" in (s["mode"] or "").lower() for s in bachelor),
        "associate_sections": len(secs) - len(bachelor),
    }


def apply_sections(courses, by_course, tcode):
    """Title, hours, terms and this term's offering for every course seen (cheap: from the sections)."""
    for c, secs in by_course.items():
        entry = courses.setdefault(c, {})
        entry["title"] = Counter(s["title"] for s in secs).most_common(1)[0][0]
        entry["hours"] = representative(secs)["hours"]
        entry["terms"] = sorted(set(entry.get("terms", [])) | {tcode})
        entry["offered"] = {**entry.get("offered", {}), tcode: offering(secs)}


def representative(sections):
    """Prefer an Atlanta lecture: Perimeter (associate) sections can carry different rules."""
    def rank(s):
        return (s["campus"] != "Atlanta", s["type"] != "Lecture", s["seq"])
    return min(sections, key=rank)


# ---------- main ----------

def requirement_subjects():
    req = json.loads((OUT / "cs_requirements.json").read_text())
    found = set(re.findall(r"\b([A-Z]{2,4}) \d{4}[A-Z]?\b", json.dumps(req)))
    return found - {"SUBJ", "GSU"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", help="Banner term code, e.g. 202701 (default: newest open term)")
    ap.add_argument("--subjects", help="comma list: only these subjects (testing / filling course details); writes sections-<term>-partial.json")
    ap.add_argument("--detail-subjects", default="", help="extra subjects to fetch course details for")
    ap.add_argument("--refresh", action="store_true", help="re-fetch cached course details")
    args = ap.parse_args()

    if not robots_for(HOST).can_fetch(session.headers["User-Agent"], f"{BASE}/searchResults/searchResults"):
        sys.exit(f"robots.txt on {HOST} disallows the class search: stopping")

    term = pick_term(args.term)
    tcode = term["code"]
    sid = start_session(tcode)
    subjects = {s["code"]: html.unescape(s["description"])
                for s in get("classSearch/get_subject", searchTerm="", term=tcode, offset=1, max=1000).json()}
    wanted = [s.strip().upper() for s in args.subjects.split(",")] if args.subjects else sorted(subjects)
    print(f"{term['description']} ({tcode}): {len(wanted)} of {len(subjects)} subjects")

    raw, attributes, empty = [], {}, []
    for i, subj in enumerate(wanted, 1):
        try:
            if i % SESSION_SEARCHES == 0:
                sid = start_session(tcode)
            rows = fetch_subject(tcode, subj, sid)
            if not rows:  # a dead session also answers "0 results": retry once on a fresh one
                sid = start_session(tcode)
                rows = fetch_subject(tcode, subj, sid)
                if not rows:
                    empty.append(subj)
        except (requests.RequestException, RuntimeError) as e:
            sys.exit(f"stopped at {subj}: {e}")  # never write a partial schedule
        for r in rows:
            for a in r.get("sectionAttributes") or []:
                attributes[a["code"]] = html.unescape(a["description"])
        raw.extend(rows)
        if i % 25 == 0 or i == len(wanted):
            print(f"  {i}/{len(wanted)} subjects, {len(raw)} sections")
    if empty:
        print(f"  no sections: {', '.join(empty)}")
    if len(empty) > len(wanted) // 4:
        sys.exit("too many empty subjects: the class search session likely broke; not writing")

    sections = sorted({s["crn"]: s for s in map(section, raw)}.values(),
                      key=lambda s: (s["course"], s["seq"]))
    fetched = datetime.now(timezone.utc).isoformat(timespec="seconds")
    sec_path = OUT / f"sections-{tcode}{'-partial' if args.subjects else ''}.json"
    sec_path.write_text(json.dumps({
        "term": tcode, "term_desc": term["description"], "fetched_at": fetched,
        "source": f"{BASE}/classSearch/classSearch",
        "subjects": {k: subjects[k] for k in wanted},
        "attributes": dict(sorted(attributes.items())),
        "sections": sections,
    }, separators=(",", ":")))
    print(f"wrote {sec_path.relative_to(ROOT)}: {len(sections)} sections, "
          f"{sec_path.stat().st_size / 1e6:.1f} MB")

    # course details
    course_path = OUT / "courses.json"
    store = json.loads(course_path.read_text()) if course_path.exists() else {"courses": {}}
    courses = store["courses"]
    by_course = {}
    for s in sections:
        by_course.setdefault(s["course"], []).append(s)
    detail_subjects = requirement_subjects() | {s.strip().upper() for s in args.detail_subjects.split(",") if s.strip()}
    by_desc = {v.upper(): k for k, v in subjects.items()}

    todo = [c for c in sorted(by_course)
            if c.split()[0] in detail_subjects and (args.refresh or "prereqs" not in courses.get(c, {}))]
    print(f"course details: {len(todo)} to fetch ({', '.join(sorted(detail_subjects))})")
    unparsed_all = Counter()
    for i, c in enumerate(todo, 1):
        rep = representative(by_course[c])
        try:
            details, unparsed = fetch_details(tcode, rep["crn"], by_desc)
        except requests.RequestException as e:
            print(f"  {c}: {e} (skipped; rerun to retry)")
            continue
        unparsed_all.update(unparsed)
        courses.setdefault(c, {}).update(details)
        if i % 50 == 0 or i == len(todo):
            print(f"  {i}/{len(todo)}")

    apply_sections(courses, by_course, tcode)
    for entry in courses.values():
        if "description" in entry:
            entry.update(catalog_prereqs(entry["description"], set(subjects)))

    terms = {**store.get("terms", {}), tcode: {"desc": term["description"], "fetched_at": fetched}}
    course_path.write_text(json.dumps({
        "updated_at": fetched, "source": f"{BASE}/classSearch/classSearch",
        "terms": dict(sorted(terms.items())),
        "courses": dict(sorted(courses.items())),
    }, indent=0, separators=(",", ":")))
    print(f"wrote {course_path.relative_to(ROOT)}: {len(courses)} courses, "
          f"{sum('prereqs' in v for v in courses.values())} with details, "
          f"{course_path.stat().st_size / 1e6:.1f} MB")
    if unparsed_all:
        print("unparsed prerequisite lines (check parse_prereqs):")
        for line, n in unparsed_all.most_common(15):
            print(f"  {n:4}  {line}")


if __name__ == "__main__":
    main()
