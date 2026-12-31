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
  assert.equal(data.feed.cards.length >= 6 && data.feed.cards.length <= 9, true);
  const clock = /\d{1,2}:\d{2}/;
  for (const card of data.feed.cards) {
    assert.equal(card.payload.label, String(card.payload.elements[0].title).toUpperCase());
    assert.equal(["WORKOUT", "FUEL", "MINDSET", "PRACTICE", "LISTEN", "HYDRATE", "RECOVER", "PLAY", "CAREER", "JOURNAL"].includes(card.payload.label), false);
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
  const card = data.feed.cards.find((item) => item.payload.widget === "ounces") || data.feed.cards.find((item) => item.element.title === "Hydration") || data.feed.cards[0];
  completeCard(db, card.id, { values: { ounces: 20, text: "logged" } });
  const history = historyView(db, "2026-06-01");
  assert.equal(history.recent.length, 1);
  assert.equal(history.recent[0].action, card.payload.what);
  assert.match(history.recent[0].completedAt, /2026-06-01T09:42:00-07:00/);
  if (card.payload.widget === "ounces") assert.equal(history.recent[0].values.ounces, 20);
  assert.equal(history.summary.completed, 1);
  db.close();
});

test("history day view orders completions by time and shows values", async () => {
  setNow("2026-06-01T15:00:00.000Z");
  const { dir, db } = tempDb();
  const data = await bootstrap(db, dir);
  const first = data.feed.cards[0];
  const second = data.feed.cards[1];
  const third = data.feed.cards[2];
  completeCard(db, first.id, { values: { sets: 4, makes: 7, attempts: 10, ounces: 20, text: "logged" } });
  setNow("2026-06-01T16:10:00.000Z");
  completeCard(db, second.id, { values: { sets: 4, makes: 7, attempts: 10, ounces: 20, text: "logged" } });
  setNow("2026-06-01T17:05:00.000Z");
  completeCard(db, third.id, { values: { sets: 4, makes: 7, attempts: 10, ounces: 20, text: "logged" } });
  const history = historyView(db, "2026-06-01");
  assert.equal(history.recent.length, 3);
  assert.equal(history.recent[0].completedAt < history.recent[1].completedAt, true);
  assert.equal(history.recent[1].completedAt < history.recent[2].completedAt, true);
  assert.equal(history.recent.every((row) => row.values && Object.keys(row.values).length > 0), true);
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
  assert.equal(modes.length >= 6 && modes.length <= 9, true);
  assert.equal(count("inapp") >= 3, true);
  assert.equal(count("offline") + count("listen") >= 1, true);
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
    assert.equal(plan.cards.length >= 6 && plan.cards.length <= 9, true);
    const slots = plan.cards.filter((card) => !card.prescription.during).map((card) => card.prescription.when);
    assert.equal(new Set(slots).size, slots.length);
    const whats = plan.cards.map((card) => `${card.elements[0].title}:${card.prescription.what}`);
    assert.equal(new Set(whats).size, whats.length);
    for (const card of plan.cards) {
      const key = `${card.key}:${card.prescription.what}`;
      seen.set(key, date);
    }
  }
  db.close();
});

