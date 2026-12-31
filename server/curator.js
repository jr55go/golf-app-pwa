import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isoNow } from "./clock.js";
import { isCuriosity, kindFor } from "./harada.js";
import {
  authoredActivity,
  authoredTrivia,
  logRejection,
  modelAllows,
  musicAllowed,
  nasaAllowed,
  planFor,
  scoreItem,
  sourceAllowed,
} from "./relevance.js";

const UA = "KeepHarada/1.0 (personal development PWA)";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const IMAGE_QUERIES = JSON.parse(fs.readFileSync(path.join(ROOT, "curator", "image-queries.json"), "utf8"));
const SPOTIFY_TRACKS = JSON.parse(fs.readFileSync(path.join(ROOT, "curator", "spotify-tracks.json"), "utf8"));

function decode(text) {
  return String(text || "")
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let openverseCooling = false;

async function getJson(url, headers = {}) {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(8000) });
      if (res.status === 429 || res.status === 503) {
        const retryAfter = Number(res.headers.get("retry-after"));
        if (Number.isFinite(retryAfter) && retryAfter > 30) {
          const err = new Error(`${url} ${res.status}`);
          err.retryAfter = retryAfter;
          throw err;
        }
        if (attempt < 4) {
          const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 8) * 1000 : 600 * (attempt + 1);
          await sleep(wait);
          continue;
        }
      }
      if (!res.ok) throw new Error(`${url} ${res.status}`);
      return res.json();
    } catch (err) {
      lastError = err;
      if (attempt === 4) break;
      await sleep(400 * (attempt + 1));
    }
  }
  throw lastError;
}

function stripHtml(value) {
  return decode(String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function tokens(text) {
  return new Set(String(text || "").toLowerCase().match(/[a-z0-9]+/g)?.filter((part) => part.length > 2) || []);
}

function relevant(query, text) {
  const wanted = tokens(query);
  const found = tokens(text);
  if (!wanted.size) return true;
  for (const token of wanted) if (found.has(token)) return true;
  return false;
}

function readCache(db, key) {
  const row = db.prepare("SELECT payload, fetched_at FROM content_cache WHERE key = ?").get(key);
  return row ? { payload: JSON.parse(row.payload), fetchedAt: row.fetched_at } : null;
}

function writeCache(db, key, payload) {
  db.prepare(
    "INSERT INTO content_cache (key, fetched_at, payload) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET fetched_at = excluded.fetched_at, payload = excluded.payload"
  ).run(key, isoNow(), JSON.stringify(payload));
}

function todayKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.TZ || "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function fetchedToday(entry) {
  if (!entry?.fetchedAt) return false;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.TZ || "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(entry.fetchedAt));
  return day === todayKey();
}

async function spotifyToken() {
  const direct = process.env.SPOTIFY_ACCESS_TOKEN || "";
  const configured = process.env.SPOTIFY_API_KEY || "";
  if (direct) return direct;
  if (configured && !configured.startsWith("spak_") && !process.env.SPOTIFY_CLIENT_ID) {
    return configured;
  }
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) return direct || "";
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return direct || "";
  const data = await res.json();
  return data.access_token || direct || "";
}

function spotifyUrlFromUri(uri) {
  const match = String(uri || "").match(/^spotify:(track|album|playlist):([A-Za-z0-9]+)$/);
  if (!match) return "";
  return `https://open.spotify.com/${match[1]}/${match[2]}`;
}

function uriFromSpotifyUrl(url) {
  const match = String(url || "").match(/open\.spotify\.com\/(track|album|playlist)\/([A-Za-z0-9]+)/);
  return match ? `spotify:${match[1]}:${match[2]}` : "";
}

async function oembed(url) {
  if (!url) return null;
  const endpoint = process.env.KEEP_SPOTIFY_OEMBED_URL || "https://open.spotify.com/oembed";
  const join = endpoint.includes("?") ? "&" : "?";
  try {
    return await getJson(`${endpoint}${join}url=${encodeURIComponent(url)}`);
  } catch {
    return null;
  }
}

const FALLBACK = {
  trivia: [
    { question: "In golf, what is the maximum number of clubs allowed in the bag?", choices: ["12", "14", "16", "18"], answer: "14", category: "Golf rules", source: "Keep" },
    { question: "A standard golf hole has a diameter of how many inches?", choices: ["3.5", "4.25", "4.5", "5"], answer: "4.25", category: "Golf rules", source: "Keep" },
    { question: "If a ball is lost, the usual stroke-and-distance relief costs how many penalty strokes?", choices: ["0", "1", "2", "3"], answer: "1", category: "Golf rules", source: "Keep" },
    { question: "On the green, which club is most often used to roll the ball?", choices: ["Driver", "Putter", "Wedge", "Hybrid"], answer: "Putter", category: "Golf", source: "Keep" },
  ],
  chess: [{
    id: "fallback",
    fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1",
    rating: 1200,
    themes: ["mate", "backRank"],
    solution: ["e1e8"],
    source: "Keep",
    url: "https://open.spotify.com",
  }],
  science: [{
    title: "Look up, then come back to the next shot",
    explanation: "Curiosity is a recovery skill. A short look at a real sky image is enough. Then return to the next committed action.",
    imageUrl: "",
    source: "Keep",
    url: "https://open.spotify.com",
  }],
  images: { day: "", byElement: {} },
  music: Object.entries(SPOTIFY_TRACKS).map(([pillar, item]) => ({ ...item, album: "", artwork: "", pillar, source: "Spotify" })),
};

function cachedPayload(db, key, fallback) {
  return readCache(db, key)?.payload || fallback;
}

