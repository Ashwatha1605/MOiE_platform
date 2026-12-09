"""SQLAlchemy engine and session factory for the MOiE Platform (`moie_mentor`) DB."""

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from backend.config import get_settings

settings = get_settings()

_connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    _connect_args = {"check_same_thread": False}

engine = create_engine(
    settings.DATABASE_URL,
    pool_pre_ping=True,
    connect_args=_connect_args,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    """FastAPI dependency yielding a scoped DB session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Import all models, create tables, and apply safe additive column upgrades."""
    from sqlalchemy import inspect, text
    from backend import models  # noqa: F401
    Base.metadata.create_all(bind=engine)

    # Safe additive migration for existing moie_threads tables (branching support)
    try:
        insp = inspect(engine)
        if "moie_threads" in insp.get_table_names():
            cols = {c["name"] for c in insp.get_columns("moie_threads")}
            with engine.begin() as conn:
                if "parent_thread_id" not in cols:
                    conn.execute(text("ALTER TABLE moie_threads ADD COLUMN parent_thread_id UUID REFERENCES moie_threads(id) ON DELETE SET NULL"))
                if "branched_from_message_id" not in cols:
                    conn.execute(text("ALTER TABLE moie_threads ADD COLUMN branched_from_message_id UUID"))
    except Exception:
        pass
