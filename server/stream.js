import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { now } from "./clock.js";
import { getSetting } from "./db.js";
import { dateInZone, zonedParts } from "./time.js";
import { awardFiller, breakCombo, gameView, skipThreshold } from "./game.js";
import { dayCompleteView } from "./feed.js";

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILLER = JSON.parse(fs.readFileSync(path.join(ROOT, "content/filler.json"), "utf8")).items;

function todayDate(db) {
  return dateInZone(now(), getSetting(db, "timezone") || "America/Phoenix");
}

function addDays(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function phoenixMinutes() {
  const parts = zonedParts(now(), getSettingSafe());
  return parts.hour * 60 + parts.minute;
}

function getSettingSafe() {
  return "America/Phoenix";
}

function cardFromRow(db, row) {
  const element = db.prepare(`
    SELECT e.id, e.title, e.developed, p.name AS pillar
    FROM elements e JOIN pillars p ON p.id = e.pillar_id
    WHERE e.id = ?
  `).get(row.element_id);
  return {
    id: row.id,
    date: row.date,
    position: row.position,
    kind: row.kind,
    status: row.status,
    plannedStart: row.planned_start,
    plannedEnd: row.planned_end,
    payload: JSON.parse(row.payload),
    element,
  };
}

function fillerById(id) {
  return FILLER.find((item) => item.id === id) || null;
}

function lockedRow(db, date) {
  return db.prepare("SELECT * FROM card_skips WHERE date = ? AND locked = 1").get(date) || null;
}

function lockIndex(db, date) {
  const lock = lockedRow(db, date);
  if (!lock) return null;
  const slot = db.prepare(`
    SELECT idx FROM feed_stream
    WHERE date = ? AND card_id = ? AND locked = 1
    ORDER BY idx DESC LIMIT 1
  `).get(date, lock.card_id);
  return slot ? slot.idx : null;
}

function historySlots(db, date) {
  return db.prepare("SELECT * FROM feed_stream WHERE date = ? ORDER BY idx").all(date);
}

function pillarViolates(history, pillar) {
  if (!pillar) return false;
  const lastAction = [...history].reverse().find((row) => row.kind === "action");
  if (lastAction?.pillar === pillar && history[history.length - 1]?.kind === "action") return true;
  if (history[history.length - 1]?.pillar === pillar) return true;
  const window = history.slice(-5).map((row) => row.pillar).concat([pillar]);
  return window.filter((name) => name === pillar).length > 2;
}

function seenFillers(db, date) {
  const start = addDays(date, -13);
  return new Set(
    db.prepare("SELECT filler_id FROM filler_seen WHERE date >= ? AND date <= ?").all(start, date).map((row) => row.filler_id)
  );
}

function pickFiller(db, date, history) {
  const used = seenFillers(db, date);
  for (const row of history) {
    if (row.filler_id) used.add(row.filler_id);
  }
  const kinds = ["trivia", "rules", "legend", "architecture", "physics", "habit", "poll", "podcast"];
  const fillerCount = history.filter((row) => row.kind === "filler").length;
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  for (let k = 0; k < kinds.length; k += 1) {
    const kind = kinds[(fillerCount + day + k) % kinds.length];
    const pool = FILLER.filter((item) => item.kind === kind && !used.has(item.id));
    if (pool.length) return pool[(day + fillerCount) % pool.length];
  }
  return null;
}

function activeActions(db, date) {
  return db.prepare(`
    SELECT c.*, p.name AS pillar, e.title AS element_title
    FROM feed_cards c
    JOIN elements e ON e.id = c.element_id
    JOIN pillars p ON p.id = e.pillar_id
    WHERE c.date = ? AND c.status = 'active'
  `).all(date).map((row) => ({
    ...row,
    payload: JSON.parse(row.payload),
  }));
}

function actionScore(card, history, minute) {
  const start = Number(card.payload.startMin) || 0;
  const duration = Number(card.payload.durationMin) || 30;
  let score = 0;
  if (start <= minute && minute <= start + duration + 20) score += 120;
  else if (start > minute && start <= minute + 90) score += 70;
  const lastSeen = [...history].reverse().findIndex((row) => row.card_id === card.id);
  if (lastSeen === -1) score += 40;
  else score += Math.min(30, lastSeen);
  const recent = history.slice(-6).some((row) => row.card_id === card.id);
  if (recent) score -= 80;
  const shown = history.some((row) => row.card_id === card.id);
  const actionCount = history.filter((row) => row.kind === "action").length;
  if (!shown && actionCount >= 8) score += 160;
  return score;
}

function bannerFor(skips, threshold) {
  if (skips >= threshold) return "You have to do this now.";
  if (skips === 2) return "You keep skipping this.";
  if (skips === 1) return "You skipped this. Back again.";
  return "";
}

function pendingReturn(db, date, history) {
  const rows = db.prepare(`
    SELECT * FROM card_skips
    WHERE date = ? AND pending_return = 1
    ORDER BY locked DESC, skips DESC, card_id
  `).all(date);
  for (const row of rows) {
    const last = [...history].reverse().find((slot) => slot.card_id === row.card_id);
    const gap = last ? history.length - 1 - history.lastIndexOf(last) : 99;
    if (gap >= 3) return row;
  }
  return null;
}

function appendSlot(db, date) {
  const history = historySlots(db, date);
  const idx = history.length;
  const lock = lockedRow(db, date);
  if (lock && history.some((row) => row.locked && row.card_id === lock.card_id)) {
    return false;
  }

  const threshold = skipThreshold(db);
  const returning = pendingReturn(db, date, history);
  if (lock) {
    const card = activeActions(db, date).find((row) => row.id === lock.card_id);
    if (!card) return false;
    db.prepare(`
      INSERT INTO feed_stream (date, idx, slot_id, kind, card_id, filler_id, pillar, banner, locked)
      VALUES (?, ?, ?, 'action', ?, NULL, ?, 'You have to do this now.', 1)
    `).run(date, idx, `${date}:lock:${card.id}:${idx}`, card.id, card.pillar);
    db.prepare("UPDATE card_skips SET pending_return = 0 WHERE date = ? AND card_id = ?").run(date, card.id);
    return true;
  }
  const last = history[history.length - 1];
  const actionsSinceFiller = (() => {
    let n = 0;
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i].kind === "filler") break;
      n += 1;
    }
    return n;
  })();
  const fillerCount = history.filter((row) => row.kind === "filler").length;
  const gap = fillerCount % 2 === 0 ? 2 : 3;
  const wantFiller = !lock && last?.kind !== "filler" && actionsSinceFiller >= gap && !returning?.locked;

  if (wantFiller) {
    const filler = pickFiller(db, date, history);
    if (filler) {
      db.prepare(`
        INSERT INTO feed_stream (date, idx, slot_id, kind, card_id, filler_id, pillar, banner, locked)
        VALUES (?, ?, ?, 'filler', NULL, ?, NULL, '', 0)
      `).run(date, idx, `${date}:f:${idx}`, filler.id);
      db.prepare("INSERT OR IGNORE INTO filler_seen (filler_id, date) VALUES (?, ?)").run(filler.id, date);
      return true;
    }
  }

  const actions = activeActions(db, date);
  if (!actions.length) {
    const filler = pickFiller(db, date, history);
    if (!filler || last?.kind === "filler") return false;
    db.prepare(`
      INSERT INTO feed_stream (date, idx, kind, slot_id, card_id, filler_id, pillar, banner, locked)
      VALUES (?, ?, 'filler', ?, NULL, ?, NULL, '', 0)
    `).run(date, idx, `${date}:f:${idx}`, filler.id);
    db.prepare("INSERT OR IGNORE INTO filler_seen (filler_id, date) VALUES (?, ?)").run(filler.id, date);
    return true;
  }

  let chosen = null;
  let banner = "";
  let locked = 0;
  if (returning) {
    chosen = actions.find((card) => card.id === returning.card_id) || null;
    if (chosen) {
      banner = bannerFor(returning.skips, threshold);
      locked = returning.skips >= threshold ? 1 : 0;
    }
  }
  if (!chosen) {
    const unseen = actions
      .filter((card) => !history.some((row) => row.card_id === card.id))
      .sort((a, b) => (Number(a.payload.startMin) || 0) - (Number(b.payload.startMin) || 0) || a.position - b.position);
    if (unseen.length) {
      chosen = unseen[0];
    } else {
      const minute = phoenixMinutes();
      const ranked = actions
        .map((card) => ({ card, score: actionScore(card, history, minute) }))
        .sort((a, b) => b.score - a.score || a.card.id - b.card.id);
      chosen = ranked.find((row) => !pillarViolates(history, row.card.pillar))?.card
        || ranked.find((row) => history[history.length - 1]?.pillar !== row.card.pillar)?.card
        || ranked[0].card;
    }
    const skips = db.prepare("SELECT skips FROM card_skips WHERE date = ? AND card_id = ?").get(date, chosen.id);
    if (skips?.skips) banner = bannerFor(skips.skips, threshold);
  }

  db.prepare(`
    INSERT INTO feed_stream (date, idx, slot_id, kind, card_id, filler_id, pillar, banner, locked)
    VALUES (?, ?, ?, 'action', ?, NULL, ?, ?, ?)
  `).run(date, idx, `${date}:a:${idx}:${chosen.id}`, chosen.id, chosen.pillar, banner, locked);
  if (returning && chosen.id === returning.card_id) {
    db.prepare("UPDATE card_skips SET pending_return = 0 WHERE date = ? AND card_id = ?").run(date, chosen.id);
  }
  if (locked) {
    db.prepare("UPDATE card_skips SET locked = 1 WHERE date = ? AND card_id = ?").run(date, chosen.id);
  }
  return true;
}

