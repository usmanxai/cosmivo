from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def _normalize_database_url(database_url: str) -> str:
    url = database_url.strip().strip('"').strip("'")
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    elif os.getenv("VERCEL") and url.startswith("sqlite") and url != "sqlite:///:memory:":
        raw_path = url.replace("sqlite:///", "", 1)
        if not raw_path.startswith("/tmp/"):
            return "sqlite:////tmp/cosmivo_dev.db"
    return url


def _build_engine(database_url: str) -> Engine:
    normalized = _normalize_database_url(database_url)
    if normalized.startswith("sqlite"):
        if normalized != "sqlite:///:memory:":
            raw_path = normalized.replace("sqlite:///", "", 1)
            db_file = Path(raw_path)
            db_file.parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(
            normalized,
            connect_args={"check_same_thread": False, "timeout": 15},
            future=True,
        )

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: object, _: object) -> None:
            cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.close()

        return engine

    connect_args: dict[str, object] = {}
    if normalized.startswith("postgresql+psycopg"):
        # Disable server-side prepared statements so Supabase/PgBouncer transaction poolers work cleanly.
        connect_args["prepare_threshold"] = None

    return create_engine(
        normalized,
        connect_args=connect_args,
        pool_pre_ping=True,
        future=True,
    )


_settings = get_settings()
engine = _build_engine(_settings.cosmivo_database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

_initialized = False


def reconfigure_database(database_url: str) -> None:
    """Allow test suites to bind an isolated temporary database cleanly."""
    global engine, SessionLocal, _initialized
    engine.dispose()
    engine = _build_engine(database_url)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    _initialized = False


def init_db() -> None:
    global _initialized
    import app.db.models  # noqa: F401
    from app.db.models import DemoRequest
    from app.db.seed import seed_default_voices

    if engine.dialect.name == "sqlite":
        Base.metadata.create_all(bind=engine)
    else:
        # Respect Supabase SQL migrations in Postgres; initialize missing tables only on blank DBs
        inspector = inspect(engine)
        if not inspector.has_table("workspaces"):
            try:
                with engine.begin() as conn:
                    conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            except SQLAlchemyError:
                pass
            Base.metadata.create_all(bind=engine)
        elif not inspector.has_table("demo_requests"):
            Base.metadata.tables[DemoRequest.__tablename__].create(bind=engine, checkfirst=True)

    with SessionLocal() as db:
        seed_default_voices(db)
    _initialized = True


def get_db() -> Generator[Session, None, None]:
    if not _initialized:
        init_db()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
