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
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

UA = "KeepHarada/1.0 (personal development PWA)"

FALLBACK = {
    "trivia": [
        {"question": "In golf, what is the maximum number of clubs allowed in the bag?", "choices": ["12", "14", "16", "18"], "answer": "14", "category": "Golf rules", "source": "Keep"},
        {"question": "A standard golf hole has a diameter of how many inches?", "choices": ["3.5", "4.25", "4.5", "5"], "answer": "4.25", "category": "Golf rules", "source": "Keep"},
    ],
    "chess": [{"id": "fallback", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "rating": 1200, "themes": ["mate", "backRank"], "solution": ["e1e8"], "source": "Keep", "url": "https://lichess.org/training"}],
    "science": [{"title": "Look up, then come back to the next shot", "explanation": "A short look at a real sky image is enough. Then return to the next committed action.", "imageUrl": "", "source": "Keep", "url": "https://science.nasa.gov/apod/"}],
    "images": [],
    "music": [{"title": "Practice with one steady track", "artist": "Choose a song you already use for focus", "artwork": "", "url": "https://open.spotify.com/search/focus%20instrumental", "source": "Keep"}],
}


def env_url(name: str, default: str) -> str:
    return os.environ.get(name) or default


def get_json(url: str, headers: dict | None = None, data: bytes | None = None):
    last_error = None
    for attempt in range(3):
        req = urllib.request.Request(url, data=data, headers={"Accept": "application/json", "User-Agent": UA, **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=8) as res:
                return json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            last_error = err
            if err.code in (429, 503) and attempt < 2:
                time.sleep(0.9 * (attempt + 1))
                continue
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last_error = err
            if attempt == 2:
                raise
            time.sleep(0.4 * (attempt + 1))
    raise last_error


def strip_html(value: str) -> str:
    text = re.sub(r"<[^>]+>", " ", value or "")
    return html.unescape(re.sub(r"\s+", " ", text)).strip()


def tokens(text: str) -> set[str]:
    return {part for part in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(part) > 2}


def score_text(goal: str, text: str) -> int:
    return len(tokens(goal) & tokens(text))


def kind_for(goal: str, index: int) -> str:
    text = goal.lower()
    if re.search(r"rule|knowledge|iq|analysis|financial|business|career|sponsor|brand", text):
        return "trivia" if index % 2 else "reflection"
    if re.search(r"focus|target|strategy|selection|reading|tough|competitive|closing", text):
        return "chess"
    if re.search(r"nutrition|sleep|recovery|mobility|hydration|body|course|green|swing|wedge|putt|driv|iron|short", text):
        return "image" if index % 3 == 0 else "challenge"
    if re.search(r"confidence|belief|faith|gratitude|resilien|courage|commit", text):
        return "music" if index % 2 else "reflection"
    if re.search(r"professional|tournament|network|coach|equipment", text):
        return "science" if index % 2 else "reflection"
    cycle = ["reflection", "challenge", "music", "trivia", "image", "science", "chess"]
    return cycle[index % len(cycle)]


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
    for category in ("21", "17", "9"):
        url = env_url("KEEP_TRIVIA_URL", "https://opentdb.com/api.php") + f"?amount=8&category={category}&type=multiple"
        try:
            data = get_json(url)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
            if "127.0.0.1" not in url and "localhost" not in url:
                time.sleep(5)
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
            time.sleep(5)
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


def fetch_openverse(query: str):
    base = env_url("KEEP_OPENVERSE_URL", "https://api.openverse.org/v1/images/")
    data = get_json(base + ("&" if "?" in base else "?") + "q=" + urllib.parse.quote(query) + "&page_size=3")
    images = []
    for row in data.get("results") or []:
        if row.get("url"):
            images.append({
                "imageUrl": row.get("url"),
                "caption": row.get("title") or query,
                "credit": row.get("creator") or "Openverse",
                "license": row.get("license") or "",
                "source": "Openverse",
                "url": row.get("foreign_landing_url") or row.get("url"),
            })
    return images


def fetch_wikimedia(query: str):
    search = get_json(
        "https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch="
        + urllib.parse.quote(query)
        + "&srnamespace=6&srlimit=4&format=json"
    )
    titles = [row.get("title") for row in ((search.get("query") or {}).get("search") or []) if row.get("title")]
    if not titles:
        return []
    data = get_json(
        "https://commons.wikimedia.org/w/api.php?action=query&titles="
        + urllib.parse.quote("|".join(titles))
        + "&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1200&format=json"
    )
    images = []
    for page in (data.get("query") or {}).get("pages", {}).values():
        info = ((page.get("imageinfo") or [{}])[0])
        image_url = info.get("thumburl") or info.get("url") or ""
        if (info.get("mime") or "") not in ("image/jpeg", "image/png", "image/webp"):
            continue
        meta = info.get("extmetadata") or {}
        images.append({
            "imageUrl": image_url,
            "caption": (page.get("title") or query).replace("File:", "", 1),
            "credit": strip_html((meta.get("Artist") or {}).get("value") or "Wikimedia Commons"),
            "license": strip_html((meta.get("LicenseShortName") or {}).get("value") or ""),
            "source": "Wikimedia Commons",
            "url": info.get("descriptionurl") or image_url,
        })
    return images


def fetch_images():
    images = []
    queries = ("golf course", "golf swing", "putting green", "chess board")
    for query in queries:
        try:
            images.extend(fetch_openverse(query))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
            pass
    if images:
        return images
    for query in queries:
        try:
            images.extend(fetch_wikimedia(query))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError):
            pass
    return images


