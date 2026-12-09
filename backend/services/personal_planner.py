"""Proactive MOiE Personal Goal-to-Task Planner & Resource Blueprints.

Given any personal goal title (e.g. "Build a skincare routine", "Develop gaming skill",
"Build a healthy routine including food", "Learn guitar", "Master Python"), provides:
- Recommended courses / learning resources
- Recommended products / tools / gear
- Clear milestone goals to achieve
- 4 concrete, categorized daily/weekly tasks linked directly to the goal (`goal_id`)
"""

from __future__ import annotations

import json
import os
import re
from datetime import date, timedelta
from typing import Any, Dict, List, Optional
from uuid import UUID

import httpx
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.models.growth import MoieGoal, MoiePersonalTask

# Concrete domain-aware blueprints (courses, products/gear, milestone goals, and starter tasks)
_DOMAIN_BLUEPRINTS: List[Dict[str, Any]] = [
    {
        "keywords": ("skincare", "skin care", "skin", "acne", "glow", "face", "sunscreen", "cleanser", "moisturizer", "dermat"),
        "category": "Skincare & Wellness",
        "courses": [
            "Cosmetic Science & Skincare Fundamentals (Coursera / Alison — covers skin barrier, pH & active ingredients)",
            "Lab Muffin Beauty Science & Dr. Dray Skincare 101 Playlist (YouTube — dermatologist-backed routine building)",
            "Ingredient Decoding Guide (INCIdecoder.com — learn to check comedogenic & irritant ingredients)",
        ],
        "products": [
            "Gentle pH-balanced Cleanser (e.g., CeraVe Foaming/Hydrating Cleanser or Cetaphil Gentle Skin Cleanser)",
            "Targeted Serum: Niacinamide 5% (oil control & pores) or Hyaluronic Acid (hydration)",
            "Barrier Moisturizer with Ceramides (e.g., CeraVe Moisturizing Lotion or Neutrogena Hydro Boost)",
            "Broad-Spectrum Sunscreen SPF 50 PA++++ (daily morning essential, non-comedogenic)",
            "Optional 1-2x/week Exfoliant: 2% Salicylic Acid (BHA) for clogged pores or Lactic Acid (AHA) for dullness",
        ],
        "goals": [
            "Lock in a consistent 3-step AM & PM core routine (Cleanse -> Moisturize -> SPF) for 14 straight days",
            "Identify your exact skin type & build a non-irritating ingredient list within Week 1",
            "Introduce 1 targeted active safely via patch-testing and track skin clarity over 30 days",
        ],
        "tasks": [
            {"title": "Follow AM Skincare: gentle cleanser + moisturizer + broad-spectrum SPF 50", "category": "Skincare", "offset_days": 0},
            {"title": "Follow PM Skincare: cleanse + hydrating serum + ceramide barrier moisturizer", "category": "Skincare", "offset_days": 0},
            {"title": "Take a 20-min Skincare Basics lesson on skin types, barrier care & active ingredients", "category": "Course", "offset_days": 1},
            {"title": "Audit or pick your 4 core products (cleanser, serum, moisturizer, SPF) & patch-test new actives", "category": "Products", "offset_days": 2},
        ],
    },
    {
        "keywords": ("gaming", "game", "esports", "valorant", "cs2", "csgo", "fps", "aim", "league", "dota", "apex", "fortnite", "bgmi", "pubg", "fifa", "rank", "competitive"),
        "category": "Gaming & Esports",
        "courses": [
            "Aim Lab / KovaaK's Voltaic Fundamentals Course (structured daily aim mechanics & mouse control)",
            "Skill Capped / ProGuides / Metafy Role & Map Control Mastery (positioning, game sense & decision-making)",
            "Self-VoD Review Masterclass (YouTube / Esports coaching guides on spotting avoidable deaths & timing errors)",
        ],
        "products": [
            "Aim Trainer Software: Aim Lab (free on Steam) or KovaaK's for structured flicking & tracking drills",
            "Lightweight Gaming Mouse (e.g., Logitech G Pro X Superlight / Razer Viper) + Large Control Mousepad",
            "144Hz+ Low-Latency Gaming Monitor & tuned sensitivity (consistent DPI/eDPI)",
            "Low-Latency Headset for directional footsteps & audio cues + Replay Recorder (Outplayed / Insights.gg)",
        ],
        "goals": [
            "Complete a 15-minute aim warm-up before ranked sessions for 14 consecutive days",
            "Cut avoidable positioning deaths by 25% using 2 weekly VoD reviews",
            "Climb 1-2 competitive rank tiers within 30 days by mastering 2 core characters/roles",
        ],
        "tasks": [
            {"title": "Run a 15-min Aim Lab / KovaaK's warm-up (tracking + flicking drills) before playing", "category": "Gaming", "offset_days": 0},
            {"title": "Calibrate mouse DPI/eDPI, crosshair, keybinds & audio settings for consistent muscle memory", "category": "Gear Setup", "offset_days": 0},
            {"title": "Complete 1 ProGuides / Skill Capped lesson on positioning, crosshair placement & map control", "category": "Course", "offset_days": 1},
            {"title": "Record & review 1 ranked match VoD — list top 3 mistakes and focus on fixing 1 next game", "category": "Practice", "offset_days": 2},
        ],
    },
    {
        "keywords": ("food", "diet", "eat", "meal", "nutrition", "healthy routine", "health", "weight"),
        "category": "Health & Nutrition",
        "courses": [
            "Stanford Introduction to Food & Health (Coursera — practical nutrition & balanced meal design)",
            "Healthy Meal Prep Basics (YouTube / Udemy — quick 30-min weekly batch cooking)",
        ],
        "products": [
            "Glass Meal-Prep Containers (portion-friendly, microwave safe) & a Digital Kitchen Scale",
            "1L Insulated Water Bottle with time markers to hit daily hydration effortlessly",
            "Whole-food pantry staples: rolled oats, Greek yogurt, mixed nuts, olive oil, lean protein & greens",
        ],
        "goals": [
            "Hit 3 balanced protein + fiber meals per day for 14 days without skipping breakfast",
            "Drink 2.5L of water daily and swap processed snacks for whole-food snacks",
            "Prep at least 4 weekday lunches ahead of time every Sunday",
        ],
        "tasks": [
            {"title": "Plan 3 balanced meals (protein + veggies + whole grains) for tomorrow", "category": "Nutrition", "offset_days": 0},
            {"title": "Drink 2.5L of water across morning, afternoon & evening", "category": "Health", "offset_days": 0},
            {"title": "Watch a 20-min Nutrition & Balanced Plate fundamentals lesson", "category": "Course", "offset_days": 1},
            {"title": "Stock & prep healthy grab-and-go snacks (fruit, nuts, yogurt) in portion containers", "category": "Products", "offset_days": 1},
        ],
    },
    {
        "keywords": ("workout", "gym", "fitness", "run", "exercise", "yoga", "walk", "strength", "5k", "muscle"),
        "category": "Fitness",
        "courses": [
            "Science of Exercise (Coursera — University of Colorado) or Jeff Nippard / Athlean-X Form Fundamentals",
            "Couch to 5K (C25K) or Beginner Strength 3-Day Split Program",
        ],
        "products": [
            "Supportive Running/Training Shoes suited to your arch + Non-slip Yoga/Exercise Mat",
            "Resistance Bands Set or Adjustable Dumbbells for home mobility & strength sessions",
            "Fitness Tracker / Step Counter app (Strava, Nike Run Club, or smartwatch) + Foam Roller",
        ],
        "goals": [
            "Complete 3 structured 30-minute workouts per week for 4 weeks",
            "Average 7,500+ daily steps and track progressive overload each week",
            "Improve mobility and recovery with 10-minute post-workout stretches",
        ],
        "tasks": [
            {"title": "Complete a 25-minute mobility warm-up + core/strength workout session", "category": "Fitness", "offset_days": 0},
            {"title": "Hit 7,500+ steps today and log your pace in a fitness tracker app", "category": "Fitness", "offset_days": 0},
            {"title": "Watch a 15-min proper exercise form & injury-prevention guide", "category": "Course", "offset_days": 1},
            {"title": "Set up workout gear (shoes, mat/bands, water bottle) & block 3 sessions this week", "category": "Products", "offset_days": 1},
        ],
    },
    {
        "keywords": ("sleep", "rest", "morning", "wake", "routine", "productivity", "focus"),
        "category": "Focus & Productivity",
        "courses": [
            "Learning How to Learn (Coursera — focus, Pomodoro & memory techniques)",
            "Andrew Huberman Sleep & Morning Light Toolkit (science-backed circadian rhythm habits)",
        ],
        "products": [
            "Blue-light blocking glasses or warm bedside lamp for evening wind-down",
            "Dedicated alarm clock (keeps phone outside the bedroom) & simple daily planner notebook",
            "Focus timer app (Forest / Pomofocus) + noise-cancelling headphones for deep work",
        ],
        "goals": [
            "Maintain a consistent sleep & wake window (+/- 30 min) for 14 straight nights",
            "Complete 2 distraction-free Pomodoro focus blocks every morning",
            "Achieve a 45-minute screen-free wind-down before bedtime",
        ],
        "tasks": [
            {"title": "Set a screen-free wind-down alarm 45 minutes before bedtime", "category": "Focus", "offset_days": 0},
            {"title": "Write down your top 3 priorities in a 5-minute morning check-in", "category": "Focus", "offset_days": 1},
            {"title": "Complete one 20-min lesson from 'Learning How to Learn' on deep focus habits", "category": "Course", "offset_days": 1},
            {"title": "Set up a phone-free sleep/work station (warm lamp, timer app, bedside alarm)", "category": "Products", "offset_days": 2},
        ],
    },
    {
        "keywords": ("read", "book", "journal", "write", "mindful", "meditat", "stress", "calm"),
        "category": "Mindfulness",
        "courses": [
            "The Science of Well-Being (Yale / Coursera) — evidence-based habit & calm practices",
            "Headspace / Waking Up Introductory Mindfulness Course (10-min daily guided audio)",
        ],
        "products": [
            "Dot-grid or guided reflection journal + smooth gel pen for daily 5-min entries",
            "E-reader (Kindle) or physical reading lamp for distraction-free reading before bed",
            "Guided meditation app (Insight Timer — free, or Headspace/Calm)",
        ],
        "goals": [
            "Read or journal for 15 uninterrupted minutes every day for 21 days",
            "Finish 1 full personal-growth book this month and capture 5 key takeaways",
            "Practice a 5-minute midday breathing reset on workdays",
        ],
        "tasks": [
            {"title": "Spend 15 minutes reading or journaling right after morning coffee/tea", "category": "Mindfulness", "offset_days": 0},
            {"title": "Do a 5-minute guided breathing reset mid-afternoon using Insight Timer/Headspace", "category": "Mindfulness", "offset_days": 1},
            {"title": "Watch 1 short module from Yale's Science of Well-Being course", "category": "Course", "offset_days": 1},
            {"title": "Set up your reading/journaling kit (book + notebook + pen) on your nightstand", "category": "Products", "offset_days": 2},
        ],
    },
    {
        "keywords": ("learn", "study", "code", "python", "javascript", "english", "speak", "guitar", "music", "skill", "course", "photo", "cook", "draw"),
        "category": "Learning",
        "courses": [
            "Structured Beginner-to-Intermediate Track (Coursera / Udemy / freeCodeCamp / JustinGuitar depending on skill)",
            "Project-Based Practice Series on YouTube (follow along and build/perform 1 mini-project per week)",
        ],
        "products": [
            "Dedicated practice tool/starter kit for your craft (e.g., IDE/notebook, tuner/instrument, or starter gear)",
            "Spaced-repetition & note app (Anki / Notion) to lock in core concepts and track drills",
            "20-minute daily timer + progress log to record weekly before/after milestones",
        ],
        "goals": [
            "Practice hands-on fundamentals for 20 focused minutes daily for 14 days",
            "Complete Module 1 of your chosen course within 2 weeks",
            "Finish and share/review 1 tangible mini-project or performance by Day 30",
        ],
        "tasks": [
            {"title": "Enroll in 1 structured beginner course & complete the first 20-min lesson", "category": "Course", "offset_days": 0},
            {"title": "Set up your core practice tools/kit and organize a clean practice space", "category": "Products", "offset_days": 0},
            {"title": "Run a 20-minute hands-on practice drill & note 3 key takeaways", "category": "Learning", "offset_days": 1},
            {"title": "Build or perform one small mini-exercise without looking at notes", "category": "Practice", "offset_days": 3},
        ],
    },
]


