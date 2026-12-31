import { isoNow } from "./clock.js";
import { kindFor } from "./harada.js";

const UA = "KeepHarada/1.0 (personal development PWA)";

function decode(text) {
  return String(text || "")
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function getJson(url, headers = {}) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(8000) });
      if ((res.status === 429 || res.status === 503) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`${url} ${res.status}`);
      return res.json();
    } catch (err) {
      lastError = err;
      if (attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

function stripHtml(value) {
  return decode(String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function readCache(db, key) {
  const row = db.prepare("SELECT payload FROM content_cache WHERE key = ?").get(key);
  return row ? JSON.parse(row.payload) : null;
}

function writeCache(db, key, payload) {
  db.prepare(
    "INSERT INTO content_cache (key, fetched_at, payload) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET fetched_at = excluded.fetched_at, payload = excluded.payload"
  ).run(key, isoNow(), JSON.stringify(payload));
}

async function spotifyToken() {
  const direct = process.env.SPOTIFY_ACCESS_TOKEN || "";
  const configured = process.env.SPOTIFY_API_KEY || "";
  // spak_ keys authenticate Spotify Soloist. They are not Web API tokens.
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

async function fetchTrivia() {
  const rows = [];
  for (const category of [21, 17, 9]) {
    let data;
    try {
      data = await getJson(`https://opentdb.com/api.php?amount=8&category=${category}&type=multiple`);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 5100));
      continue;
    }
    for (const row of data.results || []) {
      const choices = [...row.incorrect_answers, row.correct_answer].map(decode).sort();
      rows.push({
        question: decode(row.question),
        choices,
        answer: decode(row.correct_answer),
        category: decode(row.category),
        source: "Open Trivia DB",
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 5100));
  }
  return rows;
}

async function fetchChess() {
  const daily = await getJson("https://lichess.org/api/puzzle/daily", { Accept: "application/json" });
  const puzzles = [daily];
  for (let i = 0; i < 3; i += 1) {
    try {
      puzzles.push(await getJson("https://lichess.org/api/puzzle/next", { Accept: "application/json" }));
    } catch {
      break;
    }
  }
  return puzzles.map((row) => ({
    id: row.puzzle?.id,
    fen: row.puzzle?.fen,
    rating: row.puzzle?.rating,
    themes: row.puzzle?.themes || [],
    solution: row.puzzle?.solution || [],
    source: "Lichess",
    url: row.puzzle?.id ? `https://lichess.org/training/${row.puzzle.id}` : "https://lichess.org/training",
  })).filter((row) => row.fen);
}

async function fetchNasa() {
  const data = await getJson("https://science.nasa.gov/wp-json/wp/v2/apod-basic?per_page=3");
  const rows = Array.isArray(data) ? data : [data];
  return rows.filter((row) => row?.title).map((row) => ({
    title: row.title,
    explanation: stripHtml(row.explanation).slice(0, 280),
    imageUrl: row.media_type === "video" ? "" : (row.hdurl || ""),
    source: "NASA",
    url: row.permalink || row.url || "https://science.nasa.gov/apod/",
  }));
}

async function fetchOpenverse(query) {
  const data = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=3`);
  return (data.results || []).filter((row) => row.url).map((row) => ({
    imageUrl: row.url,
    caption: row.title || query,
    credit: row.creator || "Openverse",
    license: row.license || "",
    source: "Openverse",
    url: row.foreign_landing_url || row.url,
  }));
}

async function fetchWikimedia(query) {
  const search = await getJson(
    `https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srnamespace=6&srlimit=4&format=json`
  );
  const titles = (search.query?.search || []).map((row) => row.title).filter(Boolean);
  if (!titles.length) return [];
  const data = await getJson(
    `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join("|"))}&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1200&format=json`
  );
  return Object.values(data.query?.pages || {}).flatMap((page) => {
    const info = page.imageinfo?.[0];
    const url = info?.thumburl || info?.url;
    if (!url || !/^image\/(jpeg|png|webp)$/i.test(info?.mime || "")) return [];
    const meta = info.extmetadata || {};
    return [{
      imageUrl: url,
      caption: page.title?.replace(/^File:/, "") || query,
      credit: stripHtml(meta.Artist?.value || "Wikimedia Commons"),
      license: stripHtml(meta.LicenseShortName?.value || ""),
      source: "Wikimedia Commons",
      url: info.descriptionurl || url,
    }];
  });
}

async function fetchNasaImages() {
  const nasa = await getJson("https://images-api.nasa.gov/search?q=earth&media_type=image&page_size=6");
  const images = [];
  for (const item of nasa.collection?.items || []) {
    const href = item.links?.find((link) => link.href)?.href;
    if (!href) continue;
    images.push({
      imageUrl: href,
      caption: item.data?.[0]?.title || "NASA image",
      credit: "NASA",
      license: "NASA",
      source: "NASA",
      url: href,
    });
  }
  return images;
}

async function fetchImages() {
  const queries = ["golf course", "golf swing", "putting green", "chess board"];
  const images = [];
  for (const query of queries) {
    try {
      images.push(...await fetchOpenverse(query));
    } catch {
      // Openverse rate-limits anonymous clients. Keep going and fill from the other libraries.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (images.length) return images;
  for (const query of queries) {
    try {
      images.push(...await fetchWikimedia(query));
    } catch {
      // Wikimedia is the backup when Openverse is unavailable.
    }
  }
  if (images.length) return images;
  return fetchNasaImages();
}

async function fetchMusic() {
  const token = await spotifyToken();
  if (token) {
    try {
      const data = await getJson("https://api.spotify.com/v1/search?q=focus%20instrumental&type=track,album,artist,playlist&limit=6", {
        Authorization: `Bearer ${token}`,
      });
      const tracks = (data.tracks?.items || []).map((track) => ({
        title: track.name,
        artist: (track.artists || []).map((artist) => artist.name).join(", "),
        album: track.album?.name || "",
        artwork: track.album?.images?.[0]?.url || "",
        url: track.external_urls?.spotify || "",
        source: "Spotify",
      }));
      for (const album of data.albums?.items || []) {
        tracks.push({
          title: album.name,
          artist: (album.artists || []).map((artist) => artist.name).join(", "),
          album: album.name,
          artwork: album.images?.[0]?.url || "",
          url: album.external_urls?.spotify || "",
          source: "Spotify",
        });
      }
      for (const playlist of data.playlists?.items || []) {
        if (!playlist) continue;
        tracks.push({
          title: playlist.name,
          artist: playlist.owner?.display_name || "Spotify",
          album: "",
          artwork: playlist.images?.[0]?.url || "",
          url: playlist.external_urls?.spotify || "",
          source: "Spotify",
        });
      }
      if (tracks.length) return tracks;
    } catch {
      // Soloist keys cannot search the catalog. Use MusicBrainz metadata and a Spotify link.
    }
  }
  try {
    const data = await getJson("https://musicbrainz.org/ws/2/recording/?query=tag:instrumental&limit=8&fmt=json");
    const tracks = (data.recordings || []).map((row) => {
      const artist = (row["artist-credit"] || []).map((credit) => credit.name).join(", ");
      return {
        title: row.title,
        artist,
        artwork: "",
        url: `https://open.spotify.com/search/${encodeURIComponent(`${row.title} ${artist}`)}`,
        source: "MusicBrainz",
      };
    }).filter((row) => row.title);
    if (tracks.length) return tracks;
  } catch {
    // MusicBrainz is often briefly unavailable. Use the public iTunes catalog next.
  }
  const itunes = await getJson("https://itunes.apple.com/search?term=focus%20instrumental&entity=song&limit=8");
  return (itunes.results || []).map((row) => ({
    title: row.trackName,
    artist: row.artistName,
    artwork: row.artworkUrl100 || "",
    url: `https://open.spotify.com/search/${encodeURIComponent(`${row.trackName} ${row.artistName}`)}`,
    source: "iTunes",
  })).filter((row) => row.title);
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
    url: "https://lichess.org/training",
  }],
  science: [{
    title: "Look up, then come back to the next shot",
    explanation: "Curiosity is a recovery skill. A short look at a real sky image is enough. Then return to the next committed action.",
    imageUrl: "",
    source: "Keep",
    url: "https://apod.nasa.gov/",
  }],
  images: [],
  music: [{
    title: "Practice with one steady track",
    artist: "Choose a song you already use for focus",
    artwork: "",
    url: "https://open.spotify.com/search/focus%20instrumental",
    source: "Keep",
  }],
};

