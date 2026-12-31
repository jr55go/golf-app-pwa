import test from "node:test";
import assert from "node:assert/strict";
import { blockedReason, isGolfSkill, planFor, scoreItem } from "../server/relevance.js";
import { payloadFor } from "../server/curator.js";

test("the blocklist rejects violent or unrelated trivia", () => {
  const item = {
    question: "Which professional wrestler fell to his death from the ring?",
    category: "Entertainment",
    choices: ["A", "B"],
    answer: "A",
    source: "Open Trivia DB",
  };
  assert.match(blockedReason(item), /blocklist/);
  const plan = planFor("Golf rules and knowledge");
  assert.equal(scoreItem(plan, item, "trivia").ok, false);
});

test("the relevance gate drops unrelated API items", () => {
  const plan = planFor("Hydration");
  const unrelated = {
    question: "Who won the 1998 football championship?",
    category: "Sports",
    source: "Open Trivia DB",
  };
  const verdict = scoreItem(plan, unrelated, "trivia");
  assert.equal(verdict.ok, false);
});

test("golf-skill cards stay authored and never become a science card", () => {
  const skill = planFor("Putting speed control");
  assert.equal(isGolfSkill("Putting speed control"), true);
  const payload = payloadFor("science", {
    science: [{ title: "Unrelated sky note", explanation: "Not a golf card.", source: "Keep" }],
    trivia: [],
    images: { byElement: {} },
    music: [],
  }, 0, { title: "Putting speed control", pillar: "Miss management and recovery" });
  assert.notEqual(payload.kind, "science");
  assert.equal(["Keep", "Spotify"].includes(payload.source), true);
});

test("Risk and reward assessment stays on an authored golf card", () => {
  const payload = payloadFor("science", {
    science: [{ title: "Unrelated sky note", explanation: "Not a golf card.", source: "Keep" }],
    trivia: [],
    images: { byElement: {} },
    music: [],
  }, 0, { title: "Target selection", pillar: "Risk and reward assessment" });
  assert.notEqual(payload.kind, "science");
});
