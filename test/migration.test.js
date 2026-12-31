import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../server/db.js";
import { openSqlite } from "../server/sqlite.js";

test("opening an existing Keep database keeps old rows and adds the Harada map", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-migrate-"));
  const dbPath = path.join(dir, "keep.sqlite");
  const old = openSqlite(dbPath);
  old.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE items (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      weekdays TEXT NOT NULL,
      time_of_day TEXT,
      deadline TEXT,
      reward_cents INTEGER NOT NULL DEFAULT 0,
      penalty_text TEXT,
      practice_target_kind TEXT,
      practice_target_value INTEGER,
      practice_target_unit TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE completions (
      item_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      note TEXT,
      PRIMARY KEY (item_id, date)
    );
    INSERT INTO settings (key, value) VALUES ('timezone', 'America/Phoenix');
    INSERT INTO items (id, title, kind, weekdays, reward_cents, sort_order, created_at)
      VALUES (1, 'Practice', 'practice', '[0,1,2,3,4,5,6]', 200, 1, '2026-01-01T00:00:00.000Z');
    INSERT INTO completions (item_id, date, completed_at) VALUES (1, '2026-01-02', '2026-01-02T18:00:00.000Z');
  `);
  old.close();

  const db = openDatabase(dir);
  assert.equal(db.prepare("SELECT title FROM items WHERE id = 1").get().title, "Practice");
  assert.equal(db.prepare("SELECT date FROM completions WHERE item_id = 1").get().date, "2026-01-02");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM elements").get().n, 66);
  assert.equal(db.prepare("SELECT name FROM pillars ORDER BY sort_order").all().map((row) => row.name).join("|"), [
    "Body",
    "Self-belief",
    "Emotional regulation",
    "Focus and present moment awareness",
    "Risk and reward assessment",
    "Course strategy mapping",
    "Miss management and recovery",
    "Professional development",
  ].join("|"));
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'central_goal'").get().value, "Win multiple LPGA tournaments");
  db.close();

  const again = openDatabase(dir);
  assert.equal(again.prepare("SELECT COUNT(*) AS n FROM items").get().n, 1);
  assert.equal(again.prepare("SELECT COUNT(*) AS n FROM elements").get().n, 66);
  again.close();
});
