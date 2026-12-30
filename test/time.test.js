import test from "node:test";
import assert from "node:assert/strict";
import { dateInZone, weekdayInZone, weekStartMonday, zonedLocalToUtc } from "../server/time.js";

test("America/Phoenix stays on MST with no DST shift", () => {
  const winter = zonedLocalToUtc("2026-01-15", "00:00", "America/Phoenix");
  const summer = zonedLocalToUtc("2026-07-15", "00:00", "America/Phoenix");
  assert.equal(winter.toISOString(), "2026-01-15T07:00:00.000Z");
  assert.equal(summer.toISOString(), "2026-07-15T07:00:00.000Z");
  assert.equal(dateInZone(new Date("2026-06-02T06:30:00.000Z"), "America/Phoenix"), "2026-06-01");
  assert.equal(weekdayInZone("2026-06-01", "America/Phoenix"), 1);
  assert.equal(weekStartMonday("2026-06-03"), "2026-06-01");
});
