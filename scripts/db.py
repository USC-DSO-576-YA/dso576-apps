"""Shared DB plumbing for the offline scripts.

Connects to Supabase Postgres directly via DATABASE_URL (SQLAlchemy + psycopg),
consistent with the course stack. Credentials come from scripts/.env or the
repo-root .env (either works; scripts/.env wins for keys set in both).

Every script gets its engine from get_engine() here — nothing else reads
DATABASE_URL — so env loading stays consistent across the pipeline.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

ROOT = Path(__file__).resolve().parent  # scripts/
REPO = ROOT.parent  # repo root (dso576-apps/) — data/ lives here


def get_engine() -> Engine:
    # Accept the env file at either scripts/.env or the repo-level .env.
    load_dotenv(ROOT / ".env")
    load_dotenv(REPO / ".env")
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit(
            "DATABASE_URL is not set. Copy .env.example to .env and fill it in."
        )
    # Force the psycopg (v3) driver regardless of how the URL is written, so a
    # plain postgresql:// connection string from Supabase works out of the box.
    if url.startswith("postgresql+psycopg://"):
        pass
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    elif url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    return create_engine(url, future=True)


def all_slugs(conn) -> list[str]:
    """Every seeded module slug, ordered."""
    from sqlalchemy import text
    return [r[0] for r in conn.execute(text("select slug from modules order by slug"))]
