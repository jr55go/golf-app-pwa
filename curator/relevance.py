"""Deterministic relevance gate for Keep curator content."""

from __future__ import annotations

import json
import os
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLAN = json.loads((ROOT / "content" / "plan.json").read_text(encoding="utf-8"))
TRIVIA_BANK = json.loads((ROOT / "content" / "trivia.json").read_text(encoding="utf-8"))["questions"]
BLOCKLIST = json.loads((ROOT / "content" / "blocklist.json").read_text(encoding="utf-8"))["terms"]
GOLF_SKILL = {row["title"] for row in PLAN["elements"] if row.get("golfSkill")}


def plan_for(title: str, pillar: str = "") -> dict | None:
    for row in PLAN["elements"]:
        if row["title"] == title and (not pillar or row["pillar"] == pillar):
            return row
    for row in PLAN["elements"]:
        if row["title"] == title:
            return row
    return None


def is_golf_skill(title: str) -> bool:
    return title in GOLF_SKILL


def text_of(item: dict) -> str:
    parts = [
        item.get("question"),
        item.get("category"),
        item.get("title"),
        item.get("explanation"),
        item.get("caption"),
        item.get("artist"),
        item.get("album"),
        " ".join(item.get("choices") or []),
        " ".join(str(tag.get("name") if isinstance(tag, dict) else tag) for tag in (item.get("tags") or [])),
        " ".join(item.get("themes") or []),
    ]
    return " ".join(str(part) for part in parts if part).lower()


def blocked_reason(item: dict) -> str:
    text = f" {text_of(item)} "
    for term in BLOCKLIST:
        if term.lower() in text:
            return f"blocklist:{term.strip()}"
    return ""


def keyword_score(plan: dict | None, item: dict) -> int:
    text = text_of(item)
    return sum(1 for word in (plan or {}).get("keywords") or [] if str(word).lower() in text)


def category_allowed(plan: dict | None, item: dict) -> bool:
    allowed = (plan or {}).get("triviaCategories") or []
    if not allowed:
        return False
    category = str(item.get("category") or "").lower()
    if 21 in allowed and ("sport" in category or "golf" in category):
        return True
    if 17 in allowed and any(word in category for word in ("science", "nature", "body", "nutrition", "hydration", "sleep", "recovery")):
        return True
    return item.get("source") == "Keep"


def nasa_allowed(plan: dict | None, item: dict) -> bool:
    if not plan or "nasa" not in (plan.get("apis") or []):
        return False
    if plan.get("golfSkill") and not plan.get("nasaMode"):
        return False
    title = str(item.get("title") or "").lower()
    mode = plan.get("nasaMode")
    if mode == "weather":
        return any(word in title for word in ("wind", "weather", "storm", "cloud", "hurricane", "atmosphere"))
    if mode == "awe":
        return any(word in title for word in ("earth", "horizon", "perspective", "apollo", "orbit", "blue marble"))
    return False


def image_allowed(plan: dict | None, item: dict) -> bool:
    text = text_of(item)
    if any(word in text for word in ("historic", "vintage", "antique", "engraving", "postcard", "bag tag")):
        return False
    if re.search(r"\b(19\d{2}|1[0-8]\d{2})\b", text):
        return False
    if keyword_score(plan, item) > 0:
        return True
    query = ((plan or {}).get("search") or {}).get("openverse") or ""
    return any(len(word) > 3 and word in text for word in query.split())


def lichess_allowed(plan: dict | None, item: dict) -> bool:
    if not (plan or {}).get("lichess"):
        return False
    rating = int(item.get("rating") or 0)
    return not rating or 800 <= rating <= 2000


def music_allowed(plan: dict | None) -> bool:
    return bool((plan or {}).get("mood")) and "spotify" in ((plan or {}).get("apis") or [])