def get_personal_blueprint(topic: str) -> Dict[str, Any]:
    """Return a rich structured blueprint (category, courses, products, goals, tasks) for any personal topic."""
    lower = (topic or "").lower()
    for bp in _DOMAIN_BLUEPRINTS:
        if any(kw in lower for kw in bp["keywords"]):
            return bp
    clean = (topic or "your personal goal").strip().rstrip(".")
    short = clean[:60]
    return {
        "category": "Self Growth",
        "courses": [
            f"Structured Beginner Course on '{short}' (Coursera, Udemy, or Skillshare — pick a highest-rated 4-6 hr track)",
            f"Top Practitioner YouTube Series & Fundamentals Guide for '{short}'",
        ],
        "products": [
            f"Starter essentials / core tools needed to practice '{short}' consistently without friction",
            "Simple habit tracker or Notion/notebook log to record daily 15-min sessions & wins",
        ],
        "goals": [
            f"Complete a 15-20 minute daily action session on '{short}' for 14 consecutive days",
            f"Finish Module 1 of a structured course and build your starter toolkit in Week 1",
            f"Reach your first tangible 30-day milestone on '{short}'",
        ],
        "tasks": [
            {"title": f"Pick & start a beginner course/guide for: {short}", "category": "Course", "offset_days": 0},
            {"title": f"Gather the essential products/tools needed for: {short}", "category": "Products", "offset_days": 0},
            {"title": f"Spend 20 focused minutes practicing the core step of: {short}", "category": "Action", "offset_days": 1},
            {"title": f"Review Week 1 progress and level up one habit for: {short}", "category": "Reflection", "offset_days": 4},
        ],
    }


