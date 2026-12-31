import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { setNow } from "../server/clock.js";
import { openDatabase } from "../server/db.js";
import { bootstrap, completeCard } from "../server/feed.js";
import { feedPage, passSlot, streamCards, FILLER } from "../server/stream.js";
import { saveSkipThreshold } from "../server/game.js";

process.env.KEEP_CURATOR_OFFLINE = "1";

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-stream-"));
  return { dir, db: openDatabase(dir) };
}

async function ready(date) {
  setNow(`${date}T16:00:00.000Z`);
  const ctx = tempDb();
  await bootstrap(ctx.db, ctx.dir);
  return ctx;
}

function actionSlots(rows) {
  return rows.filter((row) => row.kind === "action");
}

test("filler library has at least 200 authored items", () => {
  assert.equal(FILLER.length >= 200, true);
  const kinds = new Set(FILLER.map((item) => item.kind));
  for (const kind of ["trivia", "legend", "rules", "architecture", "physics", "habit", "poll", "podcast"]) {
    assert.equal(kinds.has(kind), true, kind);
  }
  for (const item of FILLER) {
    assert.equal(/birdie is/i.test(item.title), false, item.title);
    if (item.kind === "podcast") continue;
    assert.equal(Array.isArray(item.choices) && item.choices.length >= 3, true, item.id);
    assert.equal(item.choices.includes(item.answer), true, item.id);
    assert.equal(String(item.explain || "").length >= 40, true, item.id);
    assert.equal(item.title.endsWith(":"), false, item.title);
  }
});

test("the first pass follows the day's order and later cards avoid pillar runs", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  await bootstrap(db, dir);
  const assigned = db.prepare("SELECT id, payload FROM feed_cards WHERE date = '2026-06-01' AND status = 'active'").all()
    .map((row) => ({ id: row.id, start: JSON.parse(row.payload).startMin || 0 }))
    .sort((a, b) => a.start - b.start || a.id - b.id);
  const rows = streamCards(db, "2026-06-01", 48);
  const firstSeen = [];
  for (const row of rows) {
    if (row.kind === "action" && !firstSeen.includes(row.card_id)) firstSeen.push(row.card_id);
  }
  assert.deepEqual(firstSeen, assigned.map((row) => row.id));
  const later = rows.slice(rows.findIndex((row) => row.kind === "action" && firstSeen.length && row.card_id === firstSeen[firstSeen.length - 1]) + 1);
  for (let i = 1; i < later.length; i += 1) {
    if (later[i].kind === "action" && later[i - 1].kind === "action") {
      assert.notEqual(later[i].pillar, later[i - 1].pillar);
    }
  }
  db.close();
});

test("filler lands about every 3 to 4 cards and never twice in a row", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  await bootstrap(db, dir);
  const rows = streamCards(db, "2026-06-01", 40);
  for (let i = 1; i < rows.length; i += 1) {
    assert.equal(rows[i].kind === "filler" && rows[i - 1].kind === "filler", false);
  }
  const fillers = rows.filter((row) => row.kind === "filler").length;
  assert.equal(fillers >= 8, true);
  assert.equal(fillers <= 16, true);
  db.close();
});

test("a filler item does not repeat within 14 days", async () => {
  const { dir, db } = tempDb();
  const seen = new Map();
  for (let day = 1; day <= 14; day += 1) {
    const date = `2026-06-${String(day).padStart(2, "0")}`;
    setNow(`${date}T16:00:00.000Z`);
    await bootstrap(db, dir);
    const rows = streamCards(db, date, 24);
    for (const row of rows) {
      if (!row.filler_id) continue;
      const previous = seen.get(row.filler_id);
      assert.equal(previous == null || day - previous >= 14, true, `${row.filler_id} repeated`);
      seen.set(row.filler_id, day);
    }
  }
  db.close();
});

test("scrolling past an unfinished action counts one skip per appearance and filler never skips", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  await bootstrap(db, dir);
  saveSkipThreshold(db, 3);
  const page = feedPage(db, 0, 20);
  const action = page.cards.find((card) => card.kind !== "filler");
  const filler = page.cards.find((card) => card.kind === "filler");
  const fillerPass = passSlot(db, { slotId: filler.slotId });
  const first = passSlot(db, { slotId: action.slotId });
  const again = passSlot(db, { slotId: action.slotId });
  assert.equal(first.skipped, true);
  assert.equal(first.skips, 1);
  assert.equal(again.skipped, false);
  assert.equal(again.duplicate, true);
  assert.equal(fillerPass.skipped, false);
  assert.equal(fillerPass.filler, true);
  assert.equal(first.game.combo, 1);
  db.close();
});

test("skips escalate to a lock at the threshold and block the next page", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  await bootstrap(db, dir);
  saveSkipThreshold(db, 3);
  let page = feedPage(db, 0, 20);
  const target = page.cards.find((card) => card.kind !== "filler");
  const banners = [];
  for (let n = 0; n < 3; n += 1) {
    let appearance = null;
    let result = null;
    for (const cursor of [0, 20, 40, 60]) {
      page = feedPage(db, cursor, 40);
      const matches = page.cards.filter((card) => card.id === target.id && card.kind !== "filler" && !card.locked);
      for (const card of matches) {
        const attempt = passSlot(db, { slotId: card.slotId });
        if (attempt.skipped) {
          appearance = card;
          result = attempt;
          break;
        }
      }
      if (appearance) break;
    }
    assert.equal(Boolean(appearance), true);
    if (appearance.banner) banners.push(appearance.banner);
    assert.equal(result.skipped, true);
    if (n < 2) {
      // Force the return to be generated.
      feedPage(db, 0, 40);
    }
  }
  const lockedPage = feedPage(db, 0, 40);
  const gate = lockedPage.cards.find((card) => card.locked);
  assert.equal(Boolean(gate), true);
  assert.equal(gate.banner, "You have to do this now.");
  assert.equal(banners.includes("You skipped this. Back again.") || banners.includes("You keep skipping this."), true);
  const blocked = feedPage(db, (lockedPage.lockIndex || 0) + 1, 20);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.cards.length, 0);
  completeCard(db, target.id, { quick: true });
  const after = feedPage(db, (lockedPage.lockIndex || 0) + 1, 20);
  assert.equal(after.blocked, false);
  db.close();
});

test("a page of 20 stays under 100ms at p95", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const { dir, db } = tempDb();
  await bootstrap(db, dir);
  feedPage(db, 0, 20);
  const times = [];
  for (let i = 0; i < 30; i += 1) {
    const started = performance.now();
    const page = feedPage(db, i * 20, 20);
    times.push(performance.now() - started);
    assert.equal(page.cards.length > 0, true);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95) - 1];
  assert.equal(p95 < 100, true, `p95 ${p95}`);
  db.close();
});

test("posts and the plan sheet do not render a clock time", () => {
  const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
  const app = fs.readFileSync(path.join(root, "server/public/app.js"), "utf8");
  assert.equal(app.includes("payload.when"), false);
  assert.equal(app.includes("planned ${"), false);
  assert.equal(app.includes("practiceStart"), false);
  const historyBlock = app.slice(app.indexOf("function showHistory"), app.indexOf("function showWeekSetup"));
  assert.equal(historyBlock.includes("formatStamp(row.completedAt)"), true);
});

test("the UI has no Skip or Not now control", () => {
  const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
  const files = ["server/public/app.js", "server/public/index.html"];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    assert.equal(/>\s*Skip\s*</.test(text), false, file);
    assert.equal(/Not now/.test(text), false, file);
    assert.equal(/data-skip/.test(text), false, file);
  }
});
