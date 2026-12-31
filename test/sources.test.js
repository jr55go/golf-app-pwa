import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..");

test("the curator and server make no outside calls besides Spotify", () => {
  const files = [
    "curator/curate.py",
    "server/curator.js",
    "server/plan.js",
    "server/public/app.js",
    "content/images.json",
    "content/plan.json",
    "deploy/env.example",
    "README.md",
  ];
  const banned = [/lichess\.org/i, /opentdb\.com/i, /openverse\.org/i, /wikimedia\.org/i, /api\.nasa\.gov/i, /musicbrainz\.org/i, /science\.nasa\.gov/i];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const pattern of banned) {
      assert.equal(pattern.test(text), false, `${file} still references ${pattern}`);
    }
  }
  const curator = fs.readFileSync(path.join(ROOT, "curator/curate.py"), "utf8");
  assert.match(curator, /open\.spotify\.com\/oembed|spotify_oembed/);
});