def _pick_blueprint_tasks(goal_title: str) -> List[Dict[str, Any]]:
    return list(get_personal_blueprint(goal_title)["tasks"])


def _try_ollama_tasks(goal_title: str) -> Optional[List[Dict[str, Any]]]:
    if os.environ.get("MOIE_DISABLE_OLLAMA", "").lower() in ("1", "true", "yes"):
        return None
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return None
    settings = get_settings()
    prompt = (
        f'Generate exactly 4 concrete, specific, bite-sized daily tasks to help a user reach this personal goal: "{goal_title}".\n'
        "Include a mix of: (1) an actionable daily routine/practice task, (2) a specific course/lesson to take, "
        "(3) a product/tool/gear setup task, and (4) a progress tracking or review task.\n"
        'Return ONLY a valid JSON array of objects with keys "title" (max 95 chars, specific action verb + duration/target), '
        '"category" (1-2 words like Skincare, Gaming, Course, Products, Nutrition, Fitness, Learning, Focus, Habit), and "offset_days" (0, 1, 2, or 3).\n'
        "No markdown fences, no extra explanation — JSON array only."
    )
    try:
        with httpx.Client(timeout=20.0) as client:
            resp = client.post(
                f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat",
                json={
                    "model": settings.OLLAMA_CHAT_MODEL,
                    "keep_alive": "30m",
                    "messages": [{"role": "user", "content": prompt}],
                    "stream": False,
                    "options": {"temperature": 0.4, "num_predict": 320},
                },
            )
        if resp.status_code != 200:
            return None
        raw = (resp.json().get("message") or {}).get("content", "").strip()
        match = re.search(r"\[[\s\S]*\]", raw)
        if not match:
            return None
        parsed = json.loads(match.group(0))
        if not isinstance(parsed, list):
            return None
        cleaned: List[Dict[str, Any]] = []
        for item in parsed[:4]:
            if isinstance(item, dict) and item.get("title") and len(str(item["title"]).strip()) >= 8:
                cleaned.append(
                    {
                        "title": str(item["title"]).strip()[:140],
                        "category": str(item.get("category") or "Habit").strip()[:40],
                        "offset_days": max(0, min(7, int(item.get("offset_days", 0) or 0))),
                    }
                )
        return cleaned if len(cleaned) >= 2 else None
    except Exception:
        return None