export function ensureStream(db, date, upTo) {
  let guard = 0;
  while (historySlots(db, date).length <= upTo && guard < 400) {
    if (!appendSlot(db, date)) break;
    guard += 1;
  }
}

function slotView(db, date, row) {
  if (row.kind === "filler") {
    const item = fillerById(row.filler_id) || { id: row.filler_id, kind: "trivia", title: "Golf", body: "", source: "Keep" };
    return {
      id: row.slot_id,
      slotId: row.slot_id,
      index: row.idx,
      kind: "filler",
      fillerKind: item.kind,
      status: "active",
      banner: "",
      locked: false,
      payload: item,
      element: { id: 0, title: item.kind === "rules" ? "Strange rules" : item.kind === "trivia" ? "Golf trivia" : "Golf", pillar: "Filler" },
    };
  }
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(row.card_id);
  if (!card) return null;
  const view = cardFromRow(db, card);
  return {
    ...view,
    slotId: row.slot_id,
    index: row.idx,
    feedKind: "action",
    banner: row.banner || "",
    locked: Boolean(row.locked),
    skips: db.prepare("SELECT skips FROM card_skips WHERE date = ? AND card_id = ?").get(date, card.id)?.skips || 0,
  };
}

export function feedPage(db, cursor = 0, limit = 20, browse = false) {
  const date = todayDate(db);
  const start = Math.max(0, Number(cursor) || 0);
  const size = Math.max(1, Math.min(40, Number(limit) || 20));
  const complete = dayCompleteView(db, date);
  if (complete && !browse) {
    return {
      date,
      cursor: 0,
      nextCursor: 0,
      blocked: true,
      locked: false,
      dayComplete: true,
      cards: [{
        id: 0,
        slotId: `${date}:complete`,
        index: 0,
        kind: "complete",
        status: "done",
        banner: "",
        locked: false,
        payload: complete,
        element: { id: 0, title: "Today", pillar: "Body" },
      }],
      game: gameView(db),
    };
  }
  const lockAt = lockIndex(db, date);
  if (lockAt != null && start > lockAt) {
    return {
      date,
      cursor: start,
      nextCursor: lockAt,
      blocked: true,
      locked: true,
      cards: [],
      game: gameView(db),
    };
  }
  const end = lockAt != null ? Math.min(start + size - 1, lockAt) : start + size - 1;
  ensureStream(db, date, end);
  const rows = db.prepare(`
    SELECT * FROM feed_stream WHERE date = ? AND idx >= ? AND idx <= ? ORDER BY idx
  `).all(date, start, end);
  const cards = rows.map((row) => slotView(db, date, row)).filter(Boolean).filter((card) => card.kind === "filler" || card.status === "active");
  const last = rows[rows.length - 1];
  const blocked = lockAt != null && (last?.idx ?? start) >= lockAt;
  return {
    date,
    cursor: start,
    nextCursor: blocked ? lockAt : (last ? last.idx + 1 : start),
    blocked,
    locked: lockAt != null,
    lockIndex: lockAt,
    cards,
    game: gameView(db),
  };
}

