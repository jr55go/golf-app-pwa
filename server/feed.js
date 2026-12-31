import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { now } from "./clock.js";
import { getSetting } from "./db.js";
import { dateInZone } from "./time.js";
import { refreshContentCache } from "./curator.js";
import { CENTRAL_GOAL } from "./harada.js";
import { applyDailyPlan, dayPlanIsCurrent, swapCard, weekSettings } from "./plan.js";
import { awardCompletion, gameView, weeklySummary } from "./game.js";

import { clearLock, lockState, resetStream } from "./stream.js";
import { spotifyStatus } from "./soloist.js";
import { zonedParts } from "./time.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let curatorChild = null;

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function todayDate(db) {
  return dateInZone(now(), getSetting(db, "timezone") || "America/Phoenix");
}

function cardFromRow(db, row) {
  const element = db.prepare(`
    SELECT e.id, e.title, e.developed, p.name AS pillar
    FROM elements e JOIN pillars p ON p.id = e.pillar_id
    WHERE e.id = ?
  `).get(row.element_id);
  const actions = db.prepare("SELECT id, title FROM actions WHERE element_id = ? ORDER BY sort_order").all(row.element_id);
  return {
    id: row.id,
    date: row.date,
    position: row.position,
    kind: row.kind,
    status: row.status,
    actionId: row.action_id,
    plannedStart: row.planned_start,
    plannedEnd: row.planned_end,
    swapped: Boolean(row.swapped),
    payload: JSON.parse(row.payload),
    element,
    actions,
  };
}

