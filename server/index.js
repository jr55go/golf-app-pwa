import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { openDatabase } from "./db.js";
import {
  addDrillScore,
  archiveItem,
  bootstrap,
  completeCheck,
  completeOnboarding,
  createArea,
  createItem,
  fundView,
  historyView,
  httpError,
  itemDetail,
  listAreas,
  listItems,
  logPractice,
  markRest,
  owedPenalties,
  recentPenalties,
  resolvePenalty,
  setPracticeNote,
  settingsView,
  spendFromFund,
  startTimer,
  stopTimer,
  todayView,
  toggleDrill,
  transferPending,
  uncompleteCheck,
  updateArea,
  updateItem,
  updateSettings,
} from "./logic.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const dataDir =
  process.env.DATA_DIR ||
  path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "keep-accountability");
const port = Number(process.env.PORT || 18787);
const host = process.env.HOST || "127.0.0.1";

const db = openDatabase(dataDir);
const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "200kb" }));

function sendError(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || "Server error" });
}

function wrap(fn) {
  return (req, res) => {
    try {
      res.json(fn(req, res));
    } catch (err) {
      sendError(res, err);
    }
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "keep-accountability" });
});

app.get("/api/bootstrap", wrap(() => bootstrap(db)));
app.get("/api/today", wrap(() => todayView(db)));
app.get("/api/settings", wrap(() => settingsView(db)));
app.patch("/api/settings", wrap((req) => updateSettings(db, req.body || {})));
app.post("/api/onboarding/complete", wrap(() => completeOnboarding(db)));

app.get("/api/items", wrap(() => listItems(db, { includeArchived: true }).map((item) => itemDetail(db, item.id))));
app.post("/api/items", wrap((req) => createItem(db, req.body || {})));
app.get("/api/items/:id", wrap((req) => itemDetail(db, Number(req.params.id))));
app.patch("/api/items/:id", wrap((req) => updateItem(db, Number(req.params.id), req.body || {})));
app.post("/api/items/:id/archive", wrap((req) => archiveItem(db, Number(req.params.id), req.body?.archived !== false)));

app.get("/api/areas", wrap(() => listAreas(db, { includeArchived: true })));
app.post("/api/areas", wrap((req) => createArea(db, req.body?.name)));
app.patch("/api/areas/:id", wrap((req) => updateArea(db, Number(req.params.id), req.body || {})));

app.post("/api/today/:id/complete", wrap((req) => completeCheck(db, Number(req.params.id), req.body?.note)));
app.post("/api/today/:id/uncomplete", wrap((req) => uncompleteCheck(db, Number(req.params.id))));
app.post("/api/practice/:id/start", wrap((req) => startTimer(db, Number(req.params.id), req.body?.areaId)));
app.post("/api/practice/stop", wrap((req) => stopTimer(db, req.body?.count)));
app.post("/api/practice/:id/log", wrap((req) => logPractice(db, Number(req.params.id), req.body || {})));
app.post("/api/practice/:id/note", wrap((req) => setPracticeNote(db, Number(req.params.id), req.body?.note)));
app.post("/api/drills/:id/toggle", wrap((req) => toggleDrill(db, Number(req.params.id), Boolean(req.body?.checked))));
app.post("/api/drills/:id/score", wrap((req) => addDrillScore(db, Number(req.params.id), req.body || {})));

app.post("/api/days/rest", wrap((req) => markRest(db, req.body?.rest !== false)));

app.get("/api/penalties", wrap(() => ({ owed: owedPenalties(db), recent: recentPenalties(db) })));
app.post("/api/penalties/:id/resolve", wrap((req) => resolvePenalty(db, Number(req.params.id), req.body?.status || "done")));

app.get("/api/fund", wrap(() => fundView(db)));
app.post("/api/fund/transfer", wrap((req) => transferPending(db, req.body?.amountCents)));
app.post("/api/fund/spend", wrap((req) => spendFromFund(db, req.body?.amountCents, req.body?.note)));

app.get("/api/history", wrap(() => historyView(db)));

app.use(express.static(publicDir, { extensions: ["html"], maxAge: "0" }));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next(httpError(404, "Not found"));
  res.sendFile(path.join(publicDir, "index.html"));
});

app.use((err, _req, res, _next) => sendError(res, err));

app.listen(port, host, () => {
  console.log(`Keep listening on http://${host}:${port}`);
});