export function passSlot(db, body = {}) {
  const date = todayDate(db);
  const slotId = String(body.slotId || "");
  const slot = db.prepare("SELECT * FROM feed_stream WHERE date = ? AND slot_id = ?").get(date, slotId);
  if (!slot) throw httpError(404, "That card is not in today's feed.");
  if (slot.kind === "filler") {
    return { skipped: false, filler: true, game: gameView(db), lock: lockState(db) };
  }
  if (slot.locked) {
    return { skipped: false, locked: true, game: gameView(db), lock: lockState(db) };
  }
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(slot.card_id);
  if (!card || card.status === "done") {
    return { skipped: false, game: gameView(db), lock: lockState(db) };
  }
  const already = db.prepare("SELECT slot_id FROM skip_appearances WHERE date = ? AND slot_id = ?").get(date, slotId);
  if (already) {
    return { skipped: false, duplicate: true, game: gameView(db), lock: lockState(db) };
  }
  db.prepare("INSERT INTO skip_appearances (date, slot_id, card_id) VALUES (?, ?, ?)").run(date, slotId, card.id);
  const current = db.prepare("SELECT * FROM card_skips WHERE date = ? AND card_id = ?").get(date, card.id);
  const skips = (current?.skips || 0) + 1;
  const threshold = skipThreshold(db);
  db.prepare(`
    INSERT INTO card_skips (date, card_id, skips, locked, pending_return)
    VALUES (?, ?, ?, 0, 1)
    ON CONFLICT(date, card_id) DO UPDATE SET skips = excluded.skips, pending_return = 1
  `).run(date, card.id, skips);
  breakCombo(db);
  db.prepare("DELETE FROM feed_stream WHERE date = ? AND idx > ?").run(date, slot.idx);
  if (skips >= threshold) {
    db.prepare("UPDATE card_skips SET locked = 1, pending_return = 1 WHERE date = ? AND card_id = ?").run(date, card.id);
    ensureStream(db, date, slot.idx + 1);
  }
  return {
    skipped: true,
    skips,
    locked: skips >= threshold,
    game: gameView(db),
    lock: lockState(db),
  };
}

