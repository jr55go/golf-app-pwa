import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../server/db.js";

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("/api/bootstrap responds in under 500ms with network blocked and no feed for today", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-bootstrap-"));
  const db = openDatabase(dir);
  db.close();
  assert.equal(fs.existsSync(path.join(dir, "keep.sqlite")), true);

  const port = 19000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ["--import", path.join(path.dirname(new URL(import.meta.url).pathname), "hang-fetch.js"), "server/index.js"], {
    cwd: path.join(path.dirname(new URL(import.meta.url).pathname), ".."),
    env: {
      ...process.env,
      DATA_DIR: dir,
      PORT: String(port),
      HOST: "127.0.0.1",
      KEEP_SKIP_CURATOR: "1",
      KEEP_SOLOIST: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });

  try {
    const startedWait = Date.now();
    let healthy = false;
    while (Date.now() - startedWait < 5000) {
      try {
        const health = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (health.ok) {
          healthy = true;
          break;
        }
      } catch {
        await wait(50);
      }
    }
    assert.equal(healthy, true, stderr || "Keep did not start");

    const started = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/bootstrap`);
    const elapsed = Date.now() - started;
    const body = await res.json();
    assert.equal(res.ok, true, JSON.stringify(body));
    assert.equal(Array.isArray(body.feed?.cards), true);
    assert.equal(body.feed.cards.length > 0, true);
    assert.equal(elapsed < 500, true, `bootstrap took ${elapsed}ms`);
    console.log(`bootstrap responded in ${elapsed}ms`);
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => child.on("exit", resolve));
  }
});