def fetch_music():
    token = spotify_token()
    if token:
        try:
            search = env_url("KEEP_SPOTIFY_SEARCH_URL", "https://api.spotify.com/v1/search")
            data = get_json(
                search + ("&" if "?" in search else "?") + "q=focus%20instrumental&type=track,album,artist,playlist&limit=6",
                {"Authorization": f"Bearer {token}"},
            )
            tracks = []
            for track in ((data.get("tracks") or {}).get("items") or []):
                tracks.append({
                    "title": track.get("name"),
                    "artist": ", ".join(artist.get("name", "") for artist in track.get("artists") or []),
                    "album": (track.get("album") or {}).get("name") or "",
                    "artwork": ((track.get("album") or {}).get("images") or [{}])[0].get("url", ""),
                    "url": (track.get("external_urls") or {}).get("spotify", ""),
                    "source": "Spotify",
                })
            for album in ((data.get("albums") or {}).get("items") or [])[:2]:
                tracks.append({
                    "title": album.get("name"),
                    "artist": ", ".join(artist.get("name", "") for artist in album.get("artists") or []),
                    "album": album.get("name") or "",
                    "artwork": ((album.get("images") or [{}])[0]).get("url", ""),
                    "url": (album.get("external_urls") or {}).get("spotify", ""),
                    "source": "Spotify",
                })
            for playlist in ((data.get("playlists") or {}).get("items") or [])[:2]:
                if not playlist:
                    continue
                tracks.append({
                    "title": playlist.get("name"),
                    "artist": ((playlist.get("owner") or {}).get("display_name") or "Spotify"),
                    "album": "",
                    "artwork": ((playlist.get("images") or [{}])[0]).get("url", ""),
                    "url": (playlist.get("external_urls") or {}).get("spotify", ""),
                    "source": "Spotify",
                })
            if tracks:
                return tracks
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, IndexError):
            pass
    try:
        data = get_json(env_url("KEEP_MUSICBRAINZ_URL", "https://musicbrainz.org/ws/2/recording/?query=tag:instrumental&limit=8&fmt=json"))
        rows = []
        for row in data.get("recordings") or []:
            artist = ", ".join(credit.get("name", "") for credit in row.get("artist-credit") or [])
            rows.append({
                "title": row.get("title"),
                "artist": artist,
                "album": ((row.get("releases") or [{}])[0]).get("title") or "",
                "artwork": "",
                "url": "https://open.spotify.com/search/" + urllib.parse.quote(f"{row.get('title')} {artist}"),
                "source": "MusicBrainz",
            })
        if rows:
            return rows
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        pass
    data = get_json(env_url("KEEP_ITUNES_URL", "https://itunes.apple.com/search?term=focus%20instrumental&entity=song&limit=8"))
    rows = []
    for row in data.get("results") or []:
        title = row.get("trackName") or ""
        artist = row.get("artistName") or ""
        rows.append({
            "title": title,
            "artist": artist,
            "album": row.get("collectionName") or "",
            "artwork": row.get("artworkUrl100") or "",
            "url": "https://open.spotify.com/search/" + urllib.parse.quote(f"{title} {artist}"),
            "source": "iTunes",
        })
    return rows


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
        with urllib.request.urlopen(req, timeout=8) as res:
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


