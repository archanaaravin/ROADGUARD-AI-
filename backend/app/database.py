"""SQLAlchemy engine/session and schema management.

Schema strategy: the tables are created from the ORM models on start-up, and a one-row
`schema_version` table records the version. When a model changes, bump SCHEMA_VERSION and add
a step to MIGRATIONS (plain SQL), which runs once on the next start. This keeps SQLite simple
for a student team; switching to Alembic + PostgreSQL later only needs RG_DATABASE_URL.
"""
from __future__ import annotations

import logging

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

log = logging.getLogger("roadguard.db")
SCHEMA_VERSION = 1
MIGRATIONS: dict[int, list[str]] = {
    # 2: ["ALTER TABLE events ADD COLUMN example TEXT"],
}

engine = create_engine(settings.db_url, connect_args={"check_same_thread": False} if settings.db_url.startswith("sqlite") else {},
                       pool_pre_ping=True)

if settings.db_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def init_db() -> None:
    from . import models  # noqa: F401  (register tables)

    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)"))
        row = conn.execute(text("SELECT version FROM schema_version")).first()
        if row is None:
            conn.execute(text("INSERT INTO schema_version (version) VALUES (:v)"), {"v": SCHEMA_VERSION})
            return
        current = row[0]
        for v in range(current + 1, SCHEMA_VERSION + 1):
            for stmt in MIGRATIONS.get(v, []):
                log.info("migration %s: %s", v, stmt)
                conn.execute(text(stmt))
            conn.execute(text("UPDATE schema_version SET version = :v"), {"v": v})


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
