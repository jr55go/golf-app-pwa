import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LISTEN = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "content", "spotify.json"), "utf8"));

const SPOKEN = new Set(["episode", "audiobook", "chapter"]);
const PREFER_SPOKEN = new Set(["Confidence", "Self-belief", "Mental toughness"]);
const CALM = new Set(["Recovery", "Sleep"]);
const ENERGY = new Set(["gym", "preround"]);

export const LISTEN_ELEMENTS = Object.keys(LISTEN.elements || {});

function spoken(item) {
  return SPOKEN.has(item.type);
}

function tagScore(item, element, action) {
  const tags = item.tags || [];
  const key = element.toLowerCase();
  let score = 0;
  if (tags.some((tag) => key.includes(tag) || tag.includes(key.split(" ")[0]))) score += 100;
  const title = String(item.title || "").toLowerCase();
  if (key.split(/\s+/).some((word) => word.length > 3 && title.includes(word.slice(0, 5)))) score += 30;
  const actionText = String(action || "").toLowerCase();
  if (tags.some((tag) => actionText.includes(tag))) score += 20;
  return score;
}

function momentScore(item, element, moment) {
  if (moment === "gym" || moment === "preround" || ENERGY.has(element)) {
    return item.tags?.includes("energy") || item.type === "track" || item.type === "playlist" ? 40 : 0;
  }
  if (CALM.has(element) || moment === "recovery" || moment === "sleep") {
    return item.tags?.includes("calm") || spoken(item) ? 40 : 0;
  }
  if (PREFER_SPOKEN.has(element)) return spoken(item) ? 40 : 10;
  return spoken(item) ? 30 : 8;
}

function durationScore(item) {
  if (!spoken(item)) return 8;
  if ((item.durationSeconds || 0) > 0 && item.durationSeconds <= 25 * 60) return 20;
  if (item.startSeconds != null) return 10;
  return 0;
}

export function recentSpotifyUris(db, date) {
  const rows = db.prepare("SELECT payload FROM feed_cards WHERE date < ? AND date >= date(?, '-7 day')").all(date, date);
  const used = new Set();
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload);
      if (payload.uri) used.add(payload.uri);
      if (payload.playlistUri) used.add(payload.playlistUri);
    } catch {
      // Ignore a damaged payload from an older feed.
    }
  }
  return used;
}

export function pickSpotifyItem(element, { action = "", moment = "", used = new Set(), salt = 0 } = {}) {
  const pool = (LISTEN.elements?.[element] || []).filter((item) => item.verified && !used.has(item.uri));
  const fallback = (LISTEN.elements?.[element] || []).filter((item) => item.verified);
  const choices = pool.length ? pool : fallback;
  if (!choices.length) return null;
  const ranked = choices.map((item, index) => ({
    item,
    score: tagScore(item, element, action) + momentScore(item, element, moment) + durationScore(item) - ((index + salt) % 3) * 0.01,
  }));
  ranked.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  return ranked[0].item;
}

export function typeLabel(type) {
  if (type === "audiobook" || type === "chapter") return "Audiobook chapter";
  if (type === "episode") return "Podcast";
  return "Song";
}