function lockPath(dataDir) {
  return path.join(dataDir, "curator.lock");
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function curatorBusy(dataDir) {
  if (curatorChild && curatorChild.exitCode === null) return true;
  const file = lockPath(dataDir);
  if (!fs.existsSync(file)) return false;
  const pid = Number(fs.readFileSync(file, "utf8").trim());
  if (pidAlive(pid)) return true;
  try {
    fs.unlinkSync(file);
  } catch {
    // A concurrent curator may already have replaced the stale lock.
  }
  return false;
}

export function kickCurator(dataDir) {
  if (process.env.KEEP_CURATOR_OFFLINE === "1" || process.env.KEEP_SKIP_CURATOR === "1") return;
  if (curatorBusy(dataDir)) return;
  const script = path.join(ROOT, "curator", "curate.py");
  const child = spawn("python3", [script, dataDir], {
    env: process.env,
    stdio: "ignore",
    detached: true,
  });
  child.unref();
  curatorChild = child;
  child.on("exit", () => {
    if (curatorChild === child) curatorChild = null;
  });
}

async function buildFeedFromCache(db, date) {
  await refreshContentCache(db, { offline: true });
  applyDailyPlan(db, date);
}

export async function ensureTodayFeed(db, dataDir) {
  const date = todayDate(db);
  const existing = db.prepare("SELECT date FROM feed_days WHERE date = ?").get(date);
  if (!existing) {
    await buildFeedFromCache(db, date);
    kickCurator(dataDir);
  } else {
    if (!dayPlanIsCurrent(db, date)) applyDailyPlan(db, date);
  }
  return date;
}

export function feedView(db) {
  const date = todayDate(db);
  const day = db.prepare("SELECT * FROM feed_days WHERE date = ?").get(date);
  const cards = db.prepare("SELECT * FROM feed_cards WHERE date = ? AND status = 'active' ORDER BY position, id").all(date).map((row) => cardFromRow(db, row));
  const elementTotal = db.prepare("SELECT COUNT(*) AS n FROM elements").get().n;
  const assigned = db.prepare("SELECT COUNT(*) AS n FROM feed_cards WHERE date = ?").get(date).n;
  const developed = db.prepare("SELECT COUNT(*) AS n FROM elements WHERE developed = 1").get().n;
  const doneToday = db.prepare("SELECT COUNT(*) AS n FROM feed_cards WHERE date = ? AND status = 'done'").get(date).n;
  const touched = db.prepare("SELECT COUNT(DISTINCT element_id) AS n FROM goal_completions").get().n;
  return {
    date,
    timezone: getSetting(db, "timezone") || "America/Phoenix",
    centralGoal: getSetting(db, "central_goal") || CENTRAL_GOAL,
    refreshCount: day?.refresh_count || 0,
    remaining: cards.length,
    doneToday,
    developed,
    total: assigned,
    elementTotal,
    touched,
    cards,
    week: { ...weekSettings(db), skipThreshold: gameView(db).skipThreshold },
    upNextId: cards[0]?.id || null,
    game: gameView(db),
    lock: lockState(db),
  };
}

export async function bootstrap(db, dataDir) {
  await ensureTodayFeed(db, dataDir);
  return {
    feed: feedView(db),
    map: mapView(db),
    history: historyView(db),
    spotify: spotifyStatus(),
  };
}

export function refreshFeed(db) {
  const date = todayDate(db);
  const day = db.prepare("SELECT * FROM feed_days WHERE date = ?").get(date);
  if (!day) throw httpError(409, "Today's feed is not ready yet.");
  const active = db.prepare("SELECT id FROM feed_cards WHERE date = ? AND status = 'active' ORDER BY position, id").all(date);
  resetStream(db, date);
  db.prepare("UPDATE feed_days SET refresh_count = refresh_count + 1 WHERE date = ?").run(date);
  return feedView(db);
}

function valuesFor(payload, body) {
  const raw = body.values && typeof body.values === "object" ? body.values : {};
  const widget = payload.widget || payload.checkin || "";
  if (widget === "ounces") return { ounces: Number(raw.ounces) || 0 };
  if (widget === "sets") return { sets: Number(raw.sets || raw.reps) || 0 };
  if (widget === "score") return { makes: Number(raw.makes ?? raw.score) || 0, attempts: Number(raw.attempts) || 0 };
  if (widget === "scenario" || widget === "quiz") return { choice: String(raw.choice || raw.trivia || raw.scenario || "") };
  if (widget === "journal" || widget === "gratitude" || widget === "reframe") {
    const text = raw.text || raw.note || (Array.isArray(raw.gratitude) ? raw.gratitude.filter(Boolean).join(" · ") : "") || raw.reframe?.cue || "";
    return { text: String(text).slice(0, 280) };
  }
  if (widget === "listen") return { listenSeconds: Number(raw.listenSeconds) || 0 };
  if (widget === "plate" || widget === "fact" || widget === "recipe" || widget === "checklist") return { text: String(raw.text || "checked").slice(0, 280) };
  if (raw.reps) return { reps: Number(raw.reps) || 0 };
  return {};
}

function phoenixStamp(date = now()) {
  const zone = "America/Phoenix";
  const parts = zonedParts(date, zone);
  const stamp = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}T${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}:${String(parts.second).padStart(2, "0")}-07:00`;
  return stamp;
}

export function completeCard(db, cardId, body = {}) {
  const date = todayDate(db);
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(cardId);
  if (!card || card.date !== date) throw httpError(404, "That card is not in today's feed.");
  if (card.status === "done") return feedView(db);
  const payload = JSON.parse(card.payload);
  const actionTitle = payload.what || payload.prompt || "";
  const action = db.prepare("SELECT id FROM actions WHERE element_id = ? ORDER BY sort_order LIMIT 1").get(card.element_id);
  const completedAt = phoenixStamp(now());
  const values = valuesFor(payload, body);
  if (body.note) values.note = String(body.note).slice(0, 500);
  if (body.quick) values.quick = true;
  db.prepare("UPDATE feed_cards SET status = 'done', action_id = ?, completed_at = ? WHERE id = ?").run(action?.id || null, completedAt, cardId);
  const credited = (payload.elements || []).map((item) => item.id).filter(Boolean);
  const elementIds = credited.length ? credited : [card.element_id];
  const insertCompletion = db.prepare(`
    INSERT INTO goal_completions (date, element_id, action_id, card_id, note, completed_at, action_title, planned_start, planned_end, values_json, timezone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const elementId of elementIds) {
    const elementAction = db.prepare("SELECT id FROM actions WHERE element_id = ? ORDER BY sort_order LIMIT 1").get(elementId);
    insertCompletion.run(
      date,
      elementId,
      elementAction?.id || action?.id || null,
      cardId,
      body.note ? String(body.note).slice(0, 500) : null,
      completedAt,
      actionTitle,
      card.planned_start || payload.when || "",
      card.planned_end || payload.when || "",
      JSON.stringify(values),
      "America/Phoenix"
    );
  }
  const element = db.prepare(`
    SELECT p.name AS pillar FROM elements e JOIN pillars p ON p.id = e.pillar_id WHERE e.id = ?
  `).get(card.element_id);
  const award = awardCompletion(db, { payload, pillar: element?.pillar, quick: Boolean(body.quick) });
  values.xp = award.gained;
  db.prepare("UPDATE goal_completions SET values_json = ? WHERE card_id = ? AND date = ?").run(JSON.stringify(values), cardId, date);
  clearLock(db, cardId);
  return feedView(db);
}