def assign_tasks_for_personal_goal(
    db: Session,
    user_id: UUID,
    goal: MoieGoal,
    use_llm: bool = True,
) -> List[MoiePersonalTask]:
    """Generate and persist 3-4 concrete MOiE-assigned tasks linked to `goal`."""
    # Prefer curated domain blueprint when a known domain matches (skincare, gaming, nutrition, fitness, etc.)
    # so tasks are consistently high-signal and cover routine + course + products + practice.
    lower = (goal.title or "").lower()
    matched_domain = any(
        any(kw in lower for kw in bp["keywords"]) for bp in _DOMAIN_BLUEPRINTS
    )
    if matched_domain:
        specs = _pick_blueprint_tasks(goal.title)
    else:
        specs = (_try_ollama_tasks(goal.title) if use_llm else None) or _pick_blueprint_tasks(goal.title)

    existing_titles = {
        t.title.lower()
        for t in db.query(MoiePersonalTask)
        .filter(
            MoiePersonalTask.user_id == user_id,
            MoiePersonalTask.goal_id == goal.id,
            MoiePersonalTask.scope == "personal",
        )
        .all()
    }

    today = date.today()
    created: List[MoiePersonalTask] = []
    for spec in specs:
        title = spec["title"].strip()
        if title.lower() in existing_titles:
            continue
        task = MoiePersonalTask(
            user_id=user_id,
            goal_id=goal.id,
            scope="personal",
            title=title,
            category=spec.get("category", "Habit"),
            source="agent_suggested",
            is_completed=False,
            due_date=today + timedelta(days=int(spec.get("offset_days", 0))),
        )
        db.add(task)
        created.append(task)

    if created:
        db.commit()
        for t in created:
            db.refresh(t)
    return created


def recompute_goal_progress(db: Session, goal_id: Optional[UUID]) -> None:
    """Keep a personal goal's progress_pct automatically in sync with its linked tasks."""
    if not goal_id:
        return
    goal = db.query(MoieGoal).filter(MoieGoal.id == goal_id, MoieGoal.scope == "personal").first()
    if not goal:
        return
    linked = (
        db.query(MoiePersonalTask)
        .filter(MoiePersonalTask.goal_id == goal.id, MoiePersonalTask.scope == "personal")
        .all()
    )
    if not linked:
        return
    done = sum(1 for t in linked if t.is_completed)
    goal.progress_pct = int(round((done / len(linked)) * 100))
    goal.status = "completed" if done == len(linked) else "active"
    db.commit()
