import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../server/db.js";
import { pullSupabase, pushSupabase, supabaseConfigured } from "../server/supabase.js";

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

test("Supabase stays off without credentials and syncs when the server key is set", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert.equal(supabaseConfigured(), false);

  const store = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const table = url.pathname.replace("/rest/v1/", "");
    if (req.headers.authorization !== "Bearer test-service-role") {
      res.statusCode = 401;
      res.end("no");
      return;
    }
    if (req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(store.get(table) || []));
      return;
    }
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      store.set(table, JSON.parse(body || "[]"));
      res.statusCode = 201;
      res.end();
    });
  });
  const port = await listen(server);
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-supabase-"));
  const db = openDatabase(dir);
  try {
    db.prepare("INSERT INTO goal_completions (date, element_id, action_id, card_id, note, completed_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "2026-06-01",
      1,
      null,
      null,
      null,
      "2026-06-01T16:00:00.000Z"
    );
    await pushSupabase(db);
    assert.equal((store.get("elements") || []).length, 66);
    assert.equal((store.get("goal_completions") || []).length, 1);

    db.prepare("DELETE FROM goal_completions").run();
    db.prepare("UPDATE elements SET developed = 1 WHERE id = 1").run();
    await pullSupabase(db);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goal_completions").get().n, 1);
    assert.equal(db.prepare("SELECT developed FROM elements WHERE id = 1").get().developed, 0);
  } finally {
    db.close();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});