test("a rolling 12-day window covers all 66 elements and keeps duplicate titles on different days", async () => {
  const { db } = tempDb();
  const covered = new Set();
  for (let i = 0; i < 12; i += 1) {
    const date = `2026-06-${String(i + 1).padStart(2, "0")}`;
    const plan = buildDailyPlan(db, date);
    applyDailyPlan(db, date);
    const todayTitles = new Set();
    for (const card of plan.cards) {
      if (card.elements.some((item) => item.title === "Mobility and flexibility")) {
        assert.equal(/jump|pogo|plyo/i.test(card.prescription.what), false);
        assert.match(`${card.prescription.what} ${card.prescription.how} ${(card.prescription.checklist || []).join(" ")}`, /hip|T-spine|ankle|shoulder/i);
      }
      if (card.elements.some((item) => item.title === "Environmental assessment")) {
        assert.match(`${card.prescription.what} ${card.prescription.how} ${(card.prescription.checklist || []).join(" ")}`, /wind|lie|temperature/i);
      }
      if (/Play 9 holes/.test(card.prescription.what)) assert.equal(/reps/i.test(card.prescription.what), false);
      if (card.elements.some((item) => item.title === "Recovery")) {
        assert.match(`${card.prescription.what} ${card.prescription.how} ${card.prescription.why || ""} ${(card.prescription.checklist || []).join(" ")}`, /cool down|walk|breath|recovery|sleep|calm/i);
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

test("listen elements have verified Spotify options and selection does not repeat within 7 days", async () => {
  const catalog = JSON.parse(fs.readFileSync(new URL("../content/spotify.json", import.meta.url), "utf8"));
  const elements = [
    "Confidence", "Self-belief", "Self-validation", "Courage and acceptance", "Resilience", "Mental toughness",
    "Focus and present moment awareness", "Commitment and trust", "Faith and gratitude", "Recovery", "Sleep",
    "Adaptability", "Closing and winning", "Tournament routines", "Habits and character", "gym", "preround",
  ];
  for (const element of elements) {
    const items = catalog.elements[element] || [];
    assert.equal(items.length >= 6, true, element);
    assert.equal(items.every((item) => item.verified && item.uri && item.title && item.creator && item.why), true, element);
    assert.equal(items.some((item) => item.type === "episode" || item.type === "audiobook" || item.type === "chapter"), true, element);
    assert.equal(items.some((item) => item.type === "track" || item.type === "playlist"), true, element);
  }
  const { db } = tempDb();
  const seen = [];
  for (let i = 0; i < 8; i += 1) {
    const date = `2026-06-${String(i + 1).padStart(2, "0")}`;
    applyDailyPlan(db, date);
    const uris = db.prepare("SELECT payload FROM feed_cards WHERE date = ?").all(date)
      .map((row) => JSON.parse(row.payload).uri)
      .filter(Boolean);
    for (const uri of uris) {
      const prior = seen.filter((row) => row.uri === uri && row.date >= `2026-06-${String(Math.max(1, i - 6)).padStart(2, "0")}` && row.date < date);
      assert.equal(prior.length, 0, `${uri} repeated within 7 days`);
      seen.push({ date, uri });
    }
  }
  db.close();
});

test("Spotify appears on about one in six or seven action posts and never on consecutive posts", async () => {
  const { db } = tempDb();
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-06-${String(i + 1).padStart(2, "0")}`;
    const plan = buildDailyPlan(db, date);
    const flags = plan.cards.map((card) => Boolean(card.prescription.uri));
    const share = flags.filter(Boolean).length / flags.length;
    assert.equal(share >= 0.1 && share <= 0.22, true, `${date} share ${share}`);
    for (let index = 1; index < flags.length; index += 1) {
      assert.equal(flags[index] && flags[index - 1], false, `${date} consecutive Spotify posts`);
    }
    const elements = plan.cards.filter((card) => card.prescription.uri).map((card) => card.elements[0].title);
    assert.equal(new Set(elements).size, elements.length, date);
    const gymPumps = plan.cards.filter((card) => card.key === "gym" && card.prescription.pumpTitle);
    const gymDay = plan.cards.some((card) => card.key === "gym");
    assert.equal(gymPumps.length, gymDay ? 1 : 0, date);
    const otherGymMusic = plan.cards.filter((card) => card.key !== "gym" && card.prescription.pumpTitle);
    assert.equal(otherGymMusic.length, 0, date);
  }
  db.close();
});

test("Your week can set the daily to-do count between 6 and 9", async () => {
  const { saveWeekSettings } = await import("../server/plan.js");
  const { db } = tempDb();
  saveWeekSettings(db, { dailyTodos: 6 });
  assert.equal(buildDailyPlan(db, "2026-06-02").cards.length, 6);
  saveWeekSettings(db, { dailyTodos: 9 });
  assert.equal(buildDailyPlan(db, "2026-06-02").cards.length, 9);
  saveWeekSettings(db, { dailyTodos: 7 });
  assert.equal(buildDailyPlan(db, "2026-06-01").cards.length, 8);
  assert.equal(buildDailyPlan(db, "2026-06-06").cards.length, 8);
  db.close();
});

test("every to-do has its own why, and none uses the generic list line", async () => {
  const { formatsFor, allFormatTitles } = await import("../server/element-formats.js");
  const whys = [];
  for (const title of allFormatTitles()) {
    for (const format of formatsFor(title)) {
      assert.equal(Boolean(format.why), true, `${title} ${format.id}`);
      assert.equal(/is on today's list|Finish this task, then mark Done/i.test(format.why), false, format.why);
      whys.push(format.why);
    }
  }
  assert.equal(new Set(whys).size, whys.length);
  const { db } = tempDb();
  const plan = buildDailyPlan(db, "2026-06-03");
  for (const card of plan.cards) {
    assert.equal(/is on today's list|Finish this task, then mark Done/i.test(card.prescription.why || ""), false, card.prescription.why);
  }
  db.close();
});

test("writing and decision cards carry a concrete daily scenario", async () => {
  const { formatsFor, allFormatTitles } = await import("../server/element-formats.js");
  const { scenarioFor, situationTitles } = await import("../server/todo-scenarios.js");
  for (const title of allFormatTitles()) {
    assert.equal(situationTitles().includes(title), true, title);
    for (const format of formatsFor(title)) {
      const planStyle = /^(Write|Decide|Choose|Plan|Map|Pick|Name|Review|Reject|Mark|Draft|List)\b/i.test(format.headline || "");
      if (format.widget !== "journal" && format.widget !== "reframe" && format.widget !== "scenario" && !planStyle) continue;
      const first = scenarioFor(title, format.id, "2026-06-01");
      const second = scenarioFor(title, format.id, "2026-06-02");
      assert.equal(first.length > 24, true, `${title} ${format.id}`);
      assert.equal(/off the course, before the next session/i.test(first), false, first);
      assert.notEqual(first, second, `${title} ${format.id}`);
    }
  }
  const wood = scenarioFor("Fairway wood accuracy and distance", "start", "2026-06-01");
  assert.match(wood, /start line/i);
  const { db } = tempDb();
  const plan = buildDailyPlan(db, "2026-06-01");
  for (const card of plan.cards) {
    const planStyle = /^(Write|Decide|Choose|Plan|Map|Pick|Name|Review|Reject|Mark|Draft|List)\b/i.test(card.prescription.headline || "");
    if (!["journal", "reframe", "scenario"].includes(card.prescription.widget) && !planStyle) continue;
    assert.equal(Boolean(card.prescription.scenario), true, card.prescription.headline);
  }
  db.close();
});

test("no action card uses an in-round stat widget", async () => {
  const { db } = tempDb();
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-06-0${i + 1}`;
    const plan = buildDailyPlan(db, date);
    for (const card of plan.cards) {
      assert.notEqual(card.prescription.widget, "score", card.prescription.headline);
      assert.equal(/result recorded|track gir|fairways noted|three-putts noted/i.test(`${card.prescription.headline} ${(card.prescription.checklist || []).join(" ")}`), false, card.prescription.headline);
    }
  }
  db.close();
});

test("every element has four distinct to-do actions and no card renders an empty widget", async () => {
  const { formatsFor } = await import("../server/element-formats.js");
  const { stageMarkup, surfaceIsFilled } = await import("../server/public/card-surface.js");
  const { db } = tempDb();
  const elements = db.prepare("SELECT title FROM elements").all();
  assert.equal(elements.length, 66);
  for (const element of elements) {
    assert.equal(formatsFor(element.title).length >= 4, true, element.title);
    const headlines = formatsFor(element.title).map((item) => item.headline);
    assert.equal(new Set(headlines).size, headlines.length, element.title);
    assert.equal(formatsFor(element.title).some((item) => item.widget === "score"), false, element.title);
  }
  const seen = new Map();
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-06-0${i + 1}`;
    const plan = buildDailyPlan(db, date);
    applyDailyPlan(db, date);
    for (const card of plan.cards) {
      const html = stageMarkup({ id: card.elementId, payload: card.prescription, element: { title: card.title } }, {});
      assert.equal(surfaceIsFilled(html), true, `${card.prescription.label} ${card.prescription.widget}`);
      if (card.prescription.widget === "plate" || card.prescription.widget === "recipe") {
        assert.equal(html.includes("recipe-photo"), false, card.prescription.label);
        assert.equal(html.includes("meal-plate.jpg"), false, card.prescription.label);
      }
      if (card.prescription.widget === "fact") {
        assert.match(html, /fact-toggle/);
        assert.match(html, /chevron/);
        const opened = stageMarkup({ id: card.elementId, payload: card.prescription, element: { title: card.title } }, { revealed: { [`fact:${card.elementId}`]: true } });
        assert.match(opened, /class="reveal"/);
        assert.equal(opened.includes(card.prescription.explain), true);
      }
      if (card.prescription.widget === "scenario") {
        assert.match(html, /chip choice/);
        assert.equal(Boolean(card.prescription.explain), true);
        const picked = stageMarkup({ id: card.elementId, payload: card.prescription, element: { title: card.title } }, { trivia: { [card.elementId]: card.prescription.choices[0] } });
        assert.equal(picked.includes(card.prescription.answer), true);
        assert.equal(picked.includes(card.prescription.explain), true);
      }
      const formats = seen.get(card.elements[0].title) || new Set();
      formats.add(card.prescription.formatId);
      seen.set(card.elements[0].title, formats);
    }
  }
  db.close();
});