def score_item(plan: dict | None, item: dict, source: str) -> dict:
    blocked = blocked_reason(item)
    if blocked:
        return {"ok": False, "score": 0, "reason": blocked}
    if not plan:
        return {"ok": False, "score": 0, "reason": "no-plan"}
    if source == "nasa" and not nasa_allowed(plan, item):
        return {"ok": False, "score": 0, "reason": "nasa-not-allowed"}
    if source == "openverse" and not image_allowed(plan, item):
        return {"ok": False, "score": 0, "reason": "image-mismatch"}
    if source == "lichess" and not lichess_allowed(plan, item):
        return {"ok": False, "score": 0, "reason": "lichess-not-allowed"}
    if source in ("spotify", "musicbrainz") and not music_allowed(plan):
        return {"ok": False, "score": 0, "reason": "music-not-allowed"}
    if source == "trivia" and not category_allowed(plan, item):
        return {"ok": False, "score": 0, "reason": "trivia-category"}
    score = keyword_score(plan, item) + (2 if item.get("source") == "Keep" else 0)
    if source == "trivia" and score < 1:
        return {"ok": False, "score": score, "reason": "trivia-keywords"}
    if score < 1 and source not in ("lichess", "spotify"):
        return {"ok": False, "score": score, "reason": "low-score"}
    return {"ok": True, "score": score, "reason": "pass"}


def log_rejection(source: str, element: str, reason: str, title: str) -> None:
    print(f"curator reject source={source} element={element} reason={reason} title={str(title or '')[:80]}", flush=True)


def model_allows(item: dict, plan: dict) -> bool:
    endpoint = os.environ.get("KEEP_MODEL_URL")
    if not endpoint:
        return True
    prompt = (
        f'Is this item clearly about "{plan["title"]}" for the goal "{PLAN["centralGoal"]}"? '
        f"Reply yes or no and one short reason.\n{text_of(item)[:400]}"
    )
    if endpoint.rstrip("/").endswith("11434") or endpoint.endswith("/api/generate"):
        url = endpoint if endpoint.endswith("/api/generate") else endpoint.rstrip("/") + "/api/generate"
        body = json.dumps({"prompt": prompt, "stream": False}).encode()
    else:
        url = endpoint if endpoint.endswith("/chat/completions") else endpoint.rstrip("/") + "/v1/chat/completions"
        body = json.dumps({"messages": [{"role": "user", "content": prompt}], "max_tokens": 40}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=4) as res:
            payload = json.loads(res.read().decode("utf-8"))
        text = str(payload.get("response") or (((payload.get("choices") or [{}])[0].get("message") or {}).get("content") or "")).lower()
        return not text.startswith("no")
    except Exception:
        return True


def authored_activity(plan: dict | None, index: int, kind: str = "") -> dict:
    activities = (plan or {}).get("activities") or []
    matched = [row for row in activities if not kind or row.get("kind") == kind]
    usable = [row for row in activities if row.get("kind") not in ("chess", "music", "science", "image", "trivia")]
    activities = matched or usable or activities
    if not activities:
        title = (plan or {}).get("title") or "Goal"
        return {"kind": "reflection", "caption": f"{title}: take the next committed action.", "prompt": f"What is the next committed action for {title}?", "source": "Keep"}
    return dict(activities[index % len(activities)])


def authored_trivia(plan: dict | None, index: int) -> dict:
    topics = {str(word).lower() for word in (plan or {}).get("keywords") or []}
    title = str((plan or {}).get("title") or "").lower()
    preferred = []
    if "rule" in title:
        preferred.append("rules")
    if "hydrat" in title:
        preferred.append("hydration")
    if "nutrition" in title:
        preferred.append("nutrition")
    if "sleep" in title:
        preferred.append("sleep")
    if "recovery" in title or "mobility" in title:
        preferred.append("recovery")
    if "iq" in title or "strategy" in title or "management" in title:
        preferred.append("strategy")
    matches = [
        row for row in TRIVIA_BANK
        if (("rule" in title and row.get("category") == "Golf rules")
            or ("rule" not in title and preferred and any(topic in preferred for topic in row.get("topics") or []))
            or ("rule" not in title and not preferred and any(topic in topics or topic in title for topic in row.get("topics") or [])))
    ]
    bank = matches or [row for row in TRIVIA_BANK if "golf" in (row.get("topics") or [])]
    return dict(bank[index % len(bank)])


def kind_for_plan(plan: dict | None, index: int) -> str:
    kinds = (plan or {}).get("kinds") or ["reflection"]
    if (plan or {}).get("nasaMode") and "science" in kinds and index % 2 == 0:
        return "science"
    if (plan or {}).get("lichess") and "chess" in kinds and index % 3 == 0:
        return "chess"
    if (plan or {}).get("mood") and "music" in kinds and index % 2 == 1:
        return "music"
    return kinds[index % len(kinds)]
