"""Verify every key in .env works before building anything on top of it.

Usage (from repo root):  python ingest/check_env.py
"""

import os
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

results = []


def check(name, fn):
    try:
        msg = fn()
        results.append((True, name, msg))
    except Exception as e:  # noqa: BLE001 - report any failure
        results.append((False, name, str(e)))


def need(var):
    val = os.getenv(var, "").strip()
    if not val:
        raise RuntimeError(f"{var} is empty")
    return val


def groq():
    key, base = need("GROQ_API_KEY"), need("LLM_BASE_URL")
    r = requests.get(f"{base}/models", headers={"Authorization": f"Bearer {key}"}, timeout=15)
    r.raise_for_status()
    ids = {m["id"] for m in r.json()["data"]}
    missing = [m for m in (need("LLM_MODEL"), need("STT_MODEL")) if m not in ids]
    if missing:
        raise RuntimeError(f"key works, but model(s) not available: {missing}")
    return f"key ok, {os.getenv('LLM_MODEL')} + {os.getenv('STT_MODEL')} available"


def gemini():
    key, model = need("GEMINI_API_KEY"), need("JUDGE_MODEL")
    r = requests.get(
        "https://generativelanguage.googleapis.com/v1beta/models",
        headers={"x-goog-api-key": key},
        params={"pageSize": 1000},
        timeout=15,
    )
    r.raise_for_status()
    names = {m["name"].removeprefix("models/") for m in r.json().get("models", [])}
    if model not in names:
        flash = sorted(n for n in names if "flash" in n)
        raise RuntimeError(f"key works, but {model} not found. Flash models: {flash}")
    return f"key ok, {model} available"


def pinecone_check():
    from pinecone import Pinecone

    pc = Pinecone(api_key=need("PINECONE_API_KEY"))
    names = [i["name"] for i in pc.list_indexes()]
    index = need("PINECONE_INDEX")
    if index not in names:
        return f"key ok, index '{index}' not created yet (run ingest/create_index.py). Existing: {names}"
    return f"key ok, index '{index}' exists"


def supabase():
    url, key = need("SUPABASE_URL").rstrip("/"), need("SUPABASE_ANON_KEY")
    need("SUPABASE_SERVICE_ROLE_KEY")
    r = requests.get(
        f"{url}/rest/v1/chat_sessions",
        params={"select": "id", "limit": 1},
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
        timeout=15,
    )
    if r.status_code == 200:
        return "keys ok, chat_sessions table exists"
    if r.status_code == 404 or "PGRST205" in r.text:
        return "key ok, but tables missing (run supabase/migrations/0001_chat_history.sql)"
    raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")


def frontend_vars():
    need("VITE_SUPABASE_URL")
    need("VITE_SUPABASE_ANON_KEY")
    return "set"


check("Groq (chat + whisper)", groq)
check("Gemini (eval judge)", gemini)
check("Pinecone", pinecone_check)
check("Supabase", supabase)
check("Frontend VITE_ vars", frontend_vars)

for ok, name, msg in results:
    print(f"{'PASS' if ok else 'FAIL'}  {name}: {msg}")

sys.exit(0 if all(ok for ok, *_ in results) else 1)
