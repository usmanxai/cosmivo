from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event, inspect
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def _build_engine(database_url: str) -> Engine:
    if database_url.startswith("sqlite"):
        if database_url != "sqlite:///:memory:":
            raw_path = database_url.replace("sqlite:///", "", 1)
            db_file = Path(raw_path)
            db_file.parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(
            database_url,
            connect_args={"check_same_thread": False},
            future=True,
        )

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: object, _: object) -> None:
            cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.close()

        return engine

    return create_engine(
        database_url,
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
    from app.db.seed import seed_default_voices

    if engine.dialect.name == "sqlite":
        Base.metadata.create_all(bind=engine)
    else:
        # Respect Supabase SQL migrations in Postgres; initialize missing tables only on blank DBs
        inspector = inspect(engine)
        if not inspector.has_table("workspaces"):
            Base.metadata.create_all(bind=engine)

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
