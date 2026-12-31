#!/usr/bin/env python3
"""Daily Harada curator for Keep.

Reads the goal map, priorities, and history from the shared SQLite store,
fetches existing API content, matches it to outstanding goals, and writes
the day's feed. It does not listen on a port, train models, or generate
images or video. A local model is used only when KEEP_MODEL_URL is set.
"""

from __future__ import annotations

import html
import json
import os
import re
import sqlite3
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from relevance import (
    authored_activity,
    authored_trivia,
    kind_for_plan,
    log_rejection,
    model_allows,
    music_allowed,
    nasa_allowed,
    plan_for,
    score_item,
)

UA = "KeepHarada/1.0 (personal development PWA)"
STARTED = time.monotonic()
MAX_SECONDS = float(os.environ.get("KEEP_CURATOR_MAX_SECONDS") or 120)


def remaining() -> float:
    return MAX_SECONDS - (time.monotonic() - STARTED)


def timed_out() -> bool:
    return remaining() <= 0


def sleep_capped(seconds: float) -> None:
    left = remaining()
    if left <= 0 or seconds <= 0:
        return
    time.sleep(min(seconds, left))

FALLBACK = {
    "trivia": [
        {"question": "In golf, what is the maximum number of clubs allowed in the bag?", "choices": ["12", "14", "16", "18"], "answer": "14", "category": "Golf rules", "source": "Keep"},
        {"question": "A standard golf hole has a diameter of how many inches?", "choices": ["3.5", "4.25", "4.5", "5"], "answer": "4.25", "category": "Golf rules", "source": "Keep"},
    ],
    "chess": [{"id": "fallback", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "rating": 1200, "themes": ["mate", "backRank"], "solution": ["e1e8"], "source": "Keep", "url": "https://open.spotify.com"}],
    "science": [{"title": "Look up, then come back to the next shot", "explanation": "A short look at a real sky image is enough. Then return to the next committed action.", "imageUrl": "", "source": "Keep", "url": "https://open.spotify.com"}],
    "images": {"day": "", "byElement": {}},
    "music": [],
}


def env_url(name: str, default: str) -> str:
    return os.environ.get(name) or default


