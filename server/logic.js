import { isoNow, now } from "./clock.js";
import { allSettings, getSetting, setSetting } from "./db.js";
import {
  addDays,
  compareDates,
  dateInZone,
  eachDate,
  endOfZonedDay,
  isTimeString,
  isValidTimeZone,
  minutesBetween,
  timeInZone,
  weekdayInZone,
  weekStartMonday,
} from "./time.js";

function parseWeekdays(raw) {
  try {
    const days = JSON.parse(raw);
    if (!Array.isArray(days)) return [];
    return [...new Set(days.map(Number).filter((d) => d >= 0 && d <= 6))].sort();
  } catch {
    return [];
  }
}

function moneyOrNull(raw) {
  if (raw === "" || raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function settingsView(db) {
  const s = allSettings(db);
  return {
    timezone: s.timezone || "America/Phoenix",
    dailyPenaltyCap: Number(s.daily_penalty_cap || 2),
    weeklyEarningCapCents: moneyOrNull(s.weekly_earning_cap_cents),
    savingsGoalCents: moneyOrNull(s.savings_goal_cents),
    startedOn: s.started_on || "",
    onboardingComplete: s.onboarding_complete === "1" || Boolean(s.started_on),
    theme: s.theme || "system",
  };
}

export function todayDate(db) {
  return dateInZone(now(), settingsView(db).timezone);
}

function itemFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    weekdays: parseWeekdays(row.weekdays),
    timeOfDay: row.time_of_day,
    deadline: row.deadline,
    rewardCents: row.reward_cents,
    penaltyText: row.penalty_text,
    practiceTargetKind: row.practice_target_kind,
    practiceTargetValue: row.practice_target_value,
    practiceTargetUnit: row.practice_target_unit,
    archived: Boolean(row.archived),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export function listItems(db, { includeArchived = false } = {}) {
  const sql = includeArchived
    ? "SELECT * FROM items ORDER BY archived, sort_order, id"
    : "SELECT * FROM items WHERE archived = 0 ORDER BY sort_order, id";
  return db.prepare(sql).all().map(itemFromRow);
}

export function getItem(db, id) {
  return itemFromRow(db.prepare("SELECT * FROM items WHERE id = ?").get(id));
}

export function listAreas(db, { includeArchived = false } = {}) {
  const sql = includeArchived
    ? "SELECT id, name, sort_order AS sortOrder, archived FROM practice_areas ORDER BY archived, sort_order, id"
    : "SELECT id, name, sort_order AS sortOrder, archived FROM practice_areas WHERE archived = 0 ORDER BY sort_order, id";
  return db.prepare(sql).all().map((row) => ({ ...row, archived: Boolean(row.archived) }));
}

function getArea(db, id) {
  if (id == null) return null;
  const row = db.prepare("SELECT id, name, sort_order AS sortOrder, archived FROM practice_areas WHERE id = ?").get(id);
  return row ? { ...row, archived: Boolean(row.archived) } : null;
}

function drillsFor(db, itemId, { includeArchived = false } = {}) {
  const sql = includeArchived
    ? `SELECT d.id, d.item_id AS itemId, d.area_id AS areaId, d.title, d.score_enabled AS scoreEnabled,
              d.sort_order AS sortOrder, d.archived, a.name AS areaName
       FROM drills d LEFT JOIN practice_areas a ON a.id = d.area_id
       WHERE d.item_id = ? ORDER BY d.archived, d.sort_order, d.id`
    : `SELECT d.id, d.item_id AS itemId, d.area_id AS areaId, d.title, d.score_enabled AS scoreEnabled,
              d.sort_order AS sortOrder, d.archived, a.name AS areaName
       FROM drills d LEFT JOIN practice_areas a ON a.id = d.area_id
       WHERE d.item_id = ? AND d.archived = 0 ORDER BY d.sort_order, d.id`;
  return db.prepare(sql).all(itemId).map((row) => ({
    ...row,
    scoreEnabled: Boolean(row.scoreEnabled),
    archived: Boolean(row.archived),
  }));
}

function scheduledOn(item, date, timeZone) {
  if (item.archived) return false;
  return item.weekdays.includes(weekdayInZone(date, timeZone));
}

function completion(db, itemId, date) {
  return db.prepare("SELECT * FROM completions WHERE item_id = ? AND date = ?").get(itemId, date);
}

function loggedSeconds(db, itemId, date) {
  const row = db
    .prepare("SELECT COALESCE(SUM(duration_seconds), 0) AS n FROM practice_sessions WHERE item_id = ? AND date = ?")
    .get(itemId, date);
  return Number(row.n);
}

function loggedCount(db, itemId, date) {
  const row = db
    .prepare("SELECT COALESCE(SUM(count_value), 0) AS n FROM practice_sessions WHERE item_id = ? AND date = ?")
    .get(itemId, date);
  return Number(row.n);
}

function timerRow(db) {
  return db
    .prepare("SELECT item_id AS itemId, area_id AS areaId, started_at AS startedAt FROM timer WHERE id = 1")
    .get();
}

function runningSecondsFor(db, itemId, date, timeZone) {
  const timer = timerRow(db);
  if (!timer?.itemId || timer.itemId !== itemId || !timer.startedAt) return 0;
  const startDate = dateInZone(new Date(timer.startedAt), timeZone);
  if (startDate !== date) return 0;
  const end = date === dateInZone(now(), timeZone) ? now() : endOfZonedDay(date, timeZone);
  return minutesBetween(timer.startedAt, end);
}

export function practiceSeconds(db, itemId, date, timeZone) {
  return loggedSeconds(db, itemId, date) + runningSecondsFor(db, itemId, date, timeZone);
}

function practiceProgress(db, item, date, timeZone) {
  const seconds = practiceSeconds(db, item.id, date, timeZone);
  const count = loggedCount(db, item.id, date);
  const kind = item.practiceTargetKind || "minutes";
  const target = Math.max(1, Number(item.practiceTargetValue) || 1);
  const current = kind === "count" ? count : Math.floor(seconds / 60);
  return {
    seconds,
    minutes: Math.floor(seconds / 60),
    count,
    kind,
    target,
    unit: item.practiceTargetUnit || (kind === "count" ? "reps" : "minutes"),
    met: current >= target,
  };
}

function activeEarn(db, itemId, date) {
  return db
    .prepare("SELECT * FROM ledger WHERE kind = 'earn' AND reversed = 0 AND item_id = ? AND date = ?")
    .get(itemId, date);
}

function weekEarnedCents(db, date) {
  const start = weekStartMonday(date);
  const end = addDays(start, 6);
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS n
       FROM ledger
       WHERE kind = 'earn' AND reversed = 0 AND date >= ? AND date <= ?`
    )
    .get(start, end);
  return Number(row.n);
}

function grantEarn(db, item, date) {
  if (activeEarn(db, item.id, date)) return 0;
  const settings = settingsView(db);
  let amount = Math.max(0, Number(item.rewardCents) || 0);
  if (settings.weeklyEarningCapCents != null) {
    const remaining = Math.max(0, settings.weeklyEarningCapCents - weekEarnedCents(db, date));
    amount = Math.min(amount, remaining);
  }
  db.prepare(
    `INSERT INTO ledger (kind, amount_cents, item_id, date, note, reversed, created_at)
     VALUES ('earn', ?, ?, ?, ?, 0, ?)`
  ).run(amount, item.id, date, item.title, isoNow());
  return amount;
}

function reverseEarn(db, itemId, date) {
  const earn = activeEarn(db, itemId, date);
  if (!earn) return 0;
  db.prepare("UPDATE ledger SET reversed = 1 WHERE id = ?").run(earn.id);
  db.prepare(
    `INSERT INTO ledger (kind, amount_cents, item_id, date, note, reversed, created_at)
     VALUES ('unearn', ?, ?, ?, ?, 0, ?)`
  ).run(earn.amount_cents, itemId, date, earn.note, isoNow());
  return earn.amount_cents;
}

function markComplete(db, item, date, note = null) {
  const existing = completion(db, item.id, date);
  if (!existing) {
    db.prepare("INSERT INTO completions (item_id, date, completed_at, note) VALUES (?, ?, ?, ?)").run(
      item.id,
      date,
      isoNow(),
      note
    );
  } else if (note != null) {
    db.prepare("UPDATE completions SET note = ? WHERE item_id = ? AND date = ?").run(note, item.id, date);
  }
  grantEarn(db, item, date);
}

function markIncomplete(db, itemId, date) {
  db.prepare("DELETE FROM completions WHERE item_id = ? AND date = ?").run(itemId, date);
  reverseEarn(db, itemId, date);
}

function syncPracticeCompletion(db, item, date, timeZone) {
  if (item.kind !== "practice") return;
  const progress = practiceProgress(db, item, date, timeZone);
  const done = Boolean(completion(db, item.id, date));
  if (progress.met && !done) markComplete(db, item, date);
  if (!progress.met && done) markIncomplete(db, item.id, date);
}

function stopTimerInternal(db, endedAt = now()) {
  const timer = timerRow(db);
  if (!timer?.itemId || !timer.startedAt) return null;
  const settings = settingsView(db);
  const item = getItem(db, timer.itemId);
  const start = new Date(timer.startedAt);
  const startDate = dateInZone(start, settings.timezone);
  const dayEnd = endOfZonedDay(startDate, settings.timezone);
  const stopAt = endedAt.getTime() > dayEnd.getTime() ? dayEnd : endedAt;
  const seconds = minutesBetween(timer.startedAt, stopAt);
  if (seconds > 0 && item) {
    db.prepare(
      `INSERT INTO practice_sessions (
         item_id, area_id, date, started_at, ended_at, duration_seconds, count_value, note, source, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, 'timer', ?)`
    ).run(item.id, timer.areaId || null, startDate, timer.startedAt, stopAt.toISOString(), seconds, isoNow());
  }
  db.prepare("UPDATE timer SET item_id = NULL, area_id = NULL, started_at = NULL WHERE id = 1").run();
  if (item) syncPracticeCompletion(db, item, startDate, settings.timezone);
  return { itemId: timer.itemId, date: startDate, seconds };
}

function settleCrossedTimer(db) {
  const timer = timerRow(db);
  if (!timer?.startedAt) return;
  const tz = settingsView(db).timezone;
  const startDate = dateInZone(new Date(timer.startedAt), tz);
  const today = dateInZone(now(), tz);
  if (compareDates(startDate, today) < 0) {
    stopTimerInternal(db, endOfZonedDay(startDate, tz));
  }
}

function dayKind(db, date) {
  return db.prepare("SELECT kind FROM day_log WHERE date = ?").get(date)?.kind || null;
}

function closeDay(db, date) {
  if (dayKind(db, date)) return;
  const settings = settingsView(db);
  const tz = settings.timezone;
  settleCrossedTimer(db);
  const items = listItems(db).filter((item) => scheduledOn(item, date, tz));
  for (const item of items) {
    if (item.kind === "practice") syncPracticeCompletion(db, item, date, tz);
  }
  const missed = items.filter((item) => !completion(db, item.id, date) && item.penaltyText);
  const cap = Math.max(0, settings.dailyPenaltyCap);
  missed.slice(0, cap).forEach((item) => {
    db.prepare(
      `INSERT INTO penalties (item_id, item_title, date, text, status, created_at)
       VALUES (?, ?, ?, ?, 'owed', ?)`
    ).run(item.id, item.title, date, item.penaltyText, isoNow());
  });
  db.prepare("INSERT INTO day_log (date, kind, closed_at) VALUES (?, 'closed', ?)").run(date, isoNow());
}

export function completeOnboarding(db) {
  const today = dateInZone(now(), settingsView(db).timezone);
  setSetting(db, "onboarding_complete", "1");
  if (!getSetting(db, "started_on")) setSetting(db, "started_on", today);
  return bootstrap(db);
}

export function rollover(db) {
  const settings = settingsView(db);
  const today = dateInZone(now(), settings.timezone);
  if (!settings.onboardingComplete) {
    settleCrossedTimer(db);
    syncTodayPractice(db);
    return;
  }
  if (!settings.startedOn) {
    setSetting(db, "started_on", today);
    settings.startedOn = today;
  }
  settleCrossedTimer(db);
  const yesterday = addDays(today, -1);
  if (compareDates(settings.startedOn, yesterday) > 0) {
    syncTodayPractice(db);
    return;
  }
  for (const date of eachDate(settings.startedOn, yesterday)) {
    if (!dayKind(db, date)) closeDay(db, date);
  }
  syncTodayPractice(db);
}

function syncTodayPractice(db) {
  const settings = settingsView(db);
  const today = dateInZone(now(), settings.timezone);
  for (const item of listItems(db)) {
    if (item.kind === "practice" && scheduledOn(item, today, settings.timezone)) {
      syncPracticeCompletion(db, item, today, settings.timezone);
    }
  }
}

function overdue(item, date, timeZone, done) {
  if (done || !item.deadline) return false;
  if (date !== dateInZone(now(), timeZone)) return false;
  return timeInZone(now(), timeZone) > item.deadline;
}

function latestNote(db, itemId, date) {
  const row = db
    .prepare(
      `SELECT note FROM practice_sessions
       WHERE item_id = ? AND date = ? AND note IS NOT NULL AND note != ''
       ORDER BY id DESC LIMIT 1`
    )
    .get(itemId, date);
  return row?.note || "";
}

function todayScores(db, drillId, date) {
  return db
    .prepare(
      `SELECT id, makes, attempts, note, created_at AS createdAt
       FROM drill_scores WHERE drill_id = ? AND date = ? ORDER BY id`
    )
    .all(drillId, date);
}

function todayItemView(db, item, date, timeZone) {
  const done = Boolean(completion(db, item.id, date));
  const progress = item.kind === "practice" ? practiceProgress(db, item, date, timeZone) : null;
  const drills =
    item.kind === "practice"
      ? drillsFor(db, item.id).map((drill) => ({
          ...drill,
          checked: Boolean(
            db.prepare("SELECT 1 AS ok FROM drill_checks WHERE drill_id = ? AND date = ?").get(drill.id, date)
          ),
          scores: todayScores(db, drill.id, date),
        }))
      : [];
  const sessions =
    item.kind === "practice"
      ? db
          .prepare(
            `SELECT s.id, s.area_id AS areaId, a.name AS areaName, s.duration_seconds AS durationSeconds,
                    s.count_value AS countValue, s.note, s.source, s.created_at AS createdAt
             FROM practice_sessions s
             LEFT JOIN practice_areas a ON a.id = s.area_id
             WHERE s.item_id = ? AND s.date = ?
             ORDER BY s.id`
          )
          .all(item.id, date)
      : [];
  return {
    ...item,
    done,
    overdue: overdue(item, date, timeZone, done),
    practiceSeconds: progress?.seconds || 0,
    practiceMinutes: progress?.minutes || 0,
    practiceCount: progress?.count || 0,
    practiceProgress: progress,
    drills,
    sessions,
    note: completion(db, item.id, date)?.note || latestNote(db, item.id, date),
    earn: activeEarn(db, item.id, date)?.amount_cents ?? 0,
  };
}

export function todayView(db) {
  rollover(db);
  const settings = settingsView(db);
  const date = dateInZone(now(), settings.timezone);
  const rest = dayKind(db, date) === "rest";
  const items = listItems(db)
    .filter((item) => scheduledOn(item, date, settings.timezone))
    .map((item) => todayItemView(db, item, date, settings.timezone));
  const timer = timerRow(db);
  const area = timer?.areaId ? getArea(db, timer.areaId) : null;
  return {
    date,
    timezone: settings.timezone,
    now: now().toISOString(),
    rest,
    items,
    areas: listAreas(db),
    doneCount: items.filter((i) => i.done).length,
    totalCount: items.length,
    timer: timer?.itemId
      ? {
          itemId: timer.itemId,
          areaId: timer.areaId,
          areaName: area?.name || null,
          startedAt: timer.startedAt,
          elapsedSeconds: minutesBetween(timer.startedAt, now()),
        }
      : null,
    owedCount: owedPenalties(db).length,
    fund: fundView(db),
  };
}

export function completeCheck(db, itemId, note) {
  rollover(db);
  const item = getItem(db, itemId);
  if (!item || item.archived) throw httpError(404, "Item not found");
  if (item.kind !== "check") throw httpError(400, "Practice items complete when the target is hit");
  const settings = settingsView(db);
  const date = dateInZone(now(), settings.timezone);
  if (!scheduledOn(item, date, settings.timezone)) throw httpError(400, "Item is not scheduled today");
  markComplete(db, item, date, note ?? null);
  return todayView(db);
}

export function uncompleteCheck(db, itemId) {
  rollover(db);
  const item = getItem(db, itemId);
  if (!item) throw httpError(404, "Item not found");
  if (item.kind !== "check") throw httpError(400, "Practice completion follows the logged target");
  markIncomplete(db, item.id, todayDate(db));
  return todayView(db);
}

function requirePracticeToday(db, itemId) {
  const item = getItem(db, itemId);
  if (!item || item.archived || item.kind !== "practice") throw httpError(404, "Practice item not found");
  const settings = settingsView(db);
  const date = dateInZone(now(), settings.timezone);
  if (!scheduledOn(item, date, settings.timezone)) throw httpError(400, "Practice is not scheduled today");
  return { item, date, settings };
}

function resolveAreaId(db, areaId) {
  if (areaId == null || areaId === "") return null;
  const area = getArea(db, Number(areaId));
  if (!area || area.archived) throw httpError(400, "Unknown practice area");
  return area.id;
}

export function startTimer(db, itemId, areaId) {
  rollover(db);
  const { item } = requirePracticeToday(db, itemId);
  const resolvedArea = resolveAreaId(db, areaId);
  const timer = timerRow(db);
  if (timer?.itemId && (timer.itemId !== item.id || (resolvedArea && timer.areaId !== resolvedArea))) {
    stopTimerInternal(db);
  }
  if (!timerRow(db)?.itemId) {
    db.prepare("UPDATE timer SET item_id = ?, area_id = ?, started_at = ? WHERE id = 1").run(
      item.id,
      resolvedArea,
      isoNow()
    );
  }
  return todayView(db);
}

export function stopTimer(db, countValue) {
  rollover(db);
  const timer = timerRow(db);
  const stopped = stopTimerInternal(db);
  if (stopped && countValue != null && countValue !== "") {
    const count = Number(countValue);
    if (!Number.isInteger(count) || count < 0 || count > 5000) throw httpError(400, "Count must be a whole number");
    if (count > 0) {
      const last = db
        .prepare("SELECT id FROM practice_sessions WHERE item_id = ? AND date = ? ORDER BY id DESC LIMIT 1")
        .get(stopped.itemId, stopped.date);
      if (last) db.prepare("UPDATE practice_sessions SET count_value = ? WHERE id = ?").run(count, last.id);
      const item = getItem(db, stopped.itemId);
      if (item) syncPracticeCompletion(db, item, stopped.date, settingsView(db).timezone);
    }
  } else if (!stopped && timer?.itemId) {
    syncTodayPractice(db);
  }
  syncTodayPractice(db);
  return todayView(db);
}

export function logPractice(db, itemId, body) {
  rollover(db);
  const { item, date, settings } = requirePracticeToday(db, itemId);
  const minutes = body.minutes == null || body.minutes === "" ? 0 : Number(body.minutes);
  const count = body.count == null || body.count === "" ? 0 : Number(body.count);
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 24 * 60) {
    throw httpError(400, "Minutes must be between 0 and 1440");
  }
  if (!Number.isInteger(count) || count < 0 || count > 5000) {
    throw httpError(400, "Count must be a whole number");
  }
  if (minutes <= 0 && count <= 0) throw httpError(400, "Log minutes, a count, or both");
  const areaId = resolveAreaId(db, body.areaId);
  db.prepare(
    `INSERT INTO practice_sessions (
       item_id, area_id, date, started_at, ended_at, duration_seconds, count_value, note, source, created_at
     ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, 'manual', ?)`
  ).run(item.id, areaId, date, Math.round(minutes * 60), count, body.note ? String(body.note).slice(0, 500) : null, isoNow());
  syncPracticeCompletion(db, item, date, settings.timezone);
  return todayView(db);
}

export function setPracticeNote(db, itemId, note) {
  rollover(db);
  const item = getItem(db, itemId);
  if (!item || item.kind !== "practice") throw httpError(404, "Practice item not found");
  const date = todayDate(db);
  const text = String(note || "").slice(0, 500);
  const last = db
    .prepare("SELECT id FROM practice_sessions WHERE item_id = ? AND date = ? ORDER BY id DESC LIMIT 1")
    .get(item.id, date);
  if (last) {
    db.prepare("UPDATE practice_sessions SET note = ? WHERE id = ?").run(text, last.id);
  } else {
    db.prepare(
      `INSERT INTO practice_sessions (
         item_id, area_id, date, started_at, ended_at, duration_seconds, count_value, note, source, created_at
       ) VALUES (?, NULL, ?, NULL, NULL, 0, 0, ?, 'manual', ?)`
    ).run(item.id, date, text, isoNow());
  }
  return todayView(db);
}

export function toggleDrill(db, drillId, checked) {
  rollover(db);
  const drill = db.prepare("SELECT * FROM drills WHERE id = ?").get(drillId);
  if (!drill) throw httpError(404, "Drill not found");
  const date = todayDate(db);
  if (checked) {
    db.prepare("INSERT OR IGNORE INTO drill_checks (drill_id, date, checked_at) VALUES (?, ?, ?)").run(
      drillId,
      date,
      isoNow()
    );
  } else {
    db.prepare("DELETE FROM drill_checks WHERE drill_id = ? AND date = ?").run(drillId, date);
  }
  return todayView(db);
}

export function addDrillScore(db, drillId, body) {
  rollover(db);
  const drill = db.prepare("SELECT * FROM drills WHERE id = ?").get(drillId);
  if (!drill) throw httpError(404, "Drill not found");
  if (!drill.score_enabled) throw httpError(400, "This drill does not keep a score");
  const makes = Number(body.makes);
  const attempts = Number(body.attempts);
  if (!Number.isInteger(makes) || !Number.isInteger(attempts) || attempts <= 0 || makes < 0 || makes > attempts) {
    throw httpError(400, "Score must be makes out of attempts");
  }
  db.prepare(
    "INSERT INTO drill_scores (drill_id, date, makes, attempts, note, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(drillId, todayDate(db), makes, attempts, body.note ? String(body.note).slice(0, 200) : null, isoNow());
  db.prepare("INSERT OR IGNORE INTO drill_checks (drill_id, date, checked_at) VALUES (?, ?, ?)").run(
    drillId,
    todayDate(db),
    isoNow()
  );
  return todayView(db);
}

export function markRest(db, rest) {
  rollover(db);
  const date = todayDate(db);
  if (rest) {
    db.prepare(
      "INSERT INTO day_log (date, kind, closed_at) VALUES (?, 'rest', ?) ON CONFLICT(date) DO UPDATE SET kind = 'rest', closed_at = excluded.closed_at"
    ).run(date, isoNow());
  } else if (dayKind(db, date) === "rest") {
    db.prepare("DELETE FROM day_log WHERE date = ?").run(date);
  }
  return todayView(db);
}

export function owedPenalties(db) {
  return db
    .prepare(
      `SELECT id, item_id AS itemId, item_title AS itemTitle, date, text, status, created_at AS createdAt
       FROM penalties WHERE status = 'owed' ORDER BY date, id`
    )
    .all();
}

export function recentPenalties(db) {
  return db
    .prepare(
      `SELECT id, item_id AS itemId, item_title AS itemTitle, date, text, status,
              created_at AS createdAt, resolved_at AS resolvedAt
       FROM penalties ORDER BY id DESC LIMIT 40`
    )
    .all();
}

export function resolvePenalty(db, id, status) {
  if (!["done", "waived"].includes(status)) throw httpError(400, "Status must be done or waived");
  const row = db.prepare("SELECT * FROM penalties WHERE id = ?").get(id);
  if (!row) throw httpError(404, "Penalty not found");
  db.prepare("UPDATE penalties SET status = ?, resolved_at = ? WHERE id = ?").run(status, isoNow(), id);
  return { owed: owedPenalties(db), recent: recentPenalties(db) };
}

export function fundView(db) {
  const earned = Number(
    db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM ledger WHERE kind = 'earn' AND reversed = 0").get().n
  );
  const transferred = Number(
    db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM ledger WHERE kind = 'transfer'").get().n
  );
  const spent = Number(
    db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM ledger WHERE kind = 'spend'").get().n
  );
  const settings = settingsView(db);
  const today = dateInZone(now(), settings.timezone);
  return {
    earnedCents: earned,
    transferredCents: transferred,
    spentCents: spent,
    pendingCents: earned - transferred,
    balanceCents: transferred - spent,
    weekEarnedCents: weekEarnedCents(db, today),
    weeklyEarningCapCents: settings.weeklyEarningCapCents,
    savingsGoalCents: settings.savingsGoalCents,
    entries: db
      .prepare(
        `SELECT id, kind, amount_cents AS amountCents, item_id AS itemId, date, note, reversed, created_at AS createdAt
         FROM ledger ORDER BY id DESC LIMIT 50`
      )
      .all(),
  };
}

export function transferPending(db, amountCents) {
  rollover(db);
  const fund = fundView(db);
  const amount = amountCents == null ? fund.pendingCents : Number(amountCents);
  if (!Number.isInteger(amount) || amount <= 0) throw httpError(400, "Transfer amount must be a positive number of cents");
  if (amount > fund.pendingCents) throw httpError(400, "That is more than the earned amount waiting to transfer");
  db.prepare(
    `INSERT INTO ledger (kind, amount_cents, item_id, date, note, reversed, created_at)
     VALUES ('transfer', ?, NULL, ?, 'Moved into reward fund', 0, ?)`
  ).run(amount, todayDate(db), isoNow());
  return fundView(db);
}

export function spendFromFund(db, amountCents, note) {
  rollover(db);
  const fund = fundView(db);
  const amount = Number(amountCents);
  if (!Number.isInteger(amount) || amount <= 0) throw httpError(400, "Spend amount must be a positive number of cents");
  if (amount > fund.balanceCents) throw httpError(400, "That is more than the fund balance");
  db.prepare(
    `INSERT INTO ledger (kind, amount_cents, item_id, date, note, reversed, created_at)
     VALUES ('spend', ?, NULL, ?, ?, 0, ?)`
  ).run(amount, todayDate(db), String(note || "Spent from reward fund").slice(0, 200), isoNow());
  return fundView(db);
}

function validateItemInput(body) {
  const title = String(body.title || "").trim();
  if (!title) throw httpError(400, "Title is required");
  if (!["check", "practice"].includes(body.kind)) throw httpError(400, "Kind must be check or practice");
  const days = Array.isArray(body.weekdays) ? body.weekdays.map(Number) : [];
  const weekdays = [...new Set(days.filter((d) => d >= 0 && d <= 6))].sort();
  if (!weekdays.length) throw httpError(400, "Pick at least one weekday");
  if (body.timeOfDay && !isTimeString(body.timeOfDay)) throw httpError(400, "Time of day must be HH:MM");
  if (body.deadline && !isTimeString(body.deadline)) throw httpError(400, "Deadline must be HH:MM");
  const rewardCents = Number(body.rewardCents ?? 0);
  if (!Number.isInteger(rewardCents) || rewardCents < 0 || rewardCents > 100000) {
    throw httpError(400, "Reward must be a whole number of cents");
  }
  const out = {
    title: title.slice(0, 80),
    kind: body.kind,
    weekdays: JSON.stringify(weekdays),
    time_of_day: body.timeOfDay || null,
    deadline: body.deadline || null,
    reward_cents: rewardCents,
    penalty_text: body.penaltyText ? String(body.penaltyText).trim().slice(0, 120) : null,
    practice_target_kind: null,
    practice_target_value: null,
    practice_target_unit: null,
  };
  if (body.kind === "practice") {
    const kind = body.practiceTargetKind === "count" ? "count" : "minutes";
    const value = Number(body.practiceTargetValue ?? (kind === "count" ? 50 : 45));
    if (!Number.isInteger(value) || value < 1 || value > (kind === "count" ? 5000 : 600)) {
      throw httpError(400, kind === "count" ? "Count target must be 1 to 5000" : "Minute target must be 1 to 600");
    }
    const unit = String(body.practiceTargetUnit || (kind === "count" ? "balls" : "minutes")).trim().slice(0, 24);
    out.practice_target_kind = kind;
    out.practice_target_value = value;
    out.practice_target_unit = unit || (kind === "count" ? "balls" : "minutes");
  }
  if (Array.isArray(body.drills)) {
    out.drills = body.drills
      .map((d) => (typeof d === "string" ? { title: d } : d))
      .map((d) => ({
        id: d.id == null || d.id === "" ? null : Number(d.id),
        title: String(d.title || "").trim().slice(0, 80),
        areaId: d.areaId == null || d.areaId === "" ? null : Number(d.areaId),
        scoreEnabled: Boolean(d.scoreEnabled),
      }))
      .filter((d) => d.title)
      .slice(0, 16);
  }
  return out;
}

function replaceDrills(db, itemId, drills) {
  const existing = drillsFor(db, itemId, { includeArchived: true });
  const keepIds = new Set();
  const insert = db.prepare(
    "INSERT INTO drills (item_id, area_id, title, score_enabled, sort_order, archived) VALUES (?, ?, ?, ?, ?, 0)"
  );
  const update = db.prepare(
    "UPDATE drills SET area_id = ?, title = ?, score_enabled = ?, sort_order = ?, archived = 0 WHERE id = ? AND item_id = ?"
  );
  drills.forEach((drill, i) => {
    const areaId = drill.areaId ? resolveAreaId(db, drill.areaId) : null;
    const match =
      (drill.id && existing.find((row) => row.id === Number(drill.id))) ||
      existing.find((row) => row.title === drill.title && !keepIds.has(row.id));
    if (match) {
      update.run(areaId, drill.title, drill.scoreEnabled ? 1 : 0, i + 1, match.id, itemId);
      keepIds.add(match.id);
    } else {
      const result = insert.run(itemId, areaId, drill.title, drill.scoreEnabled ? 1 : 0, i + 1);
      keepIds.add(Number(result.lastInsertRowid));
    }
  });
  for (const row of existing) {
    if (!keepIds.has(row.id)) db.prepare("UPDATE drills SET archived = 1 WHERE id = ?").run(row.id);
  }
}

export function createItem(db, body) {
  const data = validateItemInput(body);
  const max = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS n FROM items").get().n;
  const result = db
    .prepare(
      `INSERT INTO items (
        title, kind, weekdays, time_of_day, deadline, reward_cents, penalty_text,
        practice_target_kind, practice_target_value, practice_target_unit,
        archived, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      data.title,
      data.kind,
      data.weekdays,
      data.time_of_day,
      data.deadline,
      data.reward_cents,
      data.penalty_text,
      data.practice_target_kind,
      data.practice_target_value,
      data.practice_target_unit,
      max + 1,
      isoNow()
    );
  const id = Number(result.lastInsertRowid);
  if (data.kind === "practice" && data.drills) replaceDrills(db, id, data.drills);
  return itemDetail(db, id);
}

export function updateItem(db, id, body) {
  const item = getItem(db, id);
  if (!item) throw httpError(404, "Item not found");
  const data = validateItemInput({
    title: item.title,
    kind: item.kind,
    weekdays: item.weekdays,
    timeOfDay: item.timeOfDay,
    deadline: item.deadline,
    rewardCents: item.rewardCents,
    penaltyText: item.penaltyText,
    practiceTargetKind: item.practiceTargetKind,
    practiceTargetValue: item.practiceTargetValue,
    practiceTargetUnit: item.practiceTargetUnit,
    ...body,
  });
  db.prepare(
    `UPDATE items SET title = ?, kind = ?, weekdays = ?, time_of_day = ?, deadline = ?,
      reward_cents = ?, penalty_text = ?, practice_target_kind = ?, practice_target_value = ?, practice_target_unit = ?
     WHERE id = ?`
  ).run(
    data.title,
    data.kind,
    data.weekdays,
    data.time_of_day,
    data.deadline,
    data.reward_cents,
    data.penalty_text,
    data.practice_target_kind,
    data.practice_target_value,
    data.practice_target_unit,
    id
  );
  if (data.kind === "practice" && data.drills) replaceDrills(db, id, data.drills);
  if (data.kind !== "practice") db.prepare("UPDATE drills SET archived = 1 WHERE item_id = ?").run(id);
  return itemDetail(db, id);
}

export function archiveItem(db, id, archived = true) {
  const item = getItem(db, id);
  if (!item) throw httpError(404, "Item not found");
  const timer = timerRow(db);
  if (archived && timer?.itemId === id) stopTimerInternal(db);
  db.prepare("UPDATE items SET archived = ? WHERE id = ?").run(archived ? 1 : 0, id);
  return itemDetail(db, id);
}

export function itemDetail(db, id) {
  const item = getItem(db, id);
  if (!item) throw httpError(404, "Item not found");
  return { ...item, drills: drillsFor(db, id, { includeArchived: false }) };
}

export function createArea(db, name) {
  const title = String(name || "").trim().slice(0, 40);
  if (!title) throw httpError(400, "Area name is required");
  const max = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS n FROM practice_areas").get().n;
  const result = db.prepare("INSERT INTO practice_areas (name, sort_order, archived) VALUES (?, ?, 0)").run(title, max + 1);
  return listAreas(db, { includeArchived: true }).find((a) => a.id === Number(result.lastInsertRowid));
}

export function updateArea(db, id, body) {
  const area = getArea(db, id);
  if (!area) throw httpError(404, "Area not found");
  if (body.name != null) {
    const title = String(body.name).trim().slice(0, 40);
    if (!title) throw httpError(400, "Area name is required");
    db.prepare("UPDATE practice_areas SET name = ? WHERE id = ?").run(title, id);
  }
  if (body.archived != null) {
    db.prepare("UPDATE practice_areas SET archived = ? WHERE id = ?").run(body.archived ? 1 : 0, id);
  }
  return getArea(db, id);
}

export function updateSettings(db, body) {
  if (body.timezone != null) {
    if (!isValidTimeZone(body.timezone)) throw httpError(400, "Unknown timezone");
    setSetting(db, "timezone", body.timezone);
  }
  if (body.theme != null) {
    if (!["system", "light", "dark"].includes(body.theme)) throw httpError(400, "Theme must be system, light, or dark");
    setSetting(db, "theme", body.theme);
  }
  if (body.dailyPenaltyCap != null) {
    const cap = Number(body.dailyPenaltyCap);
    if (!Number.isInteger(cap) || cap < 0 || cap > 10) throw httpError(400, "Daily penalty cap must be 0 to 10");
    setSetting(db, "daily_penalty_cap", String(cap));
  }
  if ("weeklyEarningCapCents" in body) {
    if (body.weeklyEarningCapCents == null || body.weeklyEarningCapCents === "") {
      setSetting(db, "weekly_earning_cap_cents", "");
    } else {
      const cents = Number(body.weeklyEarningCapCents);
      if (!Number.isInteger(cents) || cents < 0) throw httpError(400, "Weekly cap must be cents");
      setSetting(db, "weekly_earning_cap_cents", String(cents));
    }
  }
  if ("savingsGoalCents" in body) {
    if (body.savingsGoalCents == null || body.savingsGoalCents === "") {
      setSetting(db, "savings_goal_cents", "");
    } else {
      const cents = Number(body.savingsGoalCents);
      if (!Number.isInteger(cents) || cents < 0) throw httpError(400, "Savings goal must be cents");
      setSetting(db, "savings_goal_cents", String(cents));
    }
  }
  return settingsView(db);
}

function areaSecondsForDate(db, date, timeZone) {
  const rows = db
    .prepare(
      `SELECT COALESCE(a.name, 'Untagged') AS name, COALESCE(SUM(s.duration_seconds), 0) AS seconds,
              COALESCE(SUM(s.count_value), 0) AS countValue
       FROM practice_sessions s
       LEFT JOIN practice_areas a ON a.id = s.area_id
       WHERE s.date = ?
       GROUP BY COALESCE(a.name, 'Untagged')`
    )
    .all(date);
  const timer = timerRow(db);
  if (timer?.startedAt && date === dateInZone(now(), timeZone)) {
    const startDate = dateInZone(new Date(timer.startedAt), timeZone);
    if (startDate === date) {
      const name = timer.areaId ? getArea(db, timer.areaId)?.name || "Untagged" : "Untagged";
      const extra = minutesBetween(timer.startedAt, now());
      const existing = rows.find((r) => r.name === name);
      if (existing) existing.seconds += extra;
      else rows.push({ name, seconds: extra, countValue: 0 });
    }
  }
  return rows.map((r) => ({
    name: r.name,
    minutes: Math.floor(Number(r.seconds) / 60),
    seconds: Number(r.seconds),
    count: Number(r.countValue),
  }));
}

function daySummary(db, date, timeZone) {
  const kind = dayKind(db, date);
  const items = listItems(db, { includeArchived: true }).filter((item) => {
    if (item.archived && !completion(db, item.id, date) && loggedSeconds(db, item.id, date) === 0 && loggedCount(db, item.id, date) === 0) {
      return false;
    }
    return item.weekdays.includes(weekdayInZone(date, timeZone));
  });
  const scheduled = items.length;
  const done = items.filter((item) => completion(db, item.id, date)).length;
  const practiceSecondsTotal = items
    .filter((item) => item.kind === "practice")
    .reduce((sum, item) => sum + practiceSeconds(db, item.id, date, timeZone), 0);
  return {
    date,
    kind: kind || "open",
    scheduled,
    done,
    complete: scheduled > 0 && done === scheduled,
    practiceMinutes: Math.floor(practiceSecondsTotal / 60),
    areas: areaSecondsForDate(db, date, timeZone),
  };
}

function streakFrom(days, predicate) {
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const day = days[i];
    if (day.kind === "open" && i === days.length - 1) {
      if (predicate(day)) streak += 1;
      continue;
    }
    if (day.kind === "rest" || predicate(day)) streak += 1;
    else break;
  }
  return streak;
}

function drillProgress(db) {
  const drills = db
    .prepare(
      `SELECT d.id, d.title, d.score_enabled AS scoreEnabled, a.name AS areaName
       FROM drills d LEFT JOIN practice_areas a ON a.id = d.area_id
       WHERE d.archived = 0 AND d.score_enabled = 1
       ORDER BY d.sort_order, d.id`
    )
    .all();
  return drills.map((drill) => {
    const points = db
      .prepare(
        `SELECT date, SUM(makes) AS makes, SUM(attempts) AS attempts
         FROM drill_scores WHERE drill_id = ?
         GROUP BY date ORDER BY date DESC LIMIT 12`
      )
      .all(drill.id)
      .reverse()
      .map((row) => ({
        date: row.date,
        makes: Number(row.makes),
        attempts: Number(row.attempts),
        pct: Number(row.attempts) ? Math.round((Number(row.makes) / Number(row.attempts)) * 100) : 0,
      }));
    return {
      id: drill.id,
      title: drill.title,
      areaName: drill.areaName,
      points,
    };
  });
}

export function historyView(db) {
  rollover(db);
  const settings = settingsView(db);
  const today = dateInZone(now(), settings.timezone);
  const start = addDays(today, -29);
  const days = eachDate(start, today).map((date) => daySummary(db, date, settings.timezone));
  const areaTotals = {};
  for (const day of days) {
    for (const area of day.areas) {
      if (!areaTotals[area.name]) areaTotals[area.name] = { name: area.name, minutes: 0, count: 0 };
      areaTotals[area.name].minutes += area.minutes;
      areaTotals[area.name].count += area.count;
    }
  }
  const split = Object.values(areaTotals).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
  const totalAreaMinutes = split.reduce((sum, a) => sum + a.minutes, 0);
  return {
    today,
    currentStreak: streakFrom(days, (d) => d.complete),
    practiceStreak: streakFrom(days, (d) => d.practiceMinutes > 0),
    recent: days.slice(-14),
    practiceDays: days.map((d) => ({ date: d.date, minutes: d.practiceMinutes, areas: d.areas })),
    areaSplit: split.map((a) => ({
      ...a,
      pct: totalAreaMinutes ? Math.round((a.minutes / totalAreaMinutes) * 100) : 0,
    })),
    drillProgress: drillProgress(db),
    totalPracticeMinutes: days.reduce((sum, d) => sum + d.practiceMinutes, 0),
  };
}

export function bootstrap(db) {
  rollover(db);
  return {
    settings: settingsView(db),
    items: listItems(db, { includeArchived: true }).map((item) => ({
      ...item,
      drills: drillsFor(db, item.id, { includeArchived: false }),
    })),
    areas: listAreas(db, { includeArchived: true }),
    today: todayView(db),
    penalties: { owed: owedPenalties(db), recent: recentPenalties(db) },
    fund: fundView(db),
    history: historyView(db),
  };
}
