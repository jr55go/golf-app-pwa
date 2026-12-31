import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { webkit } from "playwright-core";
import { openDatabase } from "../server/db.js";

const FORMATS = [
  { widget: "checklist", headline: "Hit 12 balls with one strike priority", checklist: ["Priority named", "12 balls hit"] },
  { widget: "journal", headline: "Write the start line you want with the wood", scenario: "Par 5, 235 yards to the front, water short-right, wind left-to-right. Which start line do you want with the wood, and why?" },
  { widget: "reframe", headline: "Rewrite one harsh thought about yourself", scenario: "You finished a solid session and immediately started looking for someone else's opinion.", thoughtLabel: "Harsh thought", cueLabel: "Fair version" },
  { widget: "scenario", headline: "Choose the fat side of the green", scenario: "Par 4 approach, pin tucked right, bunker short-right.", hole: "Par 4 approach, pin tucked right, bunker short-right.", choices: ["Fat left-center of the green", "Go at the pin", "Aim at the bunker"], answer: "Fat left-center of the green", explain: "The fat side leaves the easiest next shot." },
  { widget: "fact", headline: "Did you know?", fact: "A ball in a penalty area may be played as it lies.", explain: "You may ground the club, but you do not have to." },
  { widget: "quiz", headline: "Quick rules quiz", question: "How many clubs may you carry?", choices: ["14", "15", "16"], answer: "14", explain: "The limit is 14." },
  { widget: "plate", headline: "Build today's practice plate", plate: ["Protein", "Carbohydrate", "Produce", "Fat"] },
  { widget: "ounces", headline: "Log your water before the first session", targetOz: 80 },
  { widget: "sets", headline: "Do the speed session", target: 4 },
  { widget: "listen", mode: "listen", headline: "Listen to a confidence podcast episode", show: "Keep", duration: "12 min", listenWhy: "A short episode before practice." },
  { widget: "habit", headline: "Go talk to someone new today", how: "Start one conversation, then mark Done." },
  { widget: "gratitude", headline: "Write three gratitudes" },
  { widget: "breathe", headline: "Do 4 rounds of box breathing before a pressure set" },
  { widget: "timer", headline: "Move hips, T-spine, ankles, and shoulders", seconds: 180 },
  { widget: "visualize", headline: "See the first tee shot, then commit", scenario: "Tomorrow's first tee shot needs a target.", steps: ["See the target", "Commit"] },
  { widget: "reset", headline: "Name 3 things you see, 2 you feel, and 1 next action", steps: ["Name 3 things you see"] },
  { widget: "preshot", headline: "Walk through the pre-shot routine 8 times" },
  { widget: "recipe", headline: "Cook and pack today's meal", checklist: ["Protein cooked", "Produce packed"] },
];

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function overlaps(a, b) {
  return a && b && a.top < b.bottom - 1 && b.top < a.bottom - 1 && a.left < b.right - 1 && b.left < a.right - 1;
}

async function measure(page) {
  return page.evaluate(() => {
    const post = [...document.querySelectorAll("article.post")].find((article) => Math.abs(article.getBoundingClientRect().top) < 3) || document.querySelector("article.post");
    const header = document.querySelector(".topbar").getBoundingClientRect();
    const box = (el) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return null;
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    };
    return {
      header: { top: header.top, bottom: header.bottom, left: header.left, right: header.right },
      pill: box(post.querySelector(".type-pill")),
      subtitle: box(post.querySelector(".post-head small")),
      progress: box(post.querySelector(".todo-progress")),
      banner: box(post.querySelector(".skip-banner")),
      headline: box(post.querySelector(".prompt, .question, .action-title, .music-meta h2")),
      widget: box(post.querySelector("textarea, .chips, .check-row, .plate-grid, .widget-ring, .music-art, .pacer, .timer, .gratitude, .fact-toggle, .day-ring, .day-list")),
      why: box(post.querySelector(".todo-why")),
      done: box(post.querySelector(".todo-done, .lock-done, .day-complete-actions")),
      label: post.querySelector(".type-pill")?.textContent || "",
    };
  });
}

function assertClear(sample, label) {
  const names = ["pill", "subtitle", "progress", "banner", "headline", "widget", "why", "done"];
  assert.equal(sample.pill.top >= sample.header.bottom - 1, true, `${label} pill overlaps header`);
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const a = sample[names[i]];
      const b = sample[names[j]];
      if (!a || !b) continue;
      assert.equal(overlaps(a, b), false, `${label} ${names[i]} overlaps ${names[j]}`);
    }
  }
}

