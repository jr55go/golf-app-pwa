import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../server/db.js";

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

function runCurator(dir, env) {
  return new Promise((resolve) => {
    const child = spawn("python3", ["curator/curate.py", dir], {
      cwd: path.join(path.dirname(new URL(import.meta.url).pathname), ".."),
      env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("the Python curator builds a feed from mocked APIs and does not listen on a port", async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (url.pathname === "/trivia") {
      res.end(JSON.stringify({ results: [{ question: "Which golf club starts most holes from the tee?", incorrect_answers: ["Putter"], correct_answer: "Driver", category: "Sports" }] }));
      return;
    }
    if (url.pathname === "/daily" || url.pathname === "/next") {
      res.end(JSON.stringify({ puzzle: { id: "mock1", fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", rating: 1400, themes: ["mate"], solution: ["e1e8"] } }));
      return;
    }
    if (url.pathname === "/nasa") {
      res.end(JSON.stringify([{ title: "Earth wind and weather over the horizon", explanation: "A weather and wind view of Earth.", media_type: "image", hdurl: "https://example.test/sky.jpg", permalink: "https://example.test/apod" }]));
      return;
    }
    if (url.pathname === "/openverse") {
      const query = url.searchParams.get("q") || "golf";
      res.end(JSON.stringify({ results: [{ url: "https://example.test/photo.jpg", thumbnail: "https://example.test/photo.jpg", title: `${query} golf water meal stretch`, tags: [{ name: "golf" }, { name: "water" }], creator: "Mock", license: "cc0", foreign_landing_url: "https://example.test/photo" }] }));
      return;
    }
    if (url.pathname === "/music") {
      res.end(JSON.stringify({ recordings: [{ title: "Mock étude", "artist-credit": [{ name: "Mock Artist" }], releases: [{ title: "Mock album" }] }] }));
      return;
    }
    if (url.pathname === "/oembed") {
      res.end(JSON.stringify({ title: "Deep Focus", thumbnail_url: "https://example.test/album.jpg" }));
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-curator-"));
  const db = openDatabase(dir);
  db.close();

  const result = await runCurator(dir, {
    ...process.env,
    TZ: "America/Phoenix",
    KEEP_NOW: "2026-06-01T16:00:00-07:00",
    KEEP_TRIVIA_URL: `${base}/trivia`,
    KEEP_LICHESS_DAILY_URL: `${base}/daily`,
    KEEP_LICHESS_NEXT_URL: `${base}/next`,
    KEEP_NASA_URL: `${base}/nasa`,
    KEEP_OPENVERSE_URL: `${base}/openverse`,
    KEEP_MUSICBRAINZ_URL: `${base}/music`,
    KEEP_SPOTIFY_OEMBED_URL: `${base}/oembed`,
    SPOTIFY_API_KEY: "",
    SPOTIFY_CLIENT_ID: "",
    SPOTIFY_CLIENT_SECRET: "",
  });
  server.close();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /curator wrote 66 cards/);

  const check = openDatabase(dir);
  const cards = check.prepare("SELECT kind, payload FROM feed_cards WHERE date = '2026-06-01'").all();
  assert.equal(cards.length, 66);
  const parsed = cards.map((card) => ({ kind: card.kind, payload: JSON.parse(card.payload) }));
  const sources = new Set(parsed.map((card) => card.payload.source));
  assert.equal(sources.has("Lichess"), true);
  assert.equal(sources.has("NASA"), true);
  assert.equal(sources.has("Openverse"), true);
  assert.equal(sources.has("MusicBrainz") || sources.has("Spotify"), true);
  const joined = check.prepare(`
    SELECT e.title, c.kind, c.payload
    FROM feed_cards c JOIN elements e ON e.id = c.element_id
    WHERE c.date = '2026-06-01'
  `).all();
  for (const row of joined) {
    const payload = JSON.parse(row.payload);
    if (payload.source === "NASA") {
      assert.match(row.title, /Environmental assessment|Faith and gratitude/);
    }
    if (row.title === "Nutrition") assert.notEqual(payload.source, "NASA");
  }
  check.close();
});

test("the curator caps runtime, survives 429s, and writes partial results", async () => {
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith("/slow")) {
      return;
    }
    res.statusCode = 429;
    res.setHeader("Retry-After", "120");
    res.end("slow down");
  });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-curator-cap-"));
  const db = openDatabase(dir);
  db.close();

  const started = Date.now();
  const result = await runCurator(dir, {
    ...process.env,
    TZ: "America/Phoenix",
    KEEP_NOW: "2026-06-01T16:00:00-07:00",
    KEEP_CURATOR_MAX_SECONDS: "3",
    KEEP_TRIVIA_URL: `${base}/slow`,
    KEEP_LICHESS_DAILY_URL: `${base}/429`,
    KEEP_LICHESS_NEXT_URL: `${base}/429`,
    KEEP_NASA_URL: `${base}/429`,
    KEEP_OPENVERSE_URL: `${base}/429`,
    KEEP_MUSICBRAINZ_URL: `${base}/429`,
    KEEP_SPOTIFY_OEMBED_URL: `${base}/429`,
    SPOTIFY_API_KEY: "",
    SPOTIFY_CLIENT_ID: "",
    SPOTIFY_CLIENT_SECRET: "",
  });
  const elapsed = Date.now() - started;
  server.close();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(elapsed < 8000, true, `curator ran ${elapsed}ms`);
  assert.match(result.stdout, /curator wrote \d+ cards/);

  const check = openDatabase(dir);
  const cards = check.prepare("SELECT COUNT(*) AS n FROM feed_cards WHERE date = '2026-06-01'").get().n;
  assert.equal(cards, 66);
  check.close();
});

