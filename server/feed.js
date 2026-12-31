import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { now } from "./clock.js";
import { getSetting } from "./db.js";
import { dateInZone } from "./time.js";
import { assignKinds, isCuriosity, payloadFor, rankElements, refreshContentCache } from "./curator.js";
import { CENTRAL_GOAL, kindFor } from "./harada.js";
import { refreshSoloistStatus, spotifyStatus } from "./soloist.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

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
    payload: JSON.parse(row.payload),
    element,
    actions,
  };
}

function runPythonCurator(dataDir) {
  if (process.env.KEEP_CURATOR_OFFLINE === "1") return;
  const script = path.join(ROOT, "curator", "curate.py");
  spawnSync("python3", [script, dataDir], {
    timeout: 300000,
    env: process.env,
    stdio: "ignore",
  });
}

function cardNeedsContent(card, element) {
  const payload = JSON.parse(card.payload);
  if (payload.source === "NASA" && !isCuriosity(element?.title || "")) return true;
  if (card.kind === "science" && !isCuriosity(element?.title || "")) return true;
  if (card.kind === "music" && !payload.uri) return true;
  if (["science", "music", "chess", "image"].includes(card.kind) && (!payload.source || payload.source === "Keep") && payload.layout !== "type") return true;
  return card.kind === "reflection" && /^What would a committed rep/.test(payload.prompt || "");
}

async function refillFallbackCards(db) {
  if (process.env.KEEP_CURATOR_OFFLINE === "1") return;
  const date = todayDate(db);
  const cards = db.prepare("SELECT * FROM feed_cards WHERE date = ? AND status = 'active'").all(date);
  const elements = new Map(cards.map((card) => [card.id, db.prepare("SELECT id, title, pillar_id FROM elements WHERE id = ?").get(card.element_id)]));
  if (!cards.some((card) => cardNeedsContent(card, elements.get(card.id)))) return;
  const content = await refreshContentCache(db);
  const update = db.prepare("UPDATE feed_cards SET kind = ?, payload = ? WHERE id = ?");
  cards.forEach((card, index) => {
    const elementRow = elements.get(card.id);
    if (!cardNeedsContent(card, elementRow)) return;
    const pillar = elementRow ? db.prepare("SELECT name FROM pillars WHERE id = ?").get(elementRow.pillar_id) : null;
    const element = elementRow ? { ...elementRow, pillar: pillar?.name || "" } : null;
    if (!element) return;
    const kind = kindFor(element.title, index);
    const payload = payloadFor(kind, content, index, element);
    if (payload.source === "Keep" && kind !== "reflection" && kind !== "challenge" && payload.layout !== "type") return;
    update.run(payload.kind, JSON.stringify(payload), card.id);
  });
}

export async function ensureTodayFeed(db, dataDir) {
  const date = todayDate(db);
  const existing = db.prepare("SELECT date FROM feed_days WHERE date = ?").get(date);
  if (existing) {
    await refillFallbackCards(db);
    return date;
  }
  runPythonCurator(dataDir);
  if (db.prepare("SELECT date FROM feed_days WHERE date = ?").get(date)) return date;
  const content = await refreshContentCache(db);
  const ranked = assignKinds(rankElements(db));
  db.prepare("INSERT INTO feed_days (date, created_at, refresh_count) VALUES (?, ?, 0)").run(date, new Date().toISOString());
  const insert = db.prepare(`
    INSERT INTO feed_cards (date, element_id, position, kind, payload, status)
    VALUES (?, ?, ?, ?, ?, 'active')
  `);
  ranked.forEach((element, index) => {
    const payload = payloadFor(element.kind, content, index, element);
    insert.run(date, element.id, index, payload.kind, JSON.stringify(payload));
  });
  return date;
}

export function feedView(db) {
  const date = todayDate(db);
  const day = db.prepare("SELECT * FROM feed_days WHERE date = ?").get(date);
  const cards = db.prepare("SELECT * FROM feed_cards WHERE date = ? AND status = 'active' ORDER BY position, id").all(date).map((row) => cardFromRow(db, row));
  const total = db.prepare("SELECT COUNT(*) AS n FROM elements").get().n;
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
    total,
    touched,
    cards,
  };
}

export async function bootstrap(db, dataDir) {
  await ensureTodayFeed(db, dataDir);
  await refreshSoloistStatus(dataDir);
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
  const nextCount = day.refresh_count + 1;
  const shuffled = [...active];
  let seed = nextCount * 1103515245 + date.split("-").join("");
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    const j = seed % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const update = db.prepare("UPDATE feed_cards SET position = ? WHERE id = ?");
  shuffled.forEach((card, index) => update.run(index, card.id));
  db.prepare("UPDATE feed_days SET refresh_count = ? WHERE date = ?").run(nextCount, date);
  return feedView(db);
}

export function completeCard(db, cardId, body = {}) {
  const date = todayDate(db);
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(cardId);
  if (!card || card.date !== date) throw httpError(404, "That card is not in today's feed.");
  if (card.status === "done") return feedView(db);
  const actionId = body.actionId ? Number(body.actionId) : null;
  if (actionId) {
    const action = db.prepare("SELECT id FROM actions WHERE id = ? AND element_id = ?").get(actionId, card.element_id);
    if (!action) throw httpError(400, "Choose an action that belongs to this goal.");
  }
  const completedAt = new Date().toISOString();
  db.prepare("UPDATE feed_cards SET status = 'done', action_id = ?, completed_at = ? WHERE id = ?").run(actionId, completedAt, cardId);
  db.prepare("INSERT INTO goal_completions (date, element_id, action_id, card_id, note, completed_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    date,
    card.element_id,
    actionId,
    cardId,
    body.note ? String(body.note).slice(0, 500) : null,
    completedAt
  );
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

export function historyView(db) {
  const rows = db.prepare(`
    SELECT c.date, c.completed_at AS completedAt, c.note, e.title AS goal, p.name AS pillar, a.title AS action
    FROM goal_completions c
    JOIN elements e ON e.id = c.element_id
    JOIN pillars p ON p.id = e.pillar_id
    LEFT JOIN actions a ON a.id = c.action_id
    ORDER BY c.completed_at DESC
    LIMIT 80
  `).all();
  const byElement = db.prepare(`
    SELECT e.id, e.title, p.name AS pillar, COUNT(c.id) AS completions
    FROM elements e
    JOIN pillars p ON p.id = e.pillar_id
    LEFT JOIN goal_completions c ON c.element_id = e.id
    GROUP BY e.id
    ORDER BY completions DESC, p.sort_order, e.sort_order
  `).all();
  return { recent: rows, byElement };
}