test("every card format stays clear of the header and itself in WebKit", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-layout-"));
  const db = openDatabase(dir);
  db.close();
  const port = 19600 + Math.floor(Math.random() * 200);
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: path.join(path.dirname(new URL(import.meta.url).pathname), ".."),
    env: { ...process.env, DATA_DIR: dir, PORT: String(port), HOST: "127.0.0.1", KEEP_SKIP_CURATOR: "1", KEEP_NOW: "2026-06-01T16:00:00-07:00" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const browser = await webkit.launch();
  try {
    const started = Date.now();
    let healthy = false;
    while (Date.now() - started < 8000) {
      try {
        const health = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (health.ok) { healthy = true; break; }
      } catch { /* retry */ }
      await wait(50);
    }
    assert.equal(healthy, true);
    await fetch(`http://127.0.0.1:${port}/api/bootstrap`);

    const viewports = [
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 375, height: 667 },
    ];
    for (const viewport of viewports) {
      const reset = openDatabase(dir);
      reset.prepare("UPDATE feed_cards SET status = 'active' WHERE date = '2026-06-01'").run();
      reset.prepare("DELETE FROM goal_completions WHERE date = '2026-06-01'").run();
      reset.prepare("DELETE FROM feed_stream WHERE date = '2026-06-01'").run();
      reset.close();
      const page = await browser.newPage({ viewport });
      for (const format of FORMATS) {
        const store = openDatabase(dir);
        const card = store.prepare("SELECT id, payload FROM feed_cards WHERE date = '2026-06-01' AND status = 'active' ORDER BY position, id").get();
        const payload = { ...JSON.parse(card.payload), ...format, planVersion: 14, why: "A specific reason for this task.", label: "FAIRWAY WOOD ACCURACY AND DISTANCE" };
        store.prepare("UPDATE feed_cards SET payload = ?, kind = ? WHERE id = ?").run(JSON.stringify(payload), format.widget === "listen" ? "music" : "challenge", card.id);
        store.prepare("UPDATE feed_stream SET banner = ? WHERE date = '2026-06-01' AND card_id = ?").run("You skipped this. Back again.", card.id);
        store.close();
        await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
        await page.waitForSelector("article.todo-post");
        const ready = openDatabase(dir);
        ready.prepare("UPDATE feed_stream SET banner = ? WHERE date = '2026-06-01' AND card_id = ?").run("You skipped this. Back again.", card.id);
        ready.close();
        await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
        await page.waitForSelector("article.todo-post");
        await page.evaluate(() => { document.querySelector("#feed").scrollTop = 0; });
        const withBanner = await measure(page);
        assert.equal(Boolean(withBanner.banner), true, `${format.widget} banner missing at ${viewport.width}`);
        assertClear(withBanner, `${format.widget} ${viewport.width} banner`);
        if (format.widget === "journal") {
          await page.focus("article.todo-post textarea");
          const focused = await measure(page);
          assertClear(focused, `journal focus ${viewport.width}`);
        }
        const clear = openDatabase(dir);
        clear.prepare("UPDATE feed_stream SET banner = '' WHERE date = '2026-06-01' AND card_id = ?").run(card.id);
        clear.close();
        await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
        await page.waitForSelector("article.todo-post");
        await page.evaluate(() => { document.querySelector("#feed").scrollTop = 0; });
        const withoutBanner = await measure(page);
        assert.equal(Boolean(withoutBanner.banner), false, `${format.widget} banner still present at ${viewport.width}`);
        assertClear(withoutBanner, `${format.widget} ${viewport.width} no banner`);
      }
      const fillerFound = await page.evaluate(() => Boolean(document.querySelector("article[data-filler]")));
      assert.equal(fillerFound, true, `filler missing at ${viewport.width}`);
      await page.evaluate(() => {
        const feed = document.querySelector("#feed");
        const filler = document.querySelector("article[data-filler]");
        feed.scrollTop = filler.offsetTop;
      });
      await page.waitForFunction(() => {
        const filler = document.querySelector("article[data-filler]");
        return filler && Math.abs(filler.getBoundingClientRect().top) < 3;
      });
      assertClear(await measure(page), `filler ${viewport.width}`);

      const lockStore = openDatabase(dir);
      const locked = lockStore.prepare("SELECT id FROM feed_cards WHERE date = '2026-06-01' AND status = 'active' ORDER BY position, id").get();
      lockStore.prepare("UPDATE feed_stream SET locked = 1, banner = '' WHERE date = '2026-06-01'").run();
      lockStore.prepare("UPDATE feed_stream SET locked = 1 WHERE date = '2026-06-01' AND card_id = ?").run(locked.id);
      lockStore.close();
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
      await page.waitForSelector("article.lock-screen");
      await page.evaluate(() => {
        const feed = document.querySelector("#feed");
        const lock = document.querySelector("article.lock-screen");
        feed.scrollTop = lock.offsetTop;
      });
      await page.waitForFunction(() => {
        const lock = document.querySelector("article.lock-screen");
        return lock && Math.abs(lock.getBoundingClientRect().top) < 3;
      });
      assertClear(await measure(page), `lock ${viewport.width}`);
      const unlock = openDatabase(dir);
      unlock.prepare("UPDATE feed_stream SET locked = 0 WHERE date = '2026-06-01'").run();
      unlock.prepare("UPDATE feed_cards SET status = 'done' WHERE date = '2026-06-01'").run();
      unlock.close();
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
      await page.waitForSelector("article.day-complete");
      assertClear(await measure(page), `complete ${viewport.width}`);
      await page.close();
    }
  } finally {
    await browser.close();
    child.kill("SIGTERM");
  }
});
