import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { backupDatabase, openDatabase } from "../server/db.js";
import { storageDriver } from "../server/sqlite.js";

test("storage driver opens, persists, and backs up without a native compiler", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-sqlite-"));
  const db = openDatabase(dir);
  assert.ok(["node:sqlite", "sql.js"].includes(storageDriver));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM elements").get().n, 66);
  db.prepare("UPDATE settings SET value = ? WHERE key = ?").run("1", "onboarding_complete");
  const backupPath = path.join(dir, "backup.sqlite");
  await backupDatabase(db, backupPath);
  db.close();

  const reopened = openDatabase(dir);
  assert.equal(reopened.prepare("SELECT value FROM settings WHERE key = ?").get("onboarding_complete").value, "1");
  reopened.close();
  assert.equal(fs.existsSync(backupPath), true);
});
