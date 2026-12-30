import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { setNow } from "../server/clock.js";
import { openDatabase, setSetting } from "../server/db.js";
import {
  addDrillScore,
  completeCheck,
  completeOnboarding,
  fundView,
  historyView,
  logPractice,
  markRest,
  owedPenalties,
  rollover,
  spendFromFund,
  startTimer,
  stopTimer,
  todayView,
  transferPending,
  uncompleteCheck,
  updateSettings,
} from "../server/logic.js";

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-"));
  return openDatabase(dir);
}

function itemByTitle(db, title) {
  return todayView(db).items.find((i) => i.title === title) || null;
}

test("checking and unchecking does not double-count rewards", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  const walk = itemByTitle(db, "Easy walk");
  completeCheck(db, walk.id);
  completeCheck(db, walk.id);
  assert.equal(fundView(db).pendingCents, 50);
  uncompleteCheck(db, walk.id);
  assert.equal(fundView(db).pendingCents, 0);
  completeCheck(db, walk.id);
  assert.equal(fundView(db).pendingCents, 50);
  const earns = fundView(db).entries.filter((e) => e.kind === "earn" && !e.reversed);
  assert.equal(earns.length, 1);
});

test("practice timer survives and hitting the target completes the item", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  const practice = itemByTitle(db, "Practice");
  const putting = todayView(db).areas.find((a) => a.name === "Putting");
  startTimer(db, practice.id, putting.id);
  setNow("2026-06-01T16:20:00.000Z");
  let view = todayView(db);
  assert.equal(view.timer.itemId, practice.id);
  assert.ok(view.timer.elapsedSeconds >= 20 * 60 - 1);
  stopTimer(db);
  view = todayView(db);
  const after = view.items.find((i) => i.id === practice.id);
  assert.equal(after.practiceMinutes, 20);
  assert.equal(after.done, false);
  logPractice(db, practice.id, { minutes: 25, areaId: putting.id, count: 40 });
  const done = todayView(db).items.find((i) => i.id === practice.id);
  assert.equal(done.done, true);
  assert.equal(fundView(db).pendingCents, 200);
});

test("count targets complete from logged balls or putts", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  const practice = itemByTitle(db, "Practice");
  db.prepare("UPDATE items SET practice_target_kind = 'count', practice_target_value = 50, practice_target_unit = 'putts' WHERE id = ?").run(practice.id);
  logPractice(db, practice.id, { minutes: 10, count: 30 });
  assert.equal(todayView(db).items.find((i) => i.id === practice.id).done, false);
  logPractice(db, practice.id, { count: 20 });
  assert.equal(todayView(db).items.find((i) => i.id === practice.id).done, true);
});

test("penalties do not accrue before first-run setup is confirmed", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  rollover(db);
  setNow("2026-06-04T16:00:00.000Z");
  rollover(db);
  assert.equal(owedPenalties(db).length, 0);
  completeOnboarding(db);
  setSetting(db, "started_on", "2026-06-01");
  rollover(db);
  assert.equal(owedPenalties(db).length, 6);
});

test("missed days including unopened days create capped penalties", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  completeOnboarding(db);
  setSetting(db, "started_on", "2026-06-01");
  setNow("2026-06-04T16:00:00.000Z");
  rollover(db);
  const owed = owedPenalties(db);
  assert.equal(owed.length, 6);
  assert.ok(owed.every((p) => p.date >= "2026-06-01" && p.date <= "2026-06-03"));
  const byDay = {};
  for (const p of owed) byDay[p.date] = (byDay[p.date] || 0) + 1;
  assert.deepEqual(byDay, { "2026-06-01": 2, "2026-06-02": 2, "2026-06-03": 2 });
});

test("rest days skip penalties", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  completeOnboarding(db);
  markRest(db, true);
  setNow("2026-06-02T16:00:00.000Z");
  rollover(db);
  assert.equal(owedPenalties(db).length, 0);
});

test("reward ledger transfer, spend, and weekly cap", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  updateSettings(db, { weeklyEarningCapCents: 80 });
  completeCheck(db, itemByTitle(db, "Easy walk").id);
  completeCheck(db, itemByTitle(db, "Mobility and stretch").id);
  assert.equal(fundView(db).pendingCents, 80);
  transferPending(db);
  assert.equal(fundView(db).pendingCents, 0);
  assert.equal(fundView(db).balanceCents, 80);
  spendFromFund(db, 30, "Range balls");
  assert.equal(fundView(db).balanceCents, 50);
});

test("history splits practice time by area and tracks drill scores", () => {
  setNow("2026-06-01T16:00:00.000Z");
  const db = tempDb();
  const practice = itemByTitle(db, "Practice");
  const areas = todayView(db).areas;
  logPractice(db, practice.id, { minutes: 20, areaId: areas.find((a) => a.name === "Putting").id });
  logPractice(db, practice.id, { minutes: 25, areaId: areas.find((a) => a.name === "Irons").id });
  const drill = todayView(db).items.find((i) => i.id === practice.id).drills.find((d) => d.title === "Gate drill");
  addDrillScore(db, drill.id, { makes: 8, attempts: 10 });
  const history = historyView(db);
  const putting = history.areaSplit.find((a) => a.name === "Putting");
  const irons = history.areaSplit.find((a) => a.name === "Irons");
  assert.equal(putting.minutes, 20);
  assert.equal(irons.minutes, 25);
  const gate = history.drillProgress.find((d) => d.title === "Gate drill");
  assert.equal(gate.points[0].makes, 8);
  assert.equal(gate.points[0].attempts, 10);
});
