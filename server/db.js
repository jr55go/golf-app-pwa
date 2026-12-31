import fs from "node:fs";
import path from "node:path";
import { openSqlite } from "./sqlite.js";
import { isoNow } from "./clock.js";
import { CENTRAL_GOAL, PILLARS, actionsFor } from "./harada.js";

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('check', 'practice')),
  weekdays TEXT NOT NULL,
  time_of_day TEXT,
  deadline TEXT,
  reward_cents INTEGER NOT NULL DEFAULT 0,
  penalty_text TEXT,
  practice_target_kind TEXT CHECK(practice_target_kind IN ('minutes', 'count')),
  practice_target_value INTEGER,
  practice_target_unit TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_areas (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS drills (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  area_id INTEGER REFERENCES practice_areas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  score_enabled INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS completions (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  note TEXT,
  PRIMARY KEY (item_id, date)
);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  area_id INTEGER REFERENCES practice_areas(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  count_value INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  source TEXT NOT NULL CHECK(source IN ('timer', 'manual')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drill_checks (
  drill_id INTEGER NOT NULL REFERENCES drills(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (drill_id, date)
);

CREATE TABLE IF NOT EXISTS drill_scores (
  id INTEGER PRIMARY KEY,
  drill_id INTEGER NOT NULL REFERENCES drills(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  makes INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS timer (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  area_id INTEGER REFERENCES practice_areas(id) ON DELETE SET NULL,
  started_at TEXT
);

CREATE TABLE IF NOT EXISTS day_log (
  date TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('closed', 'rest')),
  closed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS penalties (
  id INTEGER PRIMARY KEY,
  item_id INTEGER,
  item_title TEXT NOT NULL,
  date TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('owed', 'done', 'waived')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('earn', 'unearn', 'transfer', 'spend')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
  item_id INTEGER,
  date TEXT,
  note TEXT,
  reversed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS active_earn
  ON ledger(item_id, date)
  WHERE kind = 'earn' AND reversed = 0;

CREATE INDEX IF NOT EXISTS sessions_item_date ON practice_sessions(item_id, date);
CREATE INDEX IF NOT EXISTS sessions_area_date ON practice_sessions(area_id, date);
CREATE INDEX IF NOT EXISTS drill_scores_drill ON drill_scores(drill_id, date);
CREATE INDEX IF NOT EXISTS penalties_status ON penalties(status);
CREATE INDEX IF NOT EXISTS ledger_kind ON ledger(kind);

CREATE TABLE IF NOT EXISTS pillars (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS elements (
  id INTEGER PRIMARY KEY,
  pillar_id INTEGER NOT NULL REFERENCES pillars(id),
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  developed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY,
  element_id INTEGER NOT NULL REFERENCES elements(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS feed_days (
  date TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  refresh_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS feed_cards (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  element_id INTEGER NOT NULL REFERENCES elements(id),
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('active', 'done')),
  action_id INTEGER REFERENCES actions(id),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS goal_completions (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  element_id INTEGER NOT NULL REFERENCES elements(id),
  action_id INTEGER,
  card_id INTEGER,
  note TEXT,
  completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_cache (
  key TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_plans (
  date TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plan_swaps (
  id INTEGER PRIMARY KEY,
  card_id INTEGER,
  date TEXT NOT NULL,
  from_what TEXT,
  to_what TEXT,
  swapped_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feed_stream (
  date TEXT NOT NULL,
  idx INTEGER NOT NULL,
  slot_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  card_id INTEGER,
  filler_id TEXT,
  pillar TEXT,
  banner TEXT,
  locked INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, idx)
);

CREATE TABLE IF NOT EXISTS card_skips (
  date TEXT NOT NULL,
  card_id INTEGER NOT NULL,
  skips INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0,
  pending_return INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, card_id)
);

CREATE TABLE IF NOT EXISTS skip_appearances (
  date TEXT NOT NULL,
  slot_id TEXT NOT NULL,
  card_id INTEGER NOT NULL,
  PRIMARY KEY (date, slot_id)
);

CREATE TABLE IF NOT EXISTS filler_seen (
  filler_id TEXT NOT NULL,
  date TEXT NOT NULL,
  PRIMARY KEY (filler_id, date)
);

CREATE TABLE IF NOT EXISTS filler_xp (
  date TEXT NOT NULL,
  slot_id TEXT NOT NULL,
  PRIMARY KEY (date, slot_id)
);

CREATE TABLE IF NOT EXISTS player_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  combo REAL NOT NULL DEFAULT 1,
  streak INTEGER NOT NULL DEFAULT 0,
  last_streak_date TEXT NOT NULL DEFAULT '',
  cards_since_skip INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS daily_quests (
  date TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target INTEGER NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, quest_id)
);
`;

const DEFAULTS = {
  timezone: "America/Phoenix",
  daily_penalty_cap: "2",
  weekly_earning_cap_cents: "",
  savings_goal_cents: "",
  started_on: "",
  onboarding_complete: "1",
  theme: "system",
  central_goal: CENTRAL_GOAL,
  skip_threshold: "3",
};

export const DEFAULT_AREAS = [
  "Putting",
  "Short game",
  "Wedges",
  "Irons",
  "Driver / woods",
  "On-course",
];

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "keep.sqlite");
  const db = openSqlite(dbPath);
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  migrateCoachSchema(db);
  db.prepare("INSERT OR IGNORE INTO timer (id, item_id, area_id, started_at) VALUES (1, NULL, NULL, NULL)").run();
  const insertSetting = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(DEFAULTS)) {
    insertSetting.run(key, value);
  }
  seedIfEmpty(db);
  seedHarada(db);
  return db;
}

function columnNames(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
}

function addColumn(db, table, name, spec) {
  if (!columnNames(db, table).includes(name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${spec}`);
  }
}

function migrateCoachSchema(db) {
  addColumn(db, "feed_cards", "planned_start", "TEXT");
  addColumn(db, "feed_cards", "planned_end", "TEXT");
  addColumn(db, "feed_cards", "swapped", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "goal_completions", "action_title", "TEXT");
  addColumn(db, "goal_completions", "planned_start", "TEXT");
  addColumn(db, "goal_completions", "planned_end", "TEXT");
  addColumn(db, "goal_completions", "values_json", "TEXT");
  addColumn(db, "goal_completions", "timezone", "TEXT");
  addColumn(db, "feed_days", "plan_version", "INTEGER NOT NULL DEFAULT 0");
  db.prepare("UPDATE pillars SET name = ? WHERE name = ?").run("Practice and competition", "Focus and present moment awareness");
  db.prepare("UPDATE pillars SET name = ? WHERE name = ?").run("Ball striking", "Course strategy mapping");
}

function seedHarada(db) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM elements").get().n;
  if (count > 0) return;
  const insertPillar = db.prepare("INSERT INTO pillars (name, sort_order) VALUES (?, ?)");
  const insertElement = db.prepare("INSERT INTO elements (pillar_id, title, sort_order, developed) VALUES (?, ?, ?, 0)");
  const insertAction = db.prepare("INSERT INTO actions (element_id, title, sort_order) VALUES (?, ?, ?)");
  PILLARS.forEach((pillar, pillarIndex) => {
    const pillarId = Number(insertPillar.run(pillar.name, pillarIndex + 1).lastInsertRowid);
    pillar.goals.forEach((goal, goalIndex) => {
      const elementId = Number(insertElement.run(pillarId, goal, goalIndex + 1).lastInsertRowid);
      actionsFor(goal).forEach((title, actionIndex) => {
        insertAction.run(elementId, title, actionIndex + 1);
      });
    });
  });
}

export async function backupDatabase(db, destPath) {
  await db.backup(destPath);
}

function seedIfEmpty(db) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM items").get().n;
  if (count > 0) return;

  const areaInsert = db.prepare("INSERT INTO practice_areas (name, sort_order, archived) VALUES (?, ?, 0)");
  const areaIds = {};
  DEFAULT_AREAS.forEach((name, i) => {
    const result = areaInsert.run(name, i + 1);
    areaIds[name] = Number(result.lastInsertRowid);
  });

  const created = isoNow();
  const insert = db.prepare(`
    INSERT INTO items (
      title, kind, weekdays, time_of_day, deadline, reward_cents, penalty_text,
      practice_target_kind, practice_target_value, practice_target_unit,
      archived, sort_order, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);

  const examples = [
    ["Practice", "practice", "[0,1,2,3,4,5,6]", null, null, 200, "Run 1 mile", "minutes", 45, "minutes", 1],
    ["Mobility and stretch", "check", "[0,1,2,3,4,5,6]", "07:30", null, 50, "15 bodyweight squats", null, null, null, 2],
    ["Strength session", "check", "[1,3,5]", "17:30", null, 150, "Add 12 push-ups tomorrow", null, null, null, 3],
    ["Easy walk", "check", "[0,1,2,3,4,5,6]", null, "20:00", 50, "10 minute easy jog", null, null, null, 4],
    ["Plan tomorrow", "check", "[0,1,2,3,4]", "21:00", null, 50, "12 reverse lunges", null, null, null, 5],
  ];

  const ids = [];
  for (const row of examples) {
    const result = insert.run(...row, created);
    ids.push(Number(result.lastInsertRowid));
  }

  const practiceId = ids[0];
  const drill = db.prepare(`
    INSERT INTO drills (item_id, area_id, title, score_enabled, sort_order, archived)
    VALUES (?, ?, ?, ?, ?, 0)
  `);
  const drills = [
    ["Gate drill", areaIds["Putting"], 1, 1],
    ["3-6-9 ladder", areaIds["Putting"], 1, 2],
    ["Up-and-down challenge", areaIds["Short game"], 1, 3],
    ["Clock chips", areaIds["Short game"], 1, 4],
    ["Wedge distance ladder", areaIds["Wedges"], 1, 5],
    ["9-shot drill", areaIds["Irons"], 0, 6],
    ["Fairway finder", areaIds["Driver / woods"], 1, 7],
    ["Pre-shot routine", null, 0, 8],
  ];
  for (const [title, areaId, scored, order] of drills) {
    drill.run(practiceId, areaId, title, scored, order);
  }
}

export function getSetting(db, key) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : "";
}

export function setSetting(db, key, value) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, String(value ?? ""));
}

export function allSettings(db) {
  const rows = db.prepare("SELECT key, value FROM settings").all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
