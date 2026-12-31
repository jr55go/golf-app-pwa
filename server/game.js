import { getSetting, setSetting } from "./db.js";
import { now } from "./clock.js";
import { dateInZone } from "./time.js";

const LEVEL_XP = 120;

export function skipThreshold(db) {
  const raw = Number(getSetting(db, "skip_threshold") || 3);
  if (!Number.isFinite(raw)) return 3;
  return Math.max(1, Math.min(9, Math.round(raw)));
}

export function saveSkipThreshold(db, value) {
  const next = Math.max(1, Math.min(9, Math.round(Number(value) || 3)));
  setSetting(db, "skip_threshold", String(next));
  return next;
}

function today(db) {
  return dateInZone(now(), getSetting(db, "timezone") || "America/Phoenix");
}

function addDays(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function ensurePlayer(db) {
  db.prepare(`
    INSERT OR IGNORE INTO player_state (id, xp, level, combo, streak, last_streak_date, cards_since_skip)
    VALUES (1, 0, 1, 1, 0, '', 0)
  `).run();
  return db.prepare("SELECT * FROM player_state WHERE id = 1").get();
}

export function ensureQuests(db, date = today(db)) {
  const existing = db.prepare("SELECT quest_id FROM daily_quests WHERE date = ?").all(date);
  if (existing.length) return;
  const quests = [
    ["body3", "Finish 3 Body actions", 3],
    ["noskip10", "No skips for 10 cards", 10],
    ["done5", "Finish 5 actions", 5],
  ];
  const insert = db.prepare(`
    INSERT INTO daily_quests (date, quest_id, title, target, progress, done)
    VALUES (?, ?, ?, ?, 0, 0)
  `);
  for (const [id, title, target] of quests) insert.run(date, id, title, target);
}

function levelFor(xp) {
  return Math.floor(xp / LEVEL_XP) + 1;
}

export function xpFor(payload = {}, quick = false) {
  if (quick) return 12;
  if (payload.mode === "offline" && /gym|play:/i.test(payload.what || "")) return 50;
  if (payload.mode === "offline") return 30;
  if (payload.mode === "listen") return 20;
  return 15;
}

function bumpQuest(db, date, questId, amount = 1) {
  ensureQuests(db, date);
  const row = db.prepare("SELECT * FROM daily_quests WHERE date = ? AND quest_id = ?").get(date, questId);
  if (!row || row.done) return;
  const progress = Math.min(row.target, row.progress + amount);
  db.prepare("UPDATE daily_quests SET progress = ?, done = ? WHERE date = ? AND quest_id = ?").run(
    progress,
    progress >= row.target ? 1 : 0,
    date,
    questId
  );
}

function setQuest(db, date, questId, progress) {
  ensureQuests(db, date);
  const row = db.prepare("SELECT * FROM daily_quests WHERE date = ? AND quest_id = ?").get(date, questId);
  if (!row) return;
  const next = Math.min(row.target, progress);
  db.prepare("UPDATE daily_quests SET progress = ?, done = ? WHERE date = ? AND quest_id = ?").run(
    next,
    next >= row.target ? 1 : 0,
    date,
    questId
  );
}

export function awardCompletion(db, { payload, pillar, quick = false }) {
  const date = today(db);
  const player = ensurePlayer(db);
  ensureQuests(db, date);
  const combo = Math.max(1, Number(player.combo) || 1);
  const gained = Math.round(xpFor(payload, quick) * combo);
  const xp = player.xp + gained;
  let streak = player.streak || 0;
  if (player.last_streak_date !== date) {
    streak = player.last_streak_date === addDays(date, -1) ? streak + 1 : 1;
  }
  const nextCombo = Math.min(2, Math.round((combo + 0.1) * 10) / 10);
  db.prepare(`
    UPDATE player_state
    SET xp = ?, level = ?, combo = ?, streak = ?, last_streak_date = ?, cards_since_skip = cards_since_skip + 1
    WHERE id = 1
  `).run(xp, levelFor(xp), nextCombo, streak, date);
  bumpQuest(db, date, "done5", 1);
  if (pillar === "Body") bumpQuest(db, date, "body3", 1);
  const since = db.prepare("SELECT cards_since_skip FROM player_state WHERE id = 1").get().cards_since_skip;
  setQuest(db, date, "noskip10", since);
  return { gained, combo: nextCombo, xp };
}

export function awardFiller(db) {
  const player = ensurePlayer(db);
  const gained = 5;
  const xp = player.xp + gained;
  db.prepare("UPDATE player_state SET xp = ?, level = ? WHERE id = 1").run(xp, levelFor(xp));
  return { gained, xp };
}

export function breakCombo(db) {
  const player = ensurePlayer(db);
  const date = today(db);
  db.prepare("UPDATE player_state SET combo = 1, cards_since_skip = 0 WHERE id = 1").run();
  setQuest(db, date, "noskip10", 0);
  return player.xp;
}

export function gameView(db) {
  const date = today(db);
  const player = ensurePlayer(db);
  ensureQuests(db, date);
  const into = player.xp % LEVEL_XP;
  return {
    xp: player.xp,
    level: player.level,
    combo: player.combo,
    streak: player.streak,
    levelXp: LEVEL_XP,
    levelProgress: into,
    skipThreshold: skipThreshold(db),
    quests: db.prepare("SELECT quest_id AS id, title, target, progress, done FROM daily_quests WHERE date = ?").all(date).map((row) => ({
      ...row,
      done: Boolean(row.done),
    })),
  };
}

export function weeklySummary(db, date = today(db)) {
  const start = addDays(date, -6);
  const completions = db.prepare(`
    SELECT COUNT(*) AS n FROM goal_completions WHERE date >= ? AND date <= ?
  `).get(start, date).n;
  const skips = db.prepare(`
    SELECT COALESCE(SUM(skips), 0) AS n FROM card_skips WHERE date >= ? AND date <= ?
  `).get(start, date).n;
  const days = db.prepare(`
    SELECT COUNT(DISTINCT date) AS n FROM goal_completions WHERE date >= ? AND date <= ?
  `).get(start, date).n;
  const player = ensurePlayer(db);
  const covered = new Set();
  const cards = db.prepare("SELECT element_id, payload FROM feed_cards WHERE date >= ? AND date <= ?").all(start, date);
  for (const card of cards) {
    covered.add(card.element_id);
    try {
      for (const element of JSON.parse(card.payload).elements || []) covered.add(element.id);
    } catch {
      // Ignore a damaged payload.
    }
  }
  const done = db.prepare("SELECT DISTINCT element_id FROM goal_completions WHERE date >= ? AND date <= ?").all(start, date);
  for (const row of done) covered.add(row.element_id);
  const elementTotal = db.prepare("SELECT COUNT(*) AS n FROM elements").get().n;
  return {
    start,
    end: date,
    completions,
    skips,
    activeDays: days,
    xp: player.xp,
    streak: player.streak,
    level: player.level,
    covered: covered.size,
    elementTotal,
  };
}
