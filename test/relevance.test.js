import test from "node:test";
import assert from "node:assert/strict";
import { blockedReason, isGolfSkill, nasaAllowed, planFor, scoreItem } from "../server/relevance.js";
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

test("NASA never appears on golf-skill elements", () => {
  const skill = planFor("Putting speed control");
  assert.equal(isGolfSkill("Putting speed control"), true);
  assert.equal(nasaAllowed(skill, { title: "Earth wind and weather", explanation: "A weather image." }), false);
  assert.equal(nasaAllowed(planFor("Environmental assessment"), { title: "Earth wind and weather", explanation: "A weather image." }), true);
  const payload = payloadFor("science", {
    science: [{ title: "Uranus rings", explanation: "Romeo and Juliet quote", source: "NASA" }],
    trivia: [],
    chess: [],
    images: { byElement: {} },
    music: [],
  }, 0, { title: "Putting speed control", pillar: "Miss management and recovery" });
  assert.notEqual(payload.source, "NASA");
  assert.notEqual(payload.kind, "science");
});

test("Risk and reward assessment does not take a NASA Uranus card", () => {
  const payload = payloadFor("science", {
    science: [{ title: "Uranus rings", explanation: "A Romeo and Juliet quote about the rings.", source: "NASA" }],
    trivia: [],
    chess: [],
    images: { byElement: {} },
    music: [],
  }, 0, { title: "Target selection", pillar: "Risk and reward assessment" });
  assert.notEqual(payload.source, "NASA");
});
