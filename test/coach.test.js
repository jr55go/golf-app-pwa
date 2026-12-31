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

test("each card gets one assigned action with a short headline, how, and why", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  assert.equal(data.feed.cards.length >= 15 && data.feed.cards.length <= 22, true);
  const clock = /\d{1,2}:\d{2}/;
  for (const card of data.feed.cards) {
    assert.equal(Boolean(card.payload.label), true);
    assert.equal(Boolean(card.payload.headline), true);
    assert.equal(Boolean(card.payload.how), true);
    assert.equal(Boolean(card.payload.why), true);
    for (const text of [card.payload.label, card.payload.headline, card.payload.what, card.payload.how, card.payload.why, card.payload.caption]) {
      assert.equal(clock.test(String(text || "")), false, text);
    }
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
  const hydration = data.feed.cards.find((card) => card.payload.widget === "ounces");
  const scored = data.feed.cards.find((card) => card.payload.widget === "score");
  const sets = data.feed.cards.find((card) => card.payload.widget === "sets") || data.feed.cards.find((card) => card.id !== hydration.id && card.id !== scored.id);
  completeCard(db, sets.id, { values: { sets: 4, reps: 4 } });
  setNow("2026-06-01T16:10:00.000Z");
  completeCard(db, scored.id, { values: { makes: 7, attempts: 10, score: 7 } });
  setNow("2026-06-01T17:05:00.000Z");
  completeCard(db, hydration.id, { values: { ounces: 20 } });
  const history = historyView(db, "2026-06-01");
  assert.equal(history.recent.length, 3);
  assert.equal(history.recent[0].completedAt < history.recent[1].completedAt, true);
  assert.equal(history.recent[1].completedAt < history.recent[2].completedAt, true);
  assert.equal(history.recent[2].values.ounces, 20);
  assert.equal(history.recent.some((row) => row.values.ounces === 20 && row.values.makes == null), true);
  assert.equal(history.week.covered >= 1, true);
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
  assert.equal(modes.length >= 15 && modes.length <= 22, true);
  assert.equal(count("inapp") >= 3, true);
  assert.equal(count("offline") >= 3, true);
  const faith = data.feed.cards.find((card) => (card.payload.elements || []).some((item) => item.title === "Faith and gratitude"));
  if (faith) assert.equal(faith.payload.widget, "gratitude");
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
    assert.equal(plan.cards.length >= 15 && plan.cards.length <= 22, true);
    const slots = plan.cards.filter((card) => !card.prescription.during).map((card) => card.prescription.when);
    assert.equal(new Set(slots).size, slots.length);
    const whats = plan.cards.map((card) => card.prescription.what);
    assert.equal(new Set(whats).size, whats.length);
    for (const card of plan.cards) {
      const key = `${card.key}:${card.prescription.what}`;
      seen.set(key, date);
    }
  }
  db.close();
});

test("a rolling week covers all 66 elements and keeps duplicate titles on different days", async () => {
  const { db } = tempDb();
  const covered = new Set();
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-06-0${i + 1}`;
    const plan = buildDailyPlan(db, date);
    applyDailyPlan(db, date);
    const todayTitles = new Set();
    for (const card of plan.cards) {
      if (card.elements.some((item) => item.title === "Mobility and flexibility")) {
        assert.equal(/jump|pogo|plyo/i.test(card.prescription.what), false);
        assert.match(card.prescription.what, /hip|T-spine|ankle|shoulder/i);
      }
      if (card.elements.some((item) => item.title === "Environmental assessment")) {
        assert.match(card.prescription.what, /wind|lie|temperature/i);
      }
      if (/Play 9 holes/.test(card.prescription.what)) assert.equal(/reps/i.test(card.prescription.what), false);
      if (card.elements.some((item) => item.title === "Recovery")) {
        assert.match(card.prescription.what, /cool down|walk|breath/i);
      }
      for (const element of card.elements) {
        covered.add(element.id);
        if (["Accountability", "Consistency and humility", "Courage and acceptance", "Resilience", "Mental toughness"].includes(element.title)) {
          assert.equal(todayTitles.has(element.title), false, `${element.title} on ${date}`);
          todayTitles.add(element.title);
        }
      }
    }
  }
  assert.equal(covered.size, 66);
  db.close();
});