export function clearLock(db, cardId) {
  const date = todayDate(db);
  db.prepare("UPDATE card_skips SET locked = 0, pending_return = 0 WHERE date = ? AND card_id = ?").run(date, cardId);
  db.prepare("UPDATE feed_stream SET locked = 0 WHERE date = ? AND card_id = ?").run(date, cardId);
}

export function lockState(db) {
  const date = todayDate(db);
  const lock = lockedRow(db, date);
  if (!lock) return null;
  return {
    cardId: lock.card_id,
    skips: lock.skips,
    index: lockIndex(db, date),
    banner: "You have to do this now.",
  };
}

export function interactFiller(db, body = {}) {
  const date = todayDate(db);
  const slotId = String(body.slotId || "");
  const slot = db.prepare("SELECT * FROM feed_stream WHERE date = ? AND slot_id = ?").get(date, slotId);
  if (!slot || slot.kind !== "filler") throw httpError(404, "That filler card is not in today's feed.");
  const already = db.prepare("SELECT slot_id FROM filler_xp WHERE date = ? AND slot_id = ?").get(date, slotId);
  if (already) return { gained: 0, game: gameView(db) };
  db.prepare("INSERT INTO filler_xp (date, slot_id) VALUES (?, ?)").run(date, slotId);
  const award = awardFiller(db);
  return { ...award, game: gameView(db) };
}

export function resetStream(db, date = todayDate(db)) {
  db.prepare("DELETE FROM feed_stream WHERE date = ?").run(date);
}

export function streamCards(db, date, count) {
  ensureStream(db, date, count - 1);
  return historySlots(db, date).slice(0, count);
}

export { FILLER };