def load_content(db: sqlite3.Connection) -> dict:
    if os.environ.get("KEEP_CURATOR_OFFLINE") == "1":
        return {key: cache_get(db, key) or FALLBACK[key] for key in FALLBACK}
    jobs = {
        "trivia": fetch_trivia,
        "chess": fetch_chess,
        "science": fetch_nasa,
        "images": fetch_images,
        "music": fetch_music,
    }
    out = {}
    for key, fetcher in jobs.items():
        try:
            payload = fetcher()
            if payload:
                cache_put(db, key, payload)
                out[key] = payload
                continue
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, IndexError):
            pass
        out[key] = cache_get(db, key) or FALLBACK[key]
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


def payload_for(kind: str, content: dict, index: int, goal: str) -> dict:
    if kind == "trivia":
        professional = bool(re.search(r"tournament|competitive|network|coach|financial|sponsor|brand|business|equipment|career|professional", goal, re.I))
        bank = content.get("trivia") if professional and content.get("trivia") else FALLBACK["trivia"]
        chosen = pick_best(bank, goal, ("question", "category"), index) or FALLBACK["trivia"][0]
        return {"kind": kind, **chosen}
    if kind == "chess":
        chosen = pick_best(content.get("chess") or [], goal, ("themes",), index) or FALLBACK["chess"][0]
        if isinstance(chosen.get("themes"), list):
            chosen = {**chosen, "themes": chosen["themes"]}
        return {"kind": kind, **chosen}
    if kind == "science":
        chosen = pick_best(content.get("science") or [], goal, ("title", "explanation"), index) or FALLBACK["science"][0]
        return {"kind": kind, **chosen}
    if kind == "image":
        chosen = pick_best(content.get("images") or [], goal, ("caption",), index)
        if chosen:
            return {"kind": kind, **chosen}
        return {"kind": "reflection", "prompt": f"What would a committed rep for {goal} look like today?", "source": "Keep"}
    if kind == "music":
        chosen = pick_best(content.get("music") or [], goal, ("title", "artist", "album"), index) or FALLBACK["music"][0]
        return {"kind": kind, **chosen}
    if kind == "challenge":
        return {"kind": kind, "prompt": f"Complete one scored set for {goal}. Record the result before you leave the card.", "source": "Keep"}
    return {"kind": "reflection", "prompt": f"Where did {goal} show up today, and what is the next honest action?", "source": "Keep"}


def write_feed(db: sqlite3.Connection, date: str, content: dict) -> int:
    existing = db.execute("SELECT date FROM feed_days WHERE date = ?", (date,)).fetchone()
    if existing:
        return 0
    ranked = ranked_elements(db)
    model_note = maybe_local_model(
        "Rank these Harada goals for tomorrow using only the given titles. Return the titles, most important first: "
        + "; ".join(item[4] for item in ranked[:12])
    )
    if model_note:
        order = [part.strip() for part in re.split(r"[\n;]", model_note) if part.strip()]
        ranked.sort(key=lambda item: order.index(item[4]) if item[4] in order else 999)
    db.execute(
        "INSERT INTO feed_days (date, created_at, refresh_count) VALUES (?, ?, 0)",
        (date, datetime.now(timezone.utc).isoformat()),
    )
    for index, item in enumerate(ranked):
        element_id, goal = item[3], item[4]
        kind = kind_for(goal, index)
        payload = payload_for(kind, content, index, goal)
        db.execute(
            "INSERT INTO feed_cards (date, element_id, position, kind, payload, status) VALUES (?, ?, ?, ?, ?, 'active')",
            (date, element_id, index, payload["kind"], json.dumps(payload)),
        )
    return len(ranked)


def main() -> int:
    data_dir = sys.argv[1] if len(sys.argv) == 2 else os.environ.get("DATA_DIR")
    if not data_dir:
        print("usage: curator/curate.py [DATA_DIR]", file=sys.stderr)
        return 2
    db_path = os.path.join(data_dir, "keep.sqlite")
    if not os.path.exists(db_path):
        return 0
    db = sqlite3.connect(db_path)
    ensure_tables(db)
    tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    if "elements" not in tables or "goal_completions" not in tables:
        db.close()
        return 0
    content = load_content(db)
    written = write_feed(db, target_date(local_now()), content)
    db.commit()
    db.close()
    print(f"curator wrote {written} cards")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
