import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { setNow } from "../server/clock.js";
import { openDatabase } from "../server/db.js";
import { bootstrap, completeCard, undoCard } from "../server/feed.js";
import { feedPage, passSlot } from "../server/stream.js";
import { saveSkipThreshold } from "../server/game.js";
import { swapCard } from "../server/plan.js";

process.env.KEEP_CURATOR_OFFLINE = "1";

async function ready() {
  setNow("2026-06-01T16:00:00.000Z");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-done-"));
  const db = openDatabase(dir);
  await bootstrap(db, dir);
  return db;
}

function activeIds(db) {
  return db.prepare("SELECT id FROM feed_cards WHERE date = '2026-06-01' AND status = 'active' ORDER BY id").all().map((row) => row.id);
}

test("the completion page shows only after every assigned to-do is done", async () => {
  const db = await ready();
  const ids = activeIds(db);
  assert.equal(feedPage(db, 0, 5).dayComplete, undefined);
  for (const id of ids.slice(0, -1)) completeCard(db, id, {});
  const partial = feedPage(db, 0, 8);
  assert.equal(partial.cards.some((card) => card.kind === "complete"), false);
  assert.equal(partial.cards.some((card) => card.kind === "filler"), true);
  completeCard(db, ids[ids.length - 1], {});
  const done = feedPage(db, 0, 8);
  assert.equal(done.dayComplete, true);
  assert.equal(done.cards.length, 1);
  assert.equal(done.cards[0].kind, "complete");
  assert.equal(done.cards[0].payload.done, ids.length);
  assert.equal(done.cards[0].payload.items.length, ids.length);
  assert.equal(done.cards.some((card) => card.kind === "filler" || card.kind === "action"), false);
  const browse = feedPage(db, 0, 8, true);
  assert.equal(browse.cards.some((card) => card.kind === "filler"), true);
  db.close();
});

test("a skipped or locked card keeps the completion page away", async () => {
  const db = await ready();
  saveSkipThreshold(db, 2);
  const page = feedPage(db, 0, 4);
  const action = page.cards.find((card) => card.kind !== "filler");
  passSlot(db, { slotId: action.slotId });
  for (const id of activeIds(db).filter((id) => id !== action.id)) completeCard(db, id, {});
  assert.equal(feedPage(db, 0, 6).cards.some((card) => card.kind === "complete"), false);
  const again = feedPage(db, 0, 12).cards.find((card) => card.id === action.id && card.slotId !== action.slotId);
  assert.equal(Boolean(again), true);
  passSlot(db, { slotId: again.slotId });
  assert.equal(feedPage(db, 0, 6).locked, true);
  assert.equal(feedPage(db, 0, 6).cards.some((card) => card.kind === "complete"), false);
  completeCard(db, action.id, {});
  assert.equal(feedPage(db, 0, 6).dayComplete, true);
  db.close();
});

test("undoing or replacing an unfinished card hides the completion page", async () => {
  const db = await ready();
  const ids = activeIds(db);
  for (const id of ids) completeCard(db, id, {});
  assert.equal(feedPage(db, 0, 4).dayComplete, true);
  undoCard(db, ids[0]);
  const afterUndo = feedPage(db, 0, 6);
  assert.equal(afterUndo.dayComplete, undefined);
  assert.equal(afterUndo.cards.some((card) => card.id === ids[0]), true);
  completeCard(db, ids[0], {});
  assert.equal(feedPage(db, 0, 4).dayComplete, true);
  undoCard(db, ids[1]);
  swapCard(db, ids[1]);
  assert.equal(feedPage(db, 0, 6).cards.some((card) => card.kind === "complete"), false);
  db.close();
});
