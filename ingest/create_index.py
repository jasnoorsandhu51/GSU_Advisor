"""Create the Pinecone index with integrated embeddings (Pinecone embeds the text for us).

Usage (from repo root):  python ingest/create_index.py
Safe to re-run: does nothing if the index already exists.
"""

import os
from pathlib import Path

from dotenv import load_dotenv
from pinecone import Pinecone

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

EMBED_MODEL = "llama-text-embed-v2"
TEXT_FIELD = "chunk_text"  # records we upsert must put the chunk text in this field

pc = Pinecone(api_key=os.environ["PINECONE_API_KEY"])
name = os.environ.get("PINECONE_INDEX", "gsu-advisor")

if pc.has_index(name):
    print(f"Index '{name}' already exists.")
else:
    pc.create_index_for_model(
        name=name,
        cloud="aws",
        region="us-east-1",  # the region available on the free Starter plan
        embed={"model": EMBED_MODEL, "field_map": {"text": TEXT_FIELD}},
    )
    print(f"Created index '{name}' (model={EMBED_MODEL}, text field='{TEXT_FIELD}').")

print(pc.describe_index(name))