export async function refreshContentCache(db, { offline = false } = {}) {
  if (offline || process.env.KEEP_CURATOR_OFFLINE === "1") {
    return {
      trivia: readCache(db, "trivia") || FALLBACK.trivia,
      chess: readCache(db, "chess") || FALLBACK.chess,
      science: readCache(db, "science") || FALLBACK.science,
      images: readCache(db, "images") || FALLBACK.images,
      music: readCache(db, "music") || FALLBACK.music,
    };
  }
  const jobs = [
    ["trivia", fetchTrivia, FALLBACK.trivia],
    ["chess", fetchChess, FALLBACK.chess],
    ["science", fetchNasa, FALLBACK.science],
    ["images", fetchImages, FALLBACK.images],
    ["music", fetchMusic, FALLBACK.music],
  ];
  const out = {};
  for (const [key, fetcher, fallback] of jobs) {
    try {
      const payload = await fetcher();
      if (payload?.length) {
        writeCache(db, key, payload);
        out[key] = payload;
        continue;
      }
    } catch {
      // Keep the last good cache when a source is down or rate-limited.
    }
    out[key] = readCache(db, key) || fallback;
  }
  return out;
}

function pick(list, index) {
  if (!list?.length) return null;
  return list[index % list.length];
}

export function payloadFor(kind, content, index, element) {
  if (kind === "trivia") {
    const professional = /tournament|competitive|network|coach|financial|sponsor|brand|business|equipment|career|professional/i.test(element.title);
    const bank = professional && content.trivia?.length ? content.trivia : FALLBACK.trivia;
    return { kind, ...(pick(bank, index) || FALLBACK.trivia[0]) };
  }
  if (kind === "chess") return { kind, ...(pick(content.chess, index) || FALLBACK.chess[0]) };
  if (kind === "science") return { kind, ...(pick(content.science, index) || FALLBACK.science[0]) };
  if (kind === "image") {
    const image = pick(content.images, index);
    if (image) return { kind, ...image };
    return { kind: "reflection", prompt: `What would a committed rep for ${element.title} look like today?`, source: "Keep" };
  }
  if (kind === "music") return { kind, ...(pick(content.music, index) || FALLBACK.music[0]) };
  if (kind === "challenge") {
    return { kind, prompt: `Complete one scored set for ${element.title}. Record the result before you leave the card.`, source: "Keep" };
  }
  return { kind: "reflection", prompt: `Where did ${element.title} show up today, and what is the next honest action?`, source: "Keep" };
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