export function undoCard(db, cardId) {
  const date = todayDate(db);
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(cardId);
  if (!card || card.date !== date) throw httpError(404, "That card is not in today's feed.");
  if (card.status !== "done") return feedView(db);
  db.prepare("UPDATE feed_cards SET status = 'active', completed_at = NULL WHERE id = ?").run(cardId);
  db.prepare("DELETE FROM goal_completions WHERE card_id = ? AND date = ?").run(cardId, date);
  return feedView(db);
}

export function dayCompleteView(db, date = todayDate(db)) {
  const assigned = db.prepare("SELECT COUNT(*) AS n FROM feed_cards WHERE date = ?").get(date).n;
  const active = db.prepare("SELECT COUNT(*) AS n FROM feed_cards WHERE date = ? AND status = 'active'").get(date).n;
  const locked = db.prepare("SELECT COUNT(*) AS n FROM card_skips WHERE date = ? AND locked = 1").get(date).n;
  if (!assigned || active || locked) return null;
  const rows = db.prepare(`
    SELECT c.card_id AS cardId, c.completed_at AS completedAt, c.action_title AS actionTitle, c.values_json AS valuesJson, e.title AS goal
    FROM goal_completions c
    JOIN elements e ON e.id = c.element_id
    WHERE c.date = ?
    ORDER BY c.completed_at ASC, c.id ASC
  `).all(date);
  const items = [];
  const seen = new Set();
  let xpToday = 0;
  for (const row of rows) {
    const key = row.cardId || `${row.completedAt}:${row.actionTitle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let values = {};
    try { values = JSON.parse(row.valuesJson || "{}"); } catch { values = {}; }
    xpToday += Number(values.xp) || 0;
    const card = row.cardId ? db.prepare("SELECT payload FROM feed_cards WHERE id = ?").get(row.cardId) : null;
    let headline = row.actionTitle || row.goal;
    try { headline = JSON.parse(card?.payload || "{}").headline || headline; } catch { /* keep title */ }
    items.push({ cardId: row.cardId, goal: row.goal, headline, completedAt: row.completedAt });
  }
  const fillerXp = db.prepare("SELECT COUNT(*) AS n FROM filler_xp WHERE date = ?").get(date).n * 5;
  const covered = db.prepare("SELECT COUNT(DISTINCT element_id) AS n FROM goal_completions WHERE date = ?").get(date).n;
  const game = gameView(db);
  return {
    date,
    done: assigned,
    total: assigned,
    xpToday: xpToday + fillerXp,
    streak: game.streak,
    combo: game.combo,
    level: game.level,
    levelProgress: game.levelProgress,
    levelXp: game.levelXp,
    covered,
    elementTotal: db.prepare("SELECT COUNT(*) AS n FROM elements").get().n,
    resetLabel: "Tomorrow's list arrives at midnight.",
    items,
  };
}

export function swapTodayCard(db, cardId) {
  const date = todayDate(db);
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(cardId);
  if (!card || card.date !== date) throw httpError(404, "That card is not in today's feed.");
  swapCard(db, cardId);
  return feedView(db);
}

export function mapView(db) {
  const pillars = db.prepare("SELECT id, name FROM pillars ORDER BY sort_order").all();
  const total = db.prepare("SELECT COUNT(*) AS n FROM elements").get().n;
  const touched = db.prepare("SELECT COUNT(DISTINCT element_id) AS n FROM goal_completions").get().n;
  return {
    centralGoal: getSetting(db, "central_goal") || CENTRAL_GOAL,
    total,
    touched,
    pillars: pillars.map((pillar) => ({
      ...pillar,
      goals: db.prepare(`
        SELECT e.id, e.title, e.developed,
          (SELECT COUNT(*) FROM goal_completions c WHERE c.element_id = e.id) AS completions
        FROM elements e WHERE e.pillar_id = ? ORDER BY e.sort_order
      `).all(pillar.id).map((goal) => ({ ...goal, developed: Boolean(goal.developed) })),
    })),
  };
}

export function setDeveloped(db, elementId, developed) {
  const element = db.prepare("SELECT id FROM elements WHERE id = ?").get(elementId);
  if (!element) throw httpError(404, "Goal not found.");
  db.prepare("UPDATE elements SET developed = ? WHERE id = ?").run(developed ? 1 : 0, elementId);
  return mapView(db);
}

export function historyView(db, date = "") {
  const day = date || todayDate(db);
  const rows = db.prepare(`
    SELECT c.card_id AS cardId, c.date, c.completed_at AS completedAt, c.note, c.action_title AS actionTitle, c.planned_start AS plannedStart,
      c.values_json AS valuesJson, e.title AS goal, p.name AS pillar, a.title AS action
    FROM goal_completions c
    JOIN elements e ON e.id = c.element_id
    JOIN pillars p ON p.id = e.pillar_id
    LEFT JOIN actions a ON a.id = c.action_id
    WHERE c.date = ?
    ORDER BY c.completed_at ASC, c.id ASC
  `).all(day);
  const grouped = [];
  const byCard = new Map();
  for (const row of rows) {
    const key = row.cardId || `${row.completedAt}:${row.actionTitle}`;
    if (!byCard.has(key)) {
      const item = {
        ...row,
        action: row.actionTitle || row.action,
        values: row.valuesJson ? JSON.parse(row.valuesJson) : {},
        goals: [row.goal],
      };
      byCard.set(key, item);
      grouped.push(item);
    } else {
      byCard.get(key).goals.push(row.goal);
    }
  }
  for (const item of grouped) item.goal = item.goals.join(" · ");
  const assigned = db.prepare("SELECT COUNT(*) AS n FROM feed_cards WHERE date = ?").get(day).n;
  const stamps = rows.map((row) => row.completedAt).filter(Boolean);
  const byElement = db.prepare(`
    SELECT e.id, e.title, p.name AS pillar, COUNT(c.id) AS completions
    FROM elements e
    JOIN pillars p ON p.id = e.pillar_id
    LEFT JOIN goal_completions c ON c.element_id = e.id
    GROUP BY e.id
    ORDER BY completions DESC, p.sort_order, e.sort_order
  `).all();
  return {
    date: day,
    recent: grouped,
    byElement,
    summary: {
      completed: grouped.length,
      total: assigned,
      first: stamps[0] || "",
      last: stamps[stamps.length - 1] || "",
    },
    week: weeklySummary(db, day),
    game: gameView(db),
  };
}
