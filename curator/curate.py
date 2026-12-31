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
    "chess": [{"id": "fallback", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "rating": 1200, "themes": ["mate", "backRank"], "solution": ["e1e8"], "source": "Keep", "url": "https://lichess.org/training"}],
    "science": [{"title": "Look up, then come back to the next shot", "explanation": "A short look at a real sky image is enough. Then return to the next committed action.", "imageUrl": "", "source": "Keep", "url": "https://science.nasa.gov/apod/"}],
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


def fetch_trivia():
    rows = []
    for category in ("21", "17"):
        url = env_url("KEEP_TRIVIA_URL", "https://opentdb.com/api.php") + f"?amount=8&category={category}&type=multiple"
        try:
            data = get_json(url)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
            if "127.0.0.1" not in url and "localhost" not in url:
                sleep_capped(5)
            continue
        for row in data.get("results") or []:
            choices = list(row.get("incorrect_answers") or []) + [row.get("correct_answer")]
            rows.append({
                "question": strip_html(row.get("question") or ""),
                "choices": [strip_html(choice) for choice in choices],
                "answer": strip_html(row.get("correct_answer") or ""),
                "category": strip_html(row.get("category") or ""),
                "source": "Open Trivia DB",
            })
        if "127.0.0.1" not in url and "localhost" not in url:
            sleep_capped(5)
        if timed_out():
            break
    return rows