export async function refreshContentCache(db, { offline = false } = {}) {
  if (offline || process.env.KEEP_CURATOR_OFFLINE === "1" || true) {
    return {
      trivia: [],
      chess: [],
      science: [],
      images: { byElement: {} },
      music: cachedPayload(db, "music", []),
    };
  }
}

function pick(list, index) {
  if (!list?.length) return null;
  return list[index % list.length];
}

function imageFor(content, element) {
  return content.images?.byElement?.[element.title] || null;
}

function musicFor(content, element, index) {
  const linked = (content.music || []).filter((row) => row.uri && (!row.pillar || row.pillar === element.pillar));
  const chosen = pick(linked, index) || pick(content.music, index) || FALLBACK.music[0];
  const curated = SPOTIFY_TRACKS[element.pillar];
  if (chosen?.uri) return chosen;
  if (curated) return { ...curated, artwork: chosen?.artwork || "", album: "", source: "Spotify" };
  return chosen;
}

function withCaption(element, payload, fallbackCaption) {
  return {
    ...payload,
    caption: payload.caption || fallbackCaption || `${element.title}: take the next committed action toward winning LPGA tournaments.`,
  };
}

export function payloadFor(kind, content, index, element) {
  const plan = planFor(element.title, element.pillar);
  let activity = authoredActivity(plan, index, kind);
  if (kind === "trivia" && sourceAllowed(plan, "trivia")) {
    const apiHit = (content.trivia || []).find((row) => {
      const verdict = scoreItem(plan, row, "trivia");
      if (!verdict.ok) logRejection("trivia", element.title, verdict.reason, row.question);
      return verdict.ok;
    });
    if (apiHit) {
      return withCaption(element, { kind: "trivia", ...apiHit }, `${element.title}: answer this question, then train.`);
    }
    const authored = authoredTrivia(plan, index);
    return withCaption(element, { kind: "trivia", ...authored }, `${element.title}: answer this question, then train.`);
  }
  if (kind === "chess" && plan?.lichess) {
    const puzzle = (content.chess || []).find((row) => scoreItem(plan, row, "lichess").ok);
    if (puzzle) {
      return withCaption(element, { kind: "chess", ...puzzle }, `${element.title}: use this puzzle as decision training.`);
    }
    kind = "reflection";
    activity = authoredActivity(plan, index, "reflection");
  }
  if (kind === "science" && sourceAllowed(plan, "nasa")) {
    const item = (content.science || []).find((row) => nasaAllowed(plan, row) && scoreItem(plan, row, "nasa").ok);
    if (item) {
      return withCaption(element, { kind: "science", ...item, explanation: item.explanation || "" }, `${element.title}: use this image, then return to the next action.`);
    }
    kind = "reflection";
    activity = authoredActivity(plan, index, "reflection");
  }
  if (kind === "image") {
    const image = imageFor(content, element);
    if (image && scoreItem(plan, image, "openverse").ok) {
      return withCaption(element, { kind: "image", ...image }, `${element.title}: use this image, then do the next rep.`);
    }
    const fallback = authoredActivity(plan, index, "challenge");
    return withCaption(element, { kind: "challenge", prompt: fallback.prompt, caption: fallback.caption, source: "Keep", checkin: fallback.checkin || "", timed: Boolean(fallback.timed), seconds: fallback.seconds || 0 }, fallback.caption);
  }
  if (kind === "music" && musicAllowed(plan)) {
    const moodTracks = (content.music || []).filter((row) => !row.pillar || row.pillar === element.pillar);
    const track = moodTracks[index % Math.max(moodTracks.length, 1)] || musicFor(content, element, index);
    return withCaption(element, { kind: "music", ...track }, `${element.title}: play this, then start the routine.`);
  }
  if (kind === "challenge" || activity.kind === "challenge") {
    return withCaption(element, {
      kind: "challenge",
      prompt: activity.prompt,
      caption: activity.caption,
      source: "Keep",
      checkin: activity.checkin || "",
      targetOz: activity.targetOz || 0,
      timed: Boolean(activity.timed),
      seconds: activity.timed ? activity.seconds || 180 : 0,
    }, activity.caption);
  }
  return withCaption(element, {
    kind: "reflection",
    prompt: activity.prompt,
    caption: activity.caption,
    source: "Keep",
  }, activity.caption);
}

export function rankElements(db) {
  const rows = db.prepare(`
    SELECT e.id, e.title, e.developed, p.name AS pillar, p.sort_order AS pillarOrder, e.sort_order AS goalOrder,
      (SELECT MAX(date) FROM goal_completions c WHERE c.element_id = e.id) AS lastDone,
      (SELECT COUNT(*) FROM goal_completions c WHERE c.element_id = e.id) AS doneCount
    FROM elements e
    JOIN pillars p ON p.id = e.pillar_id
    WHERE e.developed = 0
  `).all();
  return rows.sort((a, b) => {
    const aScore = (a.lastDone ? 0 : 50) + (20 - Math.min(20, a.doneCount));
    const bScore = (b.lastDone ? 0 : 50) + (20 - Math.min(20, b.doneCount));
    if (bScore !== aScore) return bScore - aScore;
    if (a.pillarOrder !== b.pillarOrder) return a.pillarOrder - b.pillarOrder;
    return a.goalOrder - b.goalOrder;
  });
}

export function assignKinds(elements) {
  return elements.map((element, index) => ({ ...element, kind: kindFor(element.title, index) }));
}

export { scoreItem, planFor, isGolfSkill } from "./relevance.js";

export { isCuriosity };
