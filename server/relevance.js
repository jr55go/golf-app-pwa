import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PLAN = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "plan.json"), "utf8"));
export const TRIVIA_BANK = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "trivia.json"), "utf8")).questions;
export const BLOCKLIST = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "blocklist.json"), "utf8")).terms;

const GOLF_SKILL = new Set(
  PLAN.elements.filter((row) => row.golfSkill).map((row) => row.title)
);

export function planFor(title, pillar = "") {
  return (
    PLAN.elements.find((row) => row.title === title && (!pillar || row.pillar === pillar)) ||
    PLAN.elements.find((row) => row.title === title) ||
    null
  );
}

export function isGolfSkill(title) {
  return GOLF_SKILL.has(title);
}

function textOf(item) {
  return [
    item?.question,
    item?.category,
    item?.title,
    item?.explanation,
    item?.caption,
    item?.artist,
    item?.album,
    ...(item?.choices || []),
    ...(item?.tags || []),
    ...(item?.themes || []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function blockedReason(item) {
  const text = ` ${textOf(item)} `;
  for (const term of BLOCKLIST) {
    if (text.includes(term.toLowerCase())) return `blocklist:${term.trim()}`;
  }
  return "";
}

export function keywordScore(plan, item) {
  const text = textOf(item);
  let score = 0;
  for (const word of plan?.keywords || []) {
    if (text.includes(String(word).toLowerCase())) score += 1;
  }
  return score;
}

export function categoryAllowed(plan, item, source) {
  if (source !== "trivia") return true;
  const allowed = plan?.triviaCategories || [];
  if (!allowed.length) return false;
  const category = String(item?.category || "").toLowerCase();
  if (allowed.includes(21) && /sport|golf/.test(category)) return true;
  if (allowed.includes(17) && /science|nature|body|nutrition|hydration|sleep|recovery/.test(category)) return true;
  if (item?.source === "Keep") return true;
  return false;
}

export function sourceAllowed(plan, source) {
  return (plan?.apis || []).includes(source);
}

export function nasaAllowed(plan, item) {
  if (!plan || !sourceAllowed(plan, "nasa")) return false;
  if (plan.golfSkill && !plan.nasaMode) return false;
  const title = String(item?.title || "").toLowerCase();
  if (plan.nasaMode === "weather") return /wind|weather|storm|cloud|hurricane|atmosphere/.test(title);
  if (plan.nasaMode === "awe") return /earth|horizon|perspective|apollo|orbit|blue marble/.test(title);
  return false;
}

export function imageAllowed(plan, item) {
  const text = textOf(item);
  if (/historic|vintage|antique|19\d{2}|1[0-8]\d{2}|engraving|postcard|bag tag/.test(text)) return false;
  return keywordScore(plan, item) > 0 || (plan?.search?.openverse || "").split(" ").some((word) => word.length > 3 && text.includes(word));
}

export function lichessAllowed(plan, item) {
  if (!plan?.lichess) return false;
  const rating = Number(item?.rating || 0);
  return !rating || (rating >= 800 && rating <= 2000);
}

export function musicAllowed(plan) {
  return Boolean(plan?.mood) && sourceAllowed(plan, "spotify");
}

export function scoreItem(plan, item, source) {
  const blocked = blockedReason(item);
  if (blocked) return { ok: false, score: 0, reason: blocked };
  if (!plan) return { ok: false, score: 0, reason: "no-plan" };
  if (source === "nasa" && !nasaAllowed(plan, item)) return { ok: false, score: 0, reason: "nasa-not-allowed" };
  if (source === "openverse" && !imageAllowed(plan, item)) return { ok: false, score: 0, reason: "image-mismatch" };
  if (source === "lichess" && !lichessAllowed(plan, item)) return { ok: false, score: 0, reason: "lichess-not-allowed" };
  if ((source === "spotify" || source === "musicbrainz") && !musicAllowed(plan)) {
    return { ok: false, score: 0, reason: "music-not-allowed" };
  }
  if (source === "trivia" && !categoryAllowed(plan, item, source)) {
    return { ok: false, score: 0, reason: "trivia-category" };
  }
  const score = keywordScore(plan, item) + (item?.source === "Keep" ? 2 : 0);
  if (source === "trivia" && score < 1) return { ok: false, score, reason: "trivia-keywords" };
  if (score < 1 && source !== "lichess" && source !== "spotify") {
    return { ok: false, score, reason: "low-score" };
  }
  return { ok: true, score, reason: "pass" };
}

export function logRejection(source, element, reason, title) {
  console.error(`curator reject source=${source} element=${element} reason=${reason} title=${String(title || "").slice(0, 80)}`);
}

export async function modelAllows(item, plan) {
  const endpoint = process.env.KEEP_MODEL_URL;
  if (!endpoint) return true;
  const prompt = `Is this item clearly about "${plan.title}" for the goal "${PLAN.centralGoal}"? Reply yes or no and one short reason.\n${textOf(item).slice(0, 400)}`;
  const url = endpoint.endsWith("/api/generate") || endpoint.endsWith("/chat/completions")
    ? endpoint
    : endpoint.replace(/\/$/, "") + (endpoint.includes("11434") ? "/api/generate" : "/v1/chat/completions");
  const body = url.includes("/api/generate")
    ? { prompt, stream: false }
    : { messages: [{ role: "user", content: prompt }], max_tokens: 40 };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return true;
    const data = await res.json();
    const text = String(data.response || data.choices?.[0]?.message?.content || "").toLowerCase();
    return !text.startsWith("no");
  } catch {
    return true;
  }
}

export function authoredActivity(plan, index, kind = "") {
  const list = plan?.activities || [];
  const matched = kind ? list.filter((row) => row.kind === kind) : list;
  const usable = list.filter((row) => !["chess", "music", "science", "image", "trivia"].includes(row.kind));
  const pool = matched.length ? matched : (usable.length ? usable : list);
  return pool[index % Math.max(pool.length, 1)] || {
    kind: "reflection",
    caption: `${plan?.title || "Goal"}: take the next committed action.`,
    prompt: `What is the next committed action for ${plan?.title || "this goal"}?`,
    source: "Keep",
  };
}

export function authoredTrivia(plan, index) {
  const topics = new Set((plan?.keywords || []).map((word) => word.toLowerCase()));
  const title = String(plan?.title || "").toLowerCase();
  const preferred = [];
  if (/rule/.test(title)) preferred.push("rules");
  if (/hydrat/.test(title)) preferred.push("hydration");
  if (/nutrition/.test(title)) preferred.push("nutrition");
  if (/sleep/.test(title)) preferred.push("sleep");
  if (/recovery|mobility/.test(title)) preferred.push("recovery");
  if (/iq|strategy|management/.test(title)) preferred.push("strategy");
  const matches = TRIVIA_BANK.filter((row) => {
    if (/rule/.test(title)) return row.category === "Golf rules";
    return preferred.length
      ? (row.topics || []).some((topic) => preferred.includes(topic))
      : (row.topics || []).some((topic) => topics.has(topic) || title.includes(topic));
  });
  const bank = matches.length ? matches : TRIVIA_BANK.filter((row) => row.topics.includes("golf"));
  return bank[index % bank.length];
}

export function kindForPlan(plan, index) {
  const kinds = plan?.kinds?.length ? plan.kinds : ["reflection"];
  if (plan?.nasaMode && kinds.includes("science") && index % 2 === 0) return "science";
  if (plan?.lichess && kinds.includes("chess") && index % 3 === 0) return "chess";
  if (plan?.mood && kinds.includes("music") && index % 2 === 1) return "music";
  return kinds[index % kinds.length];
}
