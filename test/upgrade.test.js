import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { setNow } from "../server/clock.js";
import { openDatabase } from "../server/db.js";
import { bootstrap, completeCard } from "../server/feed.js";
import { applyDailyPlan, swapCard } from "../server/plan.js";
import { feedPage, passSlot } from "../server/stream.js";

process.env.KEEP_CURATOR_OFFLINE = "1";

test("an upgrade rebuilds today's unfinished cards once and then keeps skips and swaps", async () => {
  setNow("2026-06-01T16:00:00.000Z");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-upgrade-"));
  let db = openDatabase(dir);
  const first = await bootstrap(db, dir);
  const done = first.feed.cards[0];
  completeCard(db, done.id, { actionId: done.actions[0]?.id });

  const remaining = db.prepare("SELECT id, payload FROM feed_cards WHERE date = '2026-06-01'").all();
  for (const row of remaining) {
    const payload = JSON.parse(row.payload);
    payload.planVersion = 8;
    db.prepare("UPDATE feed_cards SET payload = ? WHERE id = ?").run(JSON.stringify(payload), row.id);
  }
  db.prepare("UPDATE feed_days SET plan_version = 8 WHERE date = '2026-06-01'").run();

  const upgraded = await bootstrap(db, dir);
  const active = db.prepare("SELECT id, payload, swapped FROM feed_cards WHERE date = '2026-06-01' AND status = 'active' ORDER BY id").all();
  assert.equal(active.length >= 5, true);
  assert.equal(active.every((row) => JSON.parse(row.payload).planVersion === 13), true);
  const doneRow = db.prepare("SELECT status, payload FROM feed_cards WHERE id = ?").get(done.id);
  assert.equal(doneRow.status, "done");
  assert.equal(JSON.parse(doneRow.payload).planVersion, 8);

  const swapTarget = upgraded.feed.cards[0];
  swapCard(db, swapTarget.id);
  const page = feedPage(db, 0, 20);
  const skipTarget = page.cards.find((card) => card.kind !== "filler" && card.id !== swapTarget.id);
  const skipped = passSlot(db, { slotId: skipTarget.slotId });
  assert.equal(skipped.skips, 1);

  const snapshot = () => ({
    active: db.prepare("SELECT id, payload, swapped FROM feed_cards WHERE date = '2026-06-01' AND status = 'active' ORDER BY id").all(),
    done: db.prepare("SELECT id, status FROM feed_cards WHERE date = '2026-06-01' AND status = 'done' ORDER BY id").all(),
    skips: db.prepare("SELECT card_id, skips FROM card_skips WHERE date = '2026-06-01' ORDER BY card_id").all(),
    version: db.prepare("SELECT plan_version FROM feed_days WHERE date = '2026-06-01'").get().plan_version,
  });
  const before = snapshot();

  await bootstrap(db, dir);
  await bootstrap(db, dir);
  applyDailyPlan(db, "2026-06-01");
  db.close();
  const curator = await new Promise((resolve) => {
    const child = spawn("python3", ["curator/curate.py", dir], {
      cwd: "/workspace",
      env: {
        ...process.env,
        TZ: "America/Phoenix",
        KEEP_NOW: "2026-06-01T16:00:00-07:00",
        KEEP_CURATOR_OFFLINE: "1",
      },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status, stderr }));
  });
  assert.equal(curator.status, 0, curator.stderr);
  db = openDatabase(dir);
  const after = snapshot();
  assert.deepEqual(after, before);
  assert.equal(after.skips.some((row) => row.skips === 1), true);
  assert.equal(after.active.some((row) => row.id === swapTarget.id && row.swapped === 1), true);
  db.close();
});
