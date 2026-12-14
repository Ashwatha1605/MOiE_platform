"""Export all SQLAlchemy models so Base.metadata discovers every table."""

from backend.models.onboarding import (
    MoieProjectSync,
    MoieOnboardingProfile,
    MoieLeadFeedbackCycle,
)
from backend.models.chat import MoieThread, MoieMessage
from backend.models.growth import (
    MoieGoal,
    MoiePersonalTask,
    MoieSkillTrack,
    MoieWeeklyDigest,
    MoieAuditReport,
)
from backend.models.itransform import (
    MoieITransformCatalog,
    MoieITransformEnrollment,
)

__all__ = [
    "MoieProjectSync",
    "MoieOnboardingProfile",
    "MoieLeadFeedbackCycle",
    "MoieThread",
    "MoieMessage",
    "MoieGoal",
    "MoiePersonalTask",
    "MoieSkillTrack",
    "MoieWeeklyDigest",
    "MoieAuditReport",
    "MoieITransformCatalog",
    "MoieITransformEnrollment",
]
