import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { openDatabase } from "./db.js";
import { refreshSoloistStatus, soloistPause, soloistPlay, spotifyStatus, startSoloist } from "./soloist.js";
import { supabaseConfigured, syncSupabase } from "./supabase.js";
import {
  bootstrap,
  completeCard,
  undoCard,
  feedView,
  historyView,
  httpError,
  mapView,
  refreshFeed,
  setDeveloped,
  ensureTodayFeed,
  swapTodayCard,
} from "./feed.js";
import { applyDailyPlan, saveWeekSettings, weekSettings } from "./plan.js";
import { saveSkipThreshold } from "./game.js";
import { todayDate } from "./logic.js";
import { feedPage, interactFiller, passSlot, resetStream } from "./stream.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const dataDir =
  process.env.DATA_DIR ||
  path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "keep-accountability");
const port = Number(process.env.PORT || 18787);
const host = process.env.HOST || "127.0.0.1";

const db = openDatabase(dataDir);
if (supabaseConfigured()) {
  await syncSupabase(db, "both").catch((err) => {
    console.error("Supabase sync failed; continuing with local SQLite", err.message);
  });
}
const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "200kb" }));

function sendError(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || "Server error" });
}

function wrap(fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req, res));
    } catch (err) {
      sendError(res, err);
    }
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "keep-accountability" });
});

app.get("/api/bootstrap", wrap(async () => bootstrap(db, dataDir)));
app.get("/api/feed", wrap(async () => {
  await ensureTodayFeed(db, dataDir);
  return feedView(db);
}));
app.get("/api/feed/page", wrap(async (req) => {
  await ensureTodayFeed(db, dataDir);
  return feedPage(db, req.query.cursor, req.query.limit, req.query.browse === "1");
}));
app.post("/api/feed/pass", wrap(async (req) => {
  await ensureTodayFeed(db, dataDir);
  return passSlot(db, req.body || {});
}));
app.post("/api/feed/filler", wrap(async (req) => {
  await ensureTodayFeed(db, dataDir);
  return interactFiller(db, req.body || {});
}));
app.post("/api/feed/refresh", wrap(async () => {
  await ensureTodayFeed(db, dataDir);
  const feed = refreshFeed(db);
  if (supabaseConfigured()) await syncSupabase(db, "push").catch((err) => console.error("Supabase push failed", err.message));
  return feed;
}));
app.post("/api/cards/:id/complete", wrap(async (req) => {
  const feed = completeCard(db, Number(req.params.id), req.body || {});
  if (supabaseConfigured()) await syncSupabase(db, "push").catch((err) => console.error("Supabase push failed", err.message));
  return feed;
}));
app.post("/api/cards/:id/undo", wrap(async (req) => {
  const feed = undoCard(db, Number(req.params.id));
  resetStream(db, todayDate(db));
  if (supabaseConfigured()) await syncSupabase(db, "push").catch((err) => console.error("Supabase push failed", err.message));
  return feed;
}));
app.post("/api/cards/:id/swap", wrap(async (req) => {
  const feed = swapTodayCard(db, Number(req.params.id));
  if (supabaseConfigured()) await syncSupabase(db, "push").catch((err) => console.error("Supabase push failed", err.message));
  return feed;
}));
app.get("/api/week", wrap(() => weekSettings(db)));
app.post("/api/week", wrap(async (req) => {
  const week = saveWeekSettings(db, req.body || {});
  if (req.body?.skipThreshold != null) week.skipThreshold = saveSkipThreshold(db, req.body.skipThreshold);
  const date = todayDate(db);
  applyDailyPlan(db, date, { rebuild: true });
  resetStream(db, date);
  if (supabaseConfigured()) await syncSupabase(db, "push").catch((err) => console.error("Supabase push failed", err.message));
  return week;
}));
app.get("/api/map", wrap(() => mapView(db)));
app.post("/api/elements/:id/developed", wrap(async (req) => {
  const map = setDeveloped(db, Number(req.params.id), req.body?.developed !== false);
  if (supabaseConfigured()) await syncSupabase(db, "push").catch((err) => console.error("Supabase push failed", err.message));
  return map;
}));
app.get("/api/history", wrap((req) => historyView(db, String(req.query.date || ""))));
app.get("/api/spotify/status", wrap(async () => {
  if (process.env.KEEP_SOLOIST !== "1") return spotifyStatus();
  return Promise.race([
    refreshSoloistStatus(dataDir),
    new Promise((resolve) => setTimeout(() => resolve(spotifyStatus()), 1500)),
  ]);
}));
app.post("/api/spotify/play", wrap(async (req) => soloistPlay(req.body?.uri || "")));
app.post("/api/spotify/pause", wrap(async () => soloistPause()));

app.use(express.static(publicDir, { extensions: ["html"], maxAge: "0" }));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next(httpError(404, "Not found"));
  res.sendFile(path.join(publicDir, "index.html"));
});

app.use((err, _req, res, _next) => sendError(res, err));

app.listen(port, host, () => {
  console.log(`Keep listening on http://${host}:${port}`);
  startSoloist(dataDir).catch((err) => {
    console.error("Spotify Soloist did not start", err.message);
  });
});
