"""Register all MOiE Platform API routers."""

from fastapi import APIRouter

from backend.routes.auth import router as auth_router
from backend.routes.chat import router as chat_router
from backend.routes.dashboard import router as dashboard_router
from backend.routes.itransform import router as itransform_router
from backend.routes.onboarding import router as onboarding_router
from backend.routes.personal import router as personal_router
from backend.routes.teams import router as teams_router
from backend.routes.webhooks import router as webhooks_router

api_router = APIRouter(prefix="/api")

api_router.include_router(auth_router, tags=["auth"])
api_router.include_router(chat_router, tags=["chat"])
api_router.include_router(webhooks_router, tags=["webhooks"])
api_router.include_router(onboarding_router, tags=["onboarding"])
api_router.include_router(teams_router, tags=["teams"])
api_router.include_router(personal_router, tags=["personal"])
api_router.include_router(dashboard_router, tags=["dashboard"])
api_router.include_router(itransform_router, tags=["itransform"])