def get_json(url: str, headers: dict | None = None, data: bytes | None = None):
    last_error = None
    for attempt in range(3):
        if timed_out():
            raise TimeoutError("curator runtime cap reached")
        timeout = max(0.5, min(8.0, remaining()))
        req = urllib.request.Request(url, data=data, headers={"Accept": "application/json", "User-Agent": UA, **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            last_error = err
            if err.code in (429, 503):
                retry_after = err.headers.get("Retry-After") if err.headers else None
                try:
                    retry_seconds = float(retry_after) if retry_after else 0
                except ValueError:
                    retry_seconds = 0
                if retry_seconds > 30 or attempt == 2 or timed_out():
                    raise
                wait = min(retry_seconds, 4) if retry_seconds else 0.6 * (attempt + 1)
                sleep_capped(wait)
                continue
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last_error = err
            if attempt == 2 or timed_out():
                raise
            sleep_capped(0.4 * (attempt + 1))
    raise last_error


def strip_html(value: str) -> str:
    text = re.sub(r"<[^>]+>", " ", value or "")
    return html.unescape(re.sub(r"\s+", " ", text)).strip()


def tokens(text: str) -> set[str]:
    return {part for part in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(part) > 2}


def score_text(goal: str, text: str) -> int:
    return len(tokens(goal) & tokens(text))


def is_curiosity(goal: str) -> bool:
    return bool(re.search(r"environmental assessment|performance analysis", goal or "", re.I))


def kind_for(goal: str, index: int) -> str:
    return kind_for_plan(plan_for(goal), index)


def pick_best(items: list, goal: str, fields: tuple[str, ...], index: int):
    if not items:
        return None
    ranked = sorted(
        enumerate(items),
        key=lambda pair: (-score_text(goal, " ".join(str(pair[1].get(field) or "") for field in fields)), pair[0]),
    )
    best_score = score_text(goal, " ".join(str(ranked[0][1].get(field) or "") for field in fields))
    if best_score:
        return ranked[0][1]
    return items[index % len(items)]


def spotify_token() -> str:
    direct = os.environ.get("SPOTIFY_ACCESS_TOKEN") or ""
    configured = os.environ.get("SPOTIFY_API_KEY") or ""
    if direct:
        return direct
    if configured and not configured.startswith("spak_"):
        return configured
    client_id = os.environ.get("SPOTIFY_CLIENT_ID") or ""
    client_secret = os.environ.get("SPOTIFY_CLIENT_SECRET") or ""
    if not client_id or not client_secret:
        return ""
    import base64

    body = urllib.parse.urlencode({"grant_type": "client_credentials"}).encode()
    auth = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    try:
        data = get_json(
            env_url("KEEP_SPOTIFY_TOKEN_URL", "https://accounts.spotify.com/api/token"),
            {"Authorization": f"Basic {auth}", "Content-Type": "application/x-www-form-urlencoded"},
            body,
        )
        return data.get("access_token") or ""
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
        return ""



def spotify_url_from_uri(uri: str) -> str:
    match = re.match(r"spotify:(track|album|playlist):([A-Za-z0-9]+)$", uri or "")
    return f"https://open.spotify.com/{match.group(1)}/{match.group(2)}" if match else ""


def uri_from_spotify_url(url: str) -> str:
    match = re.search(r"open\.spotify\.com/(track|album|playlist)/([A-Za-z0-9]+)", url or "")
    return f"spotify:{match.group(1)}:{match.group(2)}" if match else ""


def spotify_oembed(url: str):
    if not url:
        return None
    endpoint = env_url("KEEP_SPOTIFY_OEMBED_URL", "https://open.spotify.com/oembed")
    try:
        return get_json(endpoint + ("&" if "?" in endpoint else "?") + "url=" + urllib.parse.quote(url))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
        return None


SPOTIFY_TRACKS = {}

def maybe_local_model(prompt: str) -> str | None:
    endpoint = os.environ.get("KEEP_MODEL_URL")
    if not endpoint:
        return None
    if endpoint.rstrip("/").endswith("11434") or endpoint.endswith("/api/generate"):
        url = endpoint if endpoint.endswith("/api/generate") else endpoint.rstrip("/") + "/api/generate"
        body = json.dumps({"prompt": prompt, "stream": False}).encode()
    else:
        url = endpoint if endpoint.endswith("/chat/completions") else endpoint.rstrip("/") + "/v1/chat/completions"
        body = json.dumps({"messages": [{"role": "user", "content": prompt}], "max_tokens": 120}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json", "User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=max(0.5, min(8.0, remaining() or 0.5))) as res:
            payload = json.loads(res.read().decode("utf-8"))
        return payload.get("response") or (((payload.get("choices") or [{}])[0].get("message") or {}).get("content"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, IndexError):
        return None


def cache_put(db: sqlite3.Connection, key: str, payload) -> None:
    db.execute(
        """
        INSERT INTO content_cache (key, fetched_at, payload) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET fetched_at = excluded.fetched_at, payload = excluded.payload
        """,
        (key, datetime.now(timezone.utc).isoformat(), json.dumps(payload)),
    )


def cache_get(db: sqlite3.Connection, key: str):
    row = db.execute("SELECT payload FROM content_cache WHERE key = ?", (key,)).fetchone()
    return json.loads(row[0]) if row else None


def ensure_tables(db: sqlite3.Connection) -> None:
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS content_cache (
          key TEXT PRIMARY KEY,
          fetched_at TEXT NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS feed_days (
          date TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          refresh_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS feed_cards (
          id INTEGER PRIMARY KEY,
          date TEXT NOT NULL,
          element_id INTEGER NOT NULL,
          position INTEGER NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL,
          action_id INTEGER,
          completed_at TEXT
        );
        """
    )


def local_now() -> datetime:
    tz_name = os.environ.get("TZ") or "America/Phoenix"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("America/Phoenix")
    override = os.environ.get("KEEP_NOW")
    if override:
        return datetime.fromisoformat(override.replace("Z", "+00:00")).astimezone(tz)
    return datetime.now(tz)


def target_date(now: datetime) -> str:
    # Shortly before midnight, prepare the next local day. Otherwise fill today if needed.
    if now.hour == 23 and now.minute >= 40:
        return (now.date() + timedelta(days=1)).isoformat()
    return now.date().isoformat()


def cache_fresh(db: sqlite3.Connection, key: str) -> bool:
    row = db.execute("SELECT fetched_at FROM content_cache WHERE key = ?", (key,)).fetchone()
    if not row:
        return False
    try:
        fetched = datetime.fromisoformat(row[0].replace("Z", "+00:00"))
    except ValueError:
        return False
    return fetched.astimezone(local_now().tzinfo).date() == local_now().date()


def refresh_spotify_artwork() -> list:
    path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "content", "spotify.json")
    with open(path, encoding="utf-8") as handle:
        library = json.load(handle)
    rows = []
    for item in (library.get("tracks") or []) + list((library.get("episodes") or {}).values()):
        url = item.get("url")
        if not url or timed_out():
            continue
        meta = spotify_oembed(url)
        if not meta:
            print(f"curator reject source=spotify reason=oembed-failed title={item.get('title')}", flush=True)
            continue
        rows.append({**item, "title": meta.get("title") or item.get("title"), "artwork": meta.get("thumbnail_url") or item.get("artwork") or ""})
    return rows


def load_content(db: sqlite3.Connection) -> dict:
    if os.environ.get("KEEP_CURATOR_OFFLINE") == "1":
        return {"music": cache_get(db, "music") or []}
    cached = cache_get(db, "music")
    if cached and cache_fresh(db, "music"):
        return {"music": cached}
    try:
        payload = refresh_spotify_artwork()
        if payload:
            cache_put(db, "music", payload)
            db.commit()
            return {"music": payload}
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError):
        pass
    return {"music": cached or []}
def ranked_elements(db: sqlite3.Connection):
    rows = db.execute(
        """
        SELECT e.id, e.title, e.sort_order, p.name, p.sort_order,
          (SELECT MAX(date) FROM goal_completions c WHERE c.element_id = e.id) AS last_done,
          (SELECT COUNT(*) FROM goal_completions c WHERE c.element_id = e.id) AS done_count
        FROM elements e
        JOIN pillars p ON p.id = e.pillar_id
        WHERE e.developed = 0
        """
    ).fetchall()
    ranked = []
    for row in rows:
        last_done, done_count = row[5], row[6] or 0
        score = (0 if last_done else 50) + (20 - min(20, done_count))
        ranked.append((score, row[4], row[2], row[0], row[1], row[3]))
    ranked.sort(key=lambda item: (-item[0], item[1], item[2]))
    return ranked


def with_caption(goal: str, payload: dict, fallback: str) -> dict:
    payload = dict(payload)
    payload["caption"] = payload.get("caption") or fallback or f"{goal}: take the next committed action toward winning LPGA tournaments."
    return payload


def first_allowed(plan: dict | None, rows: list, source: str, goal: str):
    for row in rows or []:
        verdict = score_item(plan, row, source)
        if not verdict["ok"]:
            log_rejection(source, goal, verdict["reason"], row.get("question") or row.get("title") or row.get("caption"))
            continue
        if not model_allows(row, plan or {"title": goal}):
            log_rejection(source, goal, "model-no", row.get("question") or row.get("title") or "")
            continue
        return row
    return None


def payload_for(kind: str, content: dict, index: int, goal: str, pillar: str = "") -> dict:
    plan = plan_for(goal, pillar)
    activity = authored_activity(plan, index, kind)
    if kind == "trivia" and "trivia" in ((plan or {}).get("apis") or []):
        hit = first_allowed(plan, content.get("trivia") or [], "trivia", goal)
        chosen = hit or authored_trivia(plan, index)
        return with_caption(goal, {"kind": "trivia", **chosen}, f"{goal}: answer this question, then train.")
    if kind == "chess" and (plan or {}).get("lichess"):
        puzzle = first_allowed(plan, content.get("chess") or [], "lichess", goal)
        if puzzle:
            return with_caption(goal, {"kind": "chess", **puzzle}, f"{goal}: use this puzzle as decision training.")
        kind = "reflection"
        activity = authored_activity(plan, index, "reflection")
    if kind == "science" and "nasa" in ((plan or {}).get("apis") or []):
        item = first_allowed(plan, [row for row in (content.get("science") or []) if nasa_allowed(plan, row)], "nasa", goal)
        if item:
            return with_caption(goal, {"kind": "science", **item}, f"{goal}: use this image, then return to the next action.")
        kind = "reflection"
        activity = authored_activity(plan, index, "reflection")
    image = ((content.get("images") or {}).get("byElement") or {}).get(goal)
    if kind == "image":
        if image and score_item(plan, image, "openverse")["ok"] and model_allows(image, plan or {"title": goal}):
            return with_caption(goal, {"kind": "image", **image}, f"{goal}: use this image, then do the next rep.")
        if image:
            log_rejection("openverse", goal, score_item(plan, image, "openverse")["reason"], image.get("caption"))
        fallback = authored_activity(plan, index, "challenge")
        return with_caption(goal, {"kind": "challenge", "prompt": fallback.get("prompt"), "caption": fallback.get("caption"), "source": "Keep", "checkin": fallback.get("checkin") or "", "timed": bool(fallback.get("timed")), "seconds": fallback.get("seconds") or 0}, fallback.get("caption"))
    if kind == "music" and music_allowed(plan):
        linked = [row for row in (content.get("music") or []) if row.get("uri") and (not row.get("pillar") or row.get("pillar") == pillar)]
        chosen = linked[index % len(linked)] if linked else SPOTIFY_TRACKS.get(pillar) or {
            "title": "Deep Focus",
            "artist": "Spotify",
            "artwork": "",
            "url": "https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ",
            "uri": "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ",
            "source": "Spotify",
        }
        return with_caption(goal, {"kind": "music", **chosen}, f"{goal}: play this, then start the routine.")
    if kind == "challenge" or activity.get("kind") == "challenge":
        return with_caption(goal, {
            "kind": "challenge",
            "prompt": activity.get("prompt"),
            "caption": activity.get("caption"),
            "source": "Keep",
            "checkin": activity.get("checkin") or "",
            "targetOz": activity.get("targetOz") or 0,
            "timed": bool(activity.get("timed")),
            "seconds": activity.get("seconds") or 0 if activity.get("timed") else 0,
        }, activity.get("caption"))
    return with_caption(goal, {
        "kind": "reflection",
        "prompt": activity.get("prompt"),
        "caption": activity.get("caption"),
        "source": "Keep",
    }, activity.get("caption"))


def write_feed(db: sqlite3.Connection, date: str, content: dict) -> int:
    existing = db.execute("SELECT date FROM feed_days WHERE date = ?", (date,)).fetchone()
    ranked = ranked_elements(db)
    if not timed_out():
        model_note = maybe_local_model(
            "Rank these Harada goals for tomorrow using only the given titles. Return the titles, most important first: "
            + "; ".join(item[4] for item in ranked[:12])
        )
        if model_note:
            order = [part.strip() for part in re.split(r"[\n;]", model_note) if part.strip()]
            ranked.sort(key=lambda item: order.index(item[4]) if item[4] in order else 999)
    if not existing:
        db.execute(
            "INSERT INTO feed_days (date, created_at, refresh_count) VALUES (?, ?, 0)",
            (date, datetime.now(timezone.utc).isoformat()),
        )
        for index, item in enumerate(ranked):
            element_id, goal, pillar = item[3], item[4], item[5]
            kind = kind_for(goal, index)
            payload = payload_for(kind, content, index, goal, pillar)
            db.execute(
                "INSERT INTO feed_cards (date, element_id, position, kind, payload, status) VALUES (?, ?, ?, ?, ?, 'active')",
                (date, element_id, index, payload["kind"], json.dumps(payload)),
            )
        return len(ranked)
    updated = 0
    cards = db.execute(
        "SELECT id, element_id, position FROM feed_cards WHERE date = ? AND status = 'active'",
        (date,),
    ).fetchall()
    titles = {item[3]: (item[4], item[5]) for item in ranked}
    for card_id, element_id, position in cards:
        goal, pillar = titles.get(element_id, ("", ""))
        if not goal:
            row = db.execute(
                "SELECT e.title, p.name FROM elements e JOIN pillars p ON p.id = e.pillar_id WHERE e.id = ?",
                (element_id,),
            ).fetchone()
            if not row:
                continue
            goal, pillar = row
        kind = kind_for(goal, position)
        payload = payload_for(kind, content, position, goal, pillar)
        db.execute(
            "UPDATE feed_cards SET kind = ?, payload = ? WHERE id = ?",
            (payload["kind"], json.dumps(payload), card_id),
        )
        updated += 1
    return updated


def acquire_lock(data_dir: str):
    path = os.path.join(data_dir, "curator.lock")
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.write(fd, str(os.getpid()).encode())
        return fd, path
    except FileExistsError:
        try:
            with open(path, encoding="utf-8") as handle:
                pid = int((handle.read() or "0").strip() or "0")
            os.kill(pid, 0)
            return None, path
        except (OSError, ValueError):
            try:
                os.remove(path)
            except OSError:
                return None, path
            return acquire_lock(data_dir)


def main() -> int:
    data_dir = sys.argv[1] if len(sys.argv) == 2 else os.environ.get("DATA_DIR")
    if not data_dir:
        print("usage: curator/curate.py [DATA_DIR]", file=sys.stderr)
        return 2
    db_path = os.path.join(data_dir, "keep.sqlite")
    if not os.path.exists(db_path):
        return 0
    fd, lock = acquire_lock(data_dir)
    if fd is None:
        print("curator already running")
        return 0
    db = sqlite3.connect(db_path)
    try:
        ensure_tables(db)
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        if "elements" not in tables or "goal_completions" not in tables:
            return 0
        content = load_content(db)
        written = write_feed(db, target_date(local_now()), content)
        db.commit()
        root = os.path.dirname(os.path.dirname(__file__))
        subprocess = __import__("subprocess")
        subprocess.run(
            ["node", "--input-type=module", "-e", "import { openDatabase } from './server/db.js'; import { applyDailyPlan } from './server/plan.js'; const db = openDatabase(process.argv[1]); applyDailyPlan(db, process.argv[2]); db.close();", data_dir, target_date(local_now())],
            cwd=root,
            check=False,
        )
        print(f"curator wrote {written} cards")
        return 0
    finally:
        db.close()
        try:
            os.close(fd)
        except OSError:
            pass
        try:
            os.remove(lock)
        except OSError:
            pass


if __name__ == "__main__":
    raise SystemExit(main())
