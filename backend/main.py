"""MOiE Mentoring Platform FastAPI entry point (port 8001)."""

from __future__ import annotations

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.config import get_settings
from backend.database import SessionLocal, init_db
from backend.routes import api_router
from backend.services.coe_hub_client import coe_hub_client
from backend.services.itransform_adapter import seed_itransform_catalog
from backend.services.onboarding_service import sync_roster_from_coe_hub
from backend.services.scheduler import start_scheduler, stop_scheduler


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        seed_itransform_catalog(db)
        sync_roster_from_coe_hub(db)
    except Exception:
        pass
    finally:
        db.close()
    start_scheduler()
    yield
    stop_scheduler()


settings = get_settings()

app = FastAPI(
    title="MOiE Mentoring Platform API",
    version="0.2.0",
    description="AI-powered Personal Growth, Career Mentoring & Non-Micromanaging Team Progress Platform integrated with COE Hub and iTransform.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "moie-platform",
        "coe_hub_mode": settings.COE_HUB_MODE,
        "coe_hub_live": coe_hub_client.is_live,
        "itransform_sync_mode": settings.ITRANSFORM_SYNC_MODE,
    }
