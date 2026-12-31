import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { setNow } from "../server/clock.js";
import { openDatabase } from "../server/db.js";
import { bootstrap, completeCard, historyView, mapView, refreshFeed } from "../server/feed.js";

process.env.KEEP_CURATOR_OFFLINE = "1";

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-feed-"));
  return { dir, db: openDatabase(dir) };
}

test("daily feed assigns a realistic set of today's actions", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  assert.equal(data.map.pillars.length, 8);
  assert.equal(data.feed.elementTotal, 66);
  assert.equal(data.feed.cards.length >= 15 && data.feed.cards.length <= 22, true);
  assert.equal(data.feed.total, data.feed.cards.length);
  assert.equal(data.feed.centralGoal, "Win multiple LPGA tournaments");
  db.close();
});

test("completing a card removes it from today's feed and keeps history", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  const card = data.feed.cards[0];
  const actionId = card.actions[0].id;
  const next = completeCard(db, card.id, { actionId });
  assert.equal(next.cards.length, data.feed.cards.length - 1);
  assert.equal(next.cards.some((item) => item.id === card.id), false);
  const history = historyView(db);
  assert.equal(history.recent[0].goal.includes(card.element.title), true);
  assert.equal(history.recent[0].action, card.payload.what);
  db.close();
});

test("refresh reorders unfinished cards and does not restore completed ones", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  const done = data.feed.cards[0];
  completeCard(db, done.id, { actionId: done.actions[0].id });
  const before = (await bootstrap(db, dir)).feed.cards.map((card) => card.id);
  const refreshed = refreshFeed(db);
  const after = refreshed.cards.map((card) => card.id);
  assert.equal(after.length, data.feed.cards.length - 1);
  assert.equal(after.includes(done.id), false);
  assert.deepEqual([...after].sort((a, b) => a - b), [...before].sort((a, b) => a - b));
  assert.equal(after.every((id, index) => {
    const card = refreshed.cards[index];
    return Boolean(card.payload.headline && card.payload.what && card.payload.why);
  }), true);
  db.close();
});

test("the next local day builds a new feed and leaves developed goals out", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  const first = await bootstrap(db, dir);
  completeCard(db, first.feed.cards[0].id, { actionId: first.feed.cards[0].actions[0].id });
  const goalId = first.feed.cards[1].element.id;
  db.prepare("UPDATE elements SET developed = 1 WHERE id = ?").run(goalId);
  setNow("2026-06-02T16:00:00.000Z");
  const second = await bootstrap(db, dir);
  assert.equal(second.feed.date, "2026-06-02");
  assert.equal(second.feed.cards.length >= 15 && second.feed.cards.length <= 22, true);
  assert.equal(second.feed.cards.some((card) => (card.payload.elements || []).some((item) => item.id === goalId) || card.element.id === goalId), false);
  assert.equal(mapView(db).pillars.flatMap((pillar) => pillar.goals).find((goal) => goal.id === goalId).developed, true);
  db.close();
});