def fetch_chess():
    puzzles = []
    daily = get_json(env_url("KEEP_LICHESS_DAILY_URL", "https://lichess.org/api/puzzle/daily"))
    if (daily.get("puzzle") or {}).get("fen"):
        puzzles.append(daily)
    for _ in range(3):
        try:
            nxt = get_json(env_url("KEEP_LICHESS_NEXT_URL", "https://lichess.org/api/puzzle/next"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            break
        if (nxt.get("puzzle") or {}).get("fen"):
            puzzles.append(nxt)
    out = []
    for row in puzzles:
        puzzle = row.get("puzzle") or {}
        out.append({
            "id": puzzle.get("id"),
            "fen": puzzle.get("fen"),
            "rating": puzzle.get("rating"),
            "themes": puzzle.get("themes") or [],
            "solution": puzzle.get("solution") or [],
            "source": "Lichess",
            "url": f"https://lichess.org/training/{puzzle.get('id')}",
        })
    return out


def fetch_nasa():
    data = get_json(env_url("KEEP_NASA_URL", "https://science.nasa.gov/wp-json/wp/v2/apod-basic?per_page=3"))
    rows = data if isinstance(data, list) else [data]
    out = []
    for row in rows:
        if not row.get("title"):
            continue
        out.append({
            "title": row.get("title"),
            "explanation": strip_html(row.get("explanation") or "")[:280],
            "imageUrl": "" if row.get("media_type") == "video" else (row.get("hdurl") or ""),
            "source": "NASA",
            "url": row.get("permalink") or row.get("url"),
        })
    return out


def relevant(query: str, text: str) -> bool:
    wanted = tokens(query)
    found = tokens(text)
    return not wanted or bool(wanted & found)


def fetch_openverse(query: str):
    base = env_url("KEEP_OPENVERSE_URL", "https://api.openverse.org/v1/images/")
    data = get_json(base + ("&" if "?" in base else "?") + "q=" + urllib.parse.quote(query) + "&page_size=5")
    images = []
    for row in data.get("results") or []:
        image_url = row.get("thumbnail") or row.get("url")
        tag_text = " ".join(
            (tag.get("name") if isinstance(tag, dict) else str(tag)) for tag in (row.get("tags") or [])
        )
        text = f"{row.get('title') or ''} {tag_text}".strip() or query
        if image_url and relevant(query, text):
            images.append({
                "imageUrl": image_url,
                "caption": row.get("title") or query,
                "credit": row.get("creator") or "Openverse",
                "license": row.get("license") or "",
                "source": "Openverse",
                "url": row.get("foreign_landing_url") or row.get("url"),
                "query": query,
            })
    return images


def fetch_wikimedia(query: str):
    base = env_url("KEEP_WIKIMEDIA_URL", "https://commons.wikimedia.org/w/api.php")
    data = get_json(
        base
        + "?action=query&generator=search&gsrsearch="
        + urllib.parse.quote(query)
        + "&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1200&format=json"
    )
    if data.get("error"):
        raise urllib.error.URLError(data["error"].get("info") or "Wikimedia search failed")
    images = []
    for page in (data.get("query") or {}).get("pages", {}).values():
        info = ((page.get("imageinfo") or [{}])[0])
        image_url = info.get("thumburl") or info.get("url") or ""
        if (info.get("mime") or "") not in ("image/jpeg", "image/png", "image/webp"):
            continue
        caption = (page.get("title") or query).replace("File:", "", 1)
        score = len(tokens(query) & tokens(caption))
        if not score:
            continue
        meta = info.get("extmetadata") or {}
        images.append({
            "score": score,
            "imageUrl": image_url,
            "caption": caption,
            "credit": strip_html((meta.get("Artist") or {}).get("value") or "Wikimedia Commons"),
            "license": strip_html((meta.get("LicenseShortName") or {}).get("value") or ""),
            "source": "Wikimedia Commons",
            "url": info.get("descriptionurl") or image_url,
            "query": query,
        })
    images.sort(key=lambda row: -row["score"])
    for row in images:
        row.pop("score", None)
    return images


def load_json_file(name: str):
    path = os.path.join(os.path.dirname(__file__), name)
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


IMAGE_QUERIES = load_json_file("image-queries.json")
SPOTIFY_TRACKS = load_json_file("spotify-tracks.json")


def image_for_query(query: str):
    try:
        found = fetch_openverse(query)
        if found:
            return found[0]
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
        pass
    for attempt in range(3):
        try:
            found = fetch_wikimedia(query)
            if found:
                return found[0]
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
            sleep_capped(0.6 * (attempt + 1))
        if timed_out():
            break
    return None


def fetch_images(db: sqlite3.Connection):
    titles = [row[0] for row in db.execute("SELECT DISTINCT title FROM elements")]
    by_query = {}
    by_element = {}
    for title in titles:
        plan = plan_for(title) or {}
        query = ((plan.get("search") or {}).get("openverse")) or IMAGE_QUERIES.get(title) or title
        if timed_out():
            break
        if query not in by_query:
            by_query[query] = image_for_query(query)
            if not os.environ.get("KEEP_OPENVERSE_URL"):
                sleep_capped(0.8)
        if by_query[query]:
            by_element[title] = by_query[query]
    return {"day": target_date(local_now()), "byElement": by_element}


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


def spotify_from_musicbrainz(recording_id: str) -> str:
    if not recording_id or os.environ.get("KEEP_MUSICBRAINZ_URL"):
        return ""
    try:
        data = get_json(f"https://musicbrainz.org/ws/2/recording/{recording_id}?inc=url-rels&fmt=json")
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
        return ""
    for rel in data.get("relations") or []:
        uri = uri_from_spotify_url(((rel.get("url") or {}).get("resource")) or "")
        if uri:
            return uri
    return ""


def fetch_music():
    tracks = []
    token = spotify_token()
    if token:
        try:
            search = env_url("KEEP_SPOTIFY_SEARCH_URL", "https://api.spotify.com/v1/search")
            data = get_json(
                search + ("&" if "?" in search else "?") + "q=focus%20instrumental&type=track&limit=6",
                {"Authorization": f"Bearer {token}"},
            )
            for track in ((data.get("tracks") or {}).get("items") or []):
                tracks.append({
                    "title": track.get("name"),
                    "artist": ", ".join(artist.get("name", "") for artist in track.get("artists") or []),
                    "album": (track.get("album") or {}).get("name") or "",
                    "artwork": ((track.get("album") or {}).get("images") or [{}])[0].get("url", ""),
                    "uri": track.get("uri") or "",
                    "url": (track.get("external_urls") or {}).get("spotify", ""),
                    "source": "Spotify",
                })
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, IndexError):
            pass
    try:
        data = get_json(env_url("KEEP_MUSICBRAINZ_URL", "https://musicbrainz.org/ws/2/recording/?query=tag:instrumental&limit=6&fmt=json"))
        for row in data.get("recordings") or []:
            artist = ", ".join(credit.get("name", "") for credit in row.get("artist-credit") or [])
            release = (row.get("releases") or [{}])[0]
            uri = spotify_from_musicbrainz(row.get("id") or "")
            if not os.environ.get("KEEP_MUSICBRAINZ_URL"):
                sleep_capped(1.1)
            if timed_out():
                break
            artwork = f"https://coverartarchive.org/release/{release.get('id')}/front-250" if release.get("id") else ""
            url = spotify_url_from_uri(uri) if uri else "https://open.spotify.com/search/" + urllib.parse.quote(f"{row.get('title')} {artist}")
            if uri:
                meta = spotify_oembed(url) or {}
                artwork = meta.get("thumbnail_url") or artwork
            tracks.append({
                "title": row.get("title"),
                "artist": artist,
                "album": release.get("title") or "",
                "artwork": artwork,
                "uri": uri,
                "url": url,
                "source": "MusicBrainz",
            })
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        pass
    for pillar, item in SPOTIFY_TRACKS.items():
        meta = spotify_oembed(item.get("url") or "") or {}
        tracks.append({
            "title": meta.get("title") or item.get("title"),
            "artist": item.get("artist") or "Spotify",
            "album": "",
            "artwork": meta.get("thumbnail_url") or "",
            "uri": item.get("uri"),
            "url": item.get("url"),
            "pillar": pillar,
            "source": "Spotify",
        })
    return [row for row in tracks if row.get("title")]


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


def load_content(db: sqlite3.Connection) -> dict:
    if os.environ.get("KEEP_CURATOR_OFFLINE") == "1":
        return {key: cache_get(db, key) or FALLBACK[key] for key in FALLBACK}
    jobs = {
        "trivia": fetch_trivia,
        "chess": fetch_chess,
        "science": fetch_nasa,
        "images": lambda: fetch_images(db),
        "music": fetch_music,
    }
    out = {}
    for key, fetcher in jobs.items():
        cached = cache_get(db, key)
        if cached and cache_fresh(db, key) and not (key == "images" and len((cached or {}).get("byElement") or {}) < 12):
            out[key] = cached
            continue
        if timed_out():
            out[key] = cached or FALLBACK[key]
            continue
        try:
            payload = fetcher()
            usable = bool((payload or {}).get("byElement")) if key == "images" else bool(payload)
            if usable:
                cache_put(db, key, payload)
                db.commit()
                out[key] = payload
                continue
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, IndexError):
            pass
        if key == "images" and cached and (cached.get("byElement") or {}):
            out[key] = cached
        else:
            out[key] = cached or FALLBACK[key]
        if timed_out():
            for rest in jobs:
                if rest not in out:
                    out[rest] = cache_get(db, rest) or FALLBACK[rest]
            break
    if not out.get("music"):
        out["music"] = [
            {**item, "album": "", "artwork": "", "pillar": pillar, "source": "Spotify"}
            for pillar, item in SPOTIFY_TRACKS.items()
        ]
    return out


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
