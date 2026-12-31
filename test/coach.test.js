import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { setNow } from "../server/clock.js";
import { openDatabase } from "../server/db.js";
import { bootstrap, completeCard, historyView, swapTodayCard } from "../server/feed.js";
import { applyDailyPlan, buildDailyPlan } from "../server/plan.js";

process.env.KEEP_CURATOR_OFFLINE = "1";

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-coach-"));
  return { dir, db: openDatabase(dir) };
}

test("each card gets one assigned action with when, what, how, and why", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  assert.equal(data.feed.cards.length, 66);
  for (const card of data.feed.cards) {
    assert.equal(Boolean(card.payload.when), true);
    assert.equal(Boolean(card.payload.what), true);
    assert.equal(Boolean(card.payload.how), true);
    assert.equal(Boolean(card.payload.why), true);
  }
  db.close();
});

test("completing a card records the assigned action, Phoenix timestamp, and values", async () => {
  setNow("2026-06-01T16:42:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  const card = data.feed.cards.find((item) => item.element.title === "Hydration") || data.feed.cards[0];
  completeCard(db, card.id, { values: { ounces: 20 } });
  const history = historyView(db, "2026-06-01");
  assert.equal(history.recent.length, 1);
  assert.equal(history.recent[0].action, card.payload.what);
  assert.match(history.recent[0].completedAt, /2026-06-01T09:42:00-07:00/);
  assert.equal(history.recent[0].values.ounces, 20);
  assert.equal(history.summary.completed, 1);
  db.close();
});

test("history day view orders completions by time and shows values", async () => {
  setNow("2026-06-01T15:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  completeCard(db, data.feed.cards[0].id, { values: { reps: 4 } });
  setNow("2026-06-01T16:10:00.000Z");
  completeCard(db, data.feed.cards[1].id, { values: { score: 7 } });
  setNow("2026-06-01T17:05:00.000Z");
  completeCard(db, data.feed.cards[2].id, { values: { ounces: 20 } });
  const history = historyView(db, "2026-06-01");
  assert.equal(history.recent.length, 3);
  assert.equal(history.recent[0].completedAt < history.recent[1].completedAt, true);
  assert.equal(history.recent[1].completedAt < history.recent[2].completedAt, true);
  assert.equal(history.recent[0].values.reps, 4);
  assert.equal(history.recent[2].values.ounces, 20);
  db.close();
});

test("swap replaces the assigned action and is logged", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  const card = data.feed.cards.find((item) => item.payload.alt);
  assert.equal(Boolean(card), true);
  const before = card.payload.what;
  swapTodayCard(db, card.id);
  const after = db.prepare("SELECT payload FROM feed_cards WHERE id = ?").get(card.id);
  assert.notEqual(JSON.parse(after.payload).what, before);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM plan_swaps").get().n, 1);
  db.close();
});

test("the daily mix is about 40% in-app, 15% listen, and 45% offline", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  const modes = data.feed.cards.map((card) => card.payload.mode);
  const count = (mode) => modes.filter((item) => item === mode).length;
  assert.equal(modes.length, 66);
  assert.equal(count("inapp") >= 20 && count("inapp") <= 34, true);
  assert.equal(count("listen") >= 6 && count("listen") <= 14, true);
  assert.equal(count("offline") >= 22 && count("offline") <= 38, true);
  const faith = data.feed.cards.find((card) => card.element.title === "Faith and gratitude");
  const confidence = data.feed.cards.find((card) => card.element.title === "Confidence");
  assert.equal(faith.payload.widget, "gratitude");
  assert.equal(confidence.payload.mode, "listen");
  assert.match(confidence.payload.uri, /^spotify:(episode|playlist):/);
  db.close();
});

test("a 7-day plan has no board puzzle and only authored or Spotify sources", async () => {
  const { db } = tempDb();
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-06-0${i + 1}`;
    const plan = buildDailyPlan(db, date);
    applyDailyPlan(db, date);
    for (const card of plan.cards) {
      assert.notEqual(card.prescription.kind, "scenario-board");
      assert.equal(["Keep", "Spotify"].includes(card.prescription.source), true);
    }
  }
  db.close();
});

test("a 7-day plan rotates prescriptions and keeps session windows from overlapping", async () => {
  const { db } = tempDb();
  const seen = new Map();
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-06-0${i + 1}`;
    const plan = buildDailyPlan(db, date);
    applyDailyPlan(db, date);
    const starts = plan.sessions.map((session) => session.start);
    for (let s = 1; s < plan.sessions.length; s += 1) {
      const prev = plan.sessions[s - 1];
      assert.equal(plan.sessions[s].start >= prev.start + prev.duration, true);
    }
    assert.equal(new Set(starts).size, starts.length);
    for (const card of plan.cards) {
      const key = `${card.elementId}:${card.prescription.what}`;
      assert.equal(seen.has(key), false);
      seen.set(key, date);
    }
  }
  db.close();
});
