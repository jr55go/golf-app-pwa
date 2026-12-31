import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getSetting, setSetting } from "./db.js";
import { PILLARS } from "./harada.js";
import { buildAssignedPlan } from "./day-plan.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
}

export const GYM = readJson("content/coach/gym.json");
export const PRACTICE = readJson("content/coach/practice.json");
export const PLAY = readJson("content/coach/play.json");
export const NUTRITION = readJson("content/coach/nutrition.json");
export const RECOVERY = readJson("content/coach/recovery.json");
export const MENTAL = readJson("content/coach/mental.json");
export const PROFESSIONAL = readJson("content/coach/professional.json");
export const IMAGES = readJson("content/images.json");
export const LISTEN = readJson("content/spotify.json");
export const TRIVIA = readJson("content/trivia.json").questions;

const LISTEN_TOPIC = {
  Confidence: "confidence",
  "Self-belief": "self-belief",
  "Courage and acceptance": "courage",
  Resilience: "resilience",
  Recovery: "recovery",
};
// Focus is a mindfulness card, not a listen card.


const INAPP = {
  "Faith and gratitude": "gratitude",
  "Self-reflection": "journal",
  "Self-validation": "reframe",
  Sleep: "checklist",
  Hydration: "ounces",
  "Golf rules and knowledge": "quiz",
  "Course management and golf IQ": "scenario",
  "Target selection": "scenario",
  "Performance analysis": "scenario",
  "Mental toughness": "mindful",
  "Focus and present moment awareness": "mindful",
  "Tournament routines": "preshot",
  "Commitment and trust": "visualize",
  Accountability: "journal",
  "Financial stability and management": "checklist",
  Sponsorships: "checklist",
  "Habits and character": "checklist",
  "Time management": "checklist",
  Adaptability: "journal",
  "Consistency and humility": "reframe",
  Nutrition: "meals",
};

export const DEFAULT_WEEK = {
  wake: "06:00",
  bedtime: "22:00",
  hours: {
    mon: { start: "06:30", end: "19:00" },
    tue: { start: "06:30", end: "19:00" },
    wed: { start: "06:30", end: "19:00" },
    thu: { start: "06:30", end: "19:00" },
    fri: { start: "06:30", end: "18:00" },
    sat: { start: "07:00", end: "17:00" },
    sun: { start: "08:00", end: "16:00" },
  },
  gymDays: ["mon", "wed", "fri"],
  practiceStart: "09:00",
  practiceEnd: "15:30",
  playDays: ["sat"],
  mealPrepDay: "sun",
  tournamentDate: "",
  dailyTodos: 7,
  setupComplete: false,
};

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const PLAYLISTS = {
  gym: { title: "Beast Mode", uri: "spotify:playlist:37i9dQZF1DX76Wlfdnj7AP", url: "https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP", why: "Gym warm-up energy before the first working set." },
  focus: { title: "Deep Focus", uri: "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ", url: "https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ", why: "A steady focus bed for the practice block." },
  confidence: { title: "Confidence Boost", uri: "spotify:playlist:37i9dQZF1DX4fpCWaHOned", url: "https://open.spotify.com/playlist/37i9dQZF1DX4fpCWaHOned", why: "Walk-up energy before the first tee shot." },
  recovery: { title: "Peaceful Piano", uri: "spotify:playlist:37i9dQZF1DX4sWSpwq3LiO", url: "https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO", why: "Calm music for the recovery block." },
  sleep: { title: "Sleep", uri: "spotify:playlist:37i9dQZF1DWZd79rJ6a7lp", url: "https://open.spotify.com/playlist/37i9dQZF1DWZd79rJ6a7lp", why: "A wind-down track before lights-out." },
};

export function weekSettings(db) {
  const raw = getSetting(db, "week_plan");
  if (!raw) return { ...DEFAULT_WEEK };
  try {
    return { ...DEFAULT_WEEK, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_WEEK };
  }
}

export function saveWeekSettings(db, body = {}) {
  const next = { ...weekSettings(db), ...body, setupComplete: true };
  const todos = Number(next.dailyTodos);
  next.dailyTodos = Number.isFinite(todos) ? Math.min(9, Math.max(6, Math.round(todos))) : 7;
  setSetting(db, "week_plan", JSON.stringify(next));
  return next;
}

function weekdayKey(date) {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function addDays(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

function minutes(hhmm) {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return h * 60 + m;
}

function clock(total) {
  const value = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(value / 60);
  const m = value % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = ((h + 11) % 12) + 1;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

function windowLabel(start, duration) {
  return `${clock(start)}–${clock(start + duration)}`;
}

function dayIndex(date) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
}

function weekNumber(date) {
  return Math.floor(dayIndex(date) / 7);
}

function tournamentSoon(date, tournamentDate) {
  if (!tournamentDate) return false;
  const delta = (Date.parse(`${tournamentDate}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000;
  return delta >= 0 && delta <= 6;
}

function pickVariant(list, date, salt = 0) {
  if (!list?.length) return null;
  return list[(dayIndex(date) + salt) % list.length];
}

function recentPrescriptions(db, elementId, date) {
  const rows = db.prepare(`
    SELECT payload FROM feed_cards
    WHERE element_id = ? AND date < ? AND date >= ?
  `).all(elementId, date, addDays(date, -7));
  return new Set(rows.map((row) => {
    try { return JSON.parse(row.payload).what; } catch { return ""; }
  }).filter(Boolean));
}

function chooseUnused(variants, used, date, salt) {
  const start = (dayIndex(date) + salt) % variants.length;
  for (let i = 0; i < variants.length; i += 1) {
    const item = variants[(start + i) % variants.length];
    const what = item.what || item.name || item.format;
    if (!used.has(what)) return item;
  }
  return variants[start];
}

function progressNote(db, elementId, week) {
  const scores = db.prepare(`
    SELECT values_json FROM goal_completions
    WHERE element_id = ? AND values_json IS NOT NULL
    ORDER BY completed_at DESC LIMIT 5
  `).all(elementId);
  const parsed = scores.map((row) => {
    try { return JSON.parse(row.values_json); } catch { return null; }
  }).filter(Boolean);
  const last = parsed.find((row) => Number.isFinite(row.score));
  const bump = week % 4;
  return { lastScore: last?.score ?? null, bump };
}

function imageFor(title) {
  const image = IMAGES.byElement?.[title] || null;
  if (!image) return null;
  const text = `${image.caption || ""} ${image.query || ""}`.toLowerCase();
  const need = /hydrat|nutrition|sleep|recovery|mobility/.test(title.toLowerCase())
    ? /water|bottle|meal|food|stretch|yoga|athlete/
    : /golf|green|fairway|course|range|putt|bunker/;
  return need.test(text) ? image : null;
}

function domainFor(title) {
  const text = title.toLowerCase();
  if (/hydrat/.test(text)) return "hydration";
  if (/nutrition/.test(text)) return "nutrition";
  if (/^sleep$/.test(text)) return "sleep";
  if (/^recovery$|mobility/.test(text)) return "recovery";
  if (/putt|green reading|short game|wedge|iron|driv|fairway wood|swing|shot shap|full swing|scrambl|target accuracy|practice quality|dispersion|miss management/.test(text)) return "practice";
  if (/tournament experience|scoring ability|closing|competitive development|multi-round/.test(text)) return "play";
  if (/sponsor|financial|career|business|brand|network|coach|professional|equipment/.test(text)) return "professional";
  if (/course|target selection|club and shot|environment|rules|strategy/.test(text)) return "course";
  return "mental";
}

function practiceArea(title) {
  const text = title.toLowerCase();
  if (/putt|green reading/.test(text)) return "putting";
  if (/wedge/.test(text)) return "wedges";
  if (/short|scrambl|miss management/.test(text)) return "short";
  if (/iron|full swing|swing mechanics|shot shap|strike|target accuracy|dispersion|practice quality/.test(text)) return "irons";
  if (/fairway wood/.test(text)) return "woods";
  if (/driv/.test(text)) return "driver";
  if (/course|target selection|club and shot|environment|rules|strategy/.test(text)) return "oncourse";
  return "irons";
}

function gymKeyForDay(day, week) {
  const cycle = {
    mon: "lower",
    tue: "power",
    wed: "upper",
    thu: "mobility",
    fri: "lower",
    sat: "conditioning",
    sun: "recovery",
  };
  if (week.gymDays?.includes(day) && (day === "mon" || day === "wed" || day === "fri")) {
    return day === "wed" ? "upper" : day === "fri" && weekNumber("2026-01-02") % 2 ? "power" : "lower";
  }
  return cycle[day] || "recovery";
}

export function buildSessions(date, week, taper) {
  const day = weekdayKey(date);
  const hours = week.hours?.[day] || DEFAULT_WEEK.hours[day];
  let cursor = Math.max(minutes(week.wake || "06:00") + 15, minutes(hours.start));
  const endLimit = Math.min(minutes(week.bedtime || "22:00") - 90, minutes(hours.end));
  const sessions = [];
  const place = (id, duration, label) => {
    if (cursor + duration > endLimit) return null;
    const start = cursor;
    cursor += duration + 15;
    const session = { id, start, duration, when: windowLabel(start, duration), label };
    sessions.push(session);
    return session;
  };

  place("wake", 20, "Wake and hydrate");
  place("fuel", 25, "Breakfast");
  if (week.gymDays?.includes(day) && !taper) place("gym", 60, "Gym");
  else if (week.gymDays?.includes(day) && taper) place("gym", 35, "Short gym");
  if (week.playDays?.includes(day)) place("play", taper ? 150 : 210, "Play");
  else place("practice", taper ? 70 : 100, "Practice");
  place("meal", 25, "Midday meal");
  if (!week.playDays?.includes(day)) place("practice2", taper ? 40 : 55, "Second practice");
  if (day === week.mealPrepDay) place("prep", 70, "Meal prep");
  place("admin", 30, "Professional block");
  place("recover", 25, "Recovery");
  const dinnerStart = Math.max(cursor, minutes(week.bedtime || "22:00") - 150);
  if (dinnerStart + 30 <= minutes(week.bedtime || "22:00") - 45) {
    sessions.push({ id: "dinner", start: dinnerStart, duration: 30, when: windowLabel(dinnerStart, 30), label: "Dinner" });
  }
  const windStart = minutes(week.bedtime || "22:00") - 40;
  sessions.push({ id: "wind", start: windStart, duration: 30, when: windowLabel(windStart, 30), label: "Wind-down" });
  sessions.sort((a, b) => a.start - b.start);
  return sessions;
}

function sessionFor(domain, title, sessions) {
  const find = (id) => sessions.find((row) => row.id === id) || sessions[0];
  if (domain === "hydration") return find("wake");
  if (domain === "nutrition") return title === "Nutrition" ? find("prep") || find("fuel") : find("fuel");
  if (domain === "sleep") return find("wind");
  if (domain === "recovery") return find("gym") || find("recover");
  if (domain === "practice" || domain === "course") return find("practice") || find("practice2") || find("play");
  if (domain === "play") return find("play") || find("practice");
  if (domain === "professional") return find("admin");
  if (/mobility/.test(title.toLowerCase())) return find("gym") || find("recover");
  return find("practice") || find("wake");
}

function prescribe(db, element, date, week, sessions, taper) {
  const domain = domainFor(element.title);
  const used = recentPrescriptions(db, element.id, date);
  const weekNo = weekNumber(date);
  const progress = progressNote(db, element.id, weekNo);
  const session = sessionFor(domain, element.title, sessions);
  const day = weekdayKey(date);
  let kind = "challenge";
  let widget = "reps";
  let what = "";
  let how = "";
  let why = "";
  let target = 8;
  let alt = null;
  let music = null;

  if (element.title === "Hydration" || domain === "hydration") {
    const oz = sessions.some((row) => row.id === "play") ? NUTRITION.hydrationOz.long : NUTRITION.hydrationOz.medium;
    what = `Drink ${oz} oz across today's sessions, starting with 20 oz before the first block`;
    how = `Log ounces on this card. Target ${Math.max(80, oz + 40)} oz by dinner. If urine is dark, drink 12 oz and recheck in 30 minutes.`;
    why = "Hydration holds attention and tempo over a long practice or tournament day.";
    widget = "ounces";
    target = Math.max(80, oz + 40);
    kind = "challenge";
  } else if (element.title === "Nutrition" || (domain === "nutrition" && day === week.mealPrepDay)) {
    const recipe = pickVariant(NUTRITION.recipes, date, element.id);
    what = day === week.mealPrepDay
      ? `Meal prep: cook ${recipe.name} for ${recipe.portions}`
      : NUTRITION.fueling.practice;
    how = day === week.mealPrepDay
      ? `Shop the weekly list, cook once, portion into containers, and mark meals prepped. Grocery: ${NUTRITION.grocery.slice(0, 8).join(", ")}.`
      : `${NUTRITION.fueling.gym} ${NUTRITION.fueling.play}`;
    why = `${recipe.why} Fueled sessions are what make the week's practice repeatable.`;
    widget = "meals";
    target = day === week.mealPrepDay ? 4 : 1;
  } else if (domain === "sleep") {
    what = `Lights out at ${week.bedtime || RECOVERY.lightsOut}: phone away, write tomorrow's first session, 5 minutes of breathing`;
    how = RECOVERY.windDown.join(". ") + ".";
    why = "Sleep is when speed and skill consolidate. A fixed lights-out protects tomorrow's first session.";
    widget = "habit";
    kind = "reflection";
    music = PLAYLISTS.sleep;
  } else if (domain === "recovery") {
    const key = week.gymDays?.includes(day) && !taper
      ? (day === "wed" ? "upper" : day === "fri" ? "power" : "lower")
      : (/mobility/.test(element.title.toLowerCase()) ? "mobility" : "recovery");
    const sessionGym = GYM.sessions[key] || GYM.sessions.recovery;
    const variant = chooseUnused(sessionGym.variants, used, date, element.id);
    what = variant.what;
    how = `${GYM.warmup.steps.join("; ")}. ${variant.how}`;
    why = variant.why;
    widget = key === "mobility" || key === "recovery" ? "timer" : "sets";
    target = key === "lower" ? 4 : 3;
    music = key === "recovery" || key === "mobility" ? PLAYLISTS.recovery : PLAYLISTS.gym;
    alt = GYM.sessions.mobility.variants[0];
  } else if (domain === "practice" || domain === "course") {
    const area = practiceArea(element.title);
    const drills = PRACTICE[area] || PRACTICE.irons;
    const drill = chooseUnused(drills.map((row) => ({ ...row, what: `${row.name}: ${row.setup}` })), used, date, element.id);
    const reps = drill.reps + (progress.bump > 1 ? 2 : 0);
    what = `${session.label}: ${drill.name} — ${drill.setup} ${reps} reps`;
    how = `${drill.how} Time: ${drill.minutes} min. Pass: ${drill.pass}. Record makes and attempts.`;
    why = `${element.title} practice transfers only when the target is scored. This block serves the LPGA scoring goal.`;
    widget = "score";
    target = reps;
    kind = /rule/.test(element.title.toLowerCase()) ? "trivia" : "challenge";
    alt = drills[(drills.indexOf(drill) + 1) % drills.length];
    if (alt) alt = { what: `${alt.name}: ${alt.setup}`, how: alt.how, why };
  } else if (domain === "play") {
    const format = chooseUnused(PLAY.map((row) => ({ ...row, what: row.format })), used, date, element.id);
    what = week.playDays?.includes(day) ? `Play: ${format.format}` : `Rehearse tomorrow's play focus: ${format.focus}`;
    how = `Scoring focus: ${format.focus}. Write the score and one decision note after the round or rehearsal.`;
    why = format.why;
    widget = "score";
    target = week.playDays?.includes(day) ? 9 : 1;
    music = PLAYLISTS.confidence;
  } else if (domain === "professional") {
    const task = chooseUnused(PROFESSIONAL.map((row) => ({ ...row, what: row.what })), used, date, element.id + weekNo);
    what = `${task.what}. Deadline: ${task.deadline}.`;
    how = "Do the task in the professional block. Save the note or file before you mark Done.";
    why = task.why;
    widget = "habit";
    kind = "challenge";
  } else {
    const item = chooseUnused(MENTAL.map((row) => ({ ...row, what: row.what })), used, date, element.id);
    what = item.what;
    how = "Do this beside today's gym, practice, or play block. Write one line if the card asks for a note.";
    why = `${item.why} ${element.title} is part of repeating that process under LPGA pressure.`;
    widget = "habit";
    kind = /confidence|courage|resilien/.test(element.title.toLowerCase()) ? "music" : "reflection";
    music = /focus/.test(element.title.toLowerCase()) ? PLAYLISTS.focus : /resilien/.test(element.title.toLowerCase()) ? PLAYLISTS.gym : PLAYLISTS.confidence;
  }

  if (taper && (domain === "practice" || domain === "recovery")) {
    how += " Tournament week: keep the quality, cut the volume by about one third.";
  }
  if (progress.lastScore != null) {
    how += ` Last recorded score: ${progress.lastScore}. Beat it or match it cleanly.`;
  }
  if (used.has(what)) {
    what = `${what} · ${date} progression ${progress.bump + 1}`;
  }

  const image = imageFor(element.title);
  const headline = what;
  const caption = `${session.when} · ${why}`;
  const shaped = applyActionMode(element, {
    kind: music && kind === "music" ? "music" : kind,
    what, how, why, widget, target, music, date,
  });
  what = shaped.what;
  how = shaped.how;
  why = shaped.why;
  kind = shaped.kind;
  widget = shaped.widget;
  if (element.repeated) what = `${what} · ${element.pillar}`;
  if (used.has(what)) what = `${what} · ${date}`;
  const finalHeadline = what;
  const finalCaption = `${session.when} · ${why}`;
  const quick = quickFor(element.title, { ...shaped, what, widget });
  if (!alt) {
    alt = { what: quick, how: "This is the shortest version that still advances the goal.", why };
  }
  return {
    quick,
    mode: shaped.mode,
    inapp: shaped.inapp || "",
    kind,
    domain,
    when: session.when,
    startMin: session.start,
    durationMin: session.duration,
    what,
    how,
    why,
    headline: finalHeadline,
    prompt: what,
    caption: finalCaption,
    widget,
    target,
    targetOz: widget === "ounces" ? target : 0,
    timed: widget === "timer",
    seconds: widget === "timer" ? 180 : 0,
    checkin: widget === "ounces" ? "ounces" : widget,
    alt,
    source: shaped.mode === "listen" ? "Spotify" : "Keep",
    imageUrl: image?.imageUrl || "",
    credit: image?.credit || "",
    license: image?.license || "",
    url: image?.url || music?.url || "",
    title: shaped.mode === "listen" ? shaped.title : "",
    artist: shaped.mode === "listen" ? shaped.artist : "",
    show: shaped.show || "",
    duration: shaped.duration || "",
    uri: shaped.mode === "listen" ? shaped.uri : "",
    artwork: shaped.mode === "listen" ? shaped.artwork : "",
    musicWhy: shaped.musicWhy || music?.why || "",
    question: shaped.question,
    choices: shaped.choices,
    answer: shaped.answer,
    fen: shaped.fen,
    solution: shaped.solution,
    steps: shaped.steps,
    checklist: shaped.checklist,
    embed: shaped.uri ? `https://open.spotify.com/embed/${shaped.uri.replace("spotify:", "").replace(":", "/")}` : "",
  };
}

function quickFor(title, rx) {
  if (title === "Sponsorships") return "Write the first line of one sponsor email.";
  if (title === "Faith and gratitude") return "Write one line of gratitude.";
  if (title === "Hydration") return "Drink and log 8 oz.";
  if (title === "Sleep") return "Put the phone away.";
  if (rx.mode === "listen") return "Play the opening minute.";
  if (rx.widget === "sets") return "Complete one working set.";
  if (rx.widget === "score") return "Hit five scored reps.";
  if (rx.widget === "ounces") return "Drink and log 8 oz.";
  if (String(rx.what || "").startsWith("Meal prep")) return "Prep one meal container.";
  if (rx.widget === "breathe" || rx.widget === "breathe478" || rx.widget === "preshot") return "Take four paced breaths.";
  if (rx.widget === "checklist" || rx.widget === "grocery") return "Finish the first checklist item.";
  if (rx.widget === "gratitude") return "Write one line of gratitude.";
  if (rx.widget === "journal") return "Write one next action.";
  if (rx.widget === "reframe") return "Write one committed cue.";
  if (rx.widget === "scenario" || rx.widget === "quiz") return "Pick the safe answer.";
  return "Do the shortest version of today's assigned action.";
}

function listenItem(title, date) {
  const topic = LISTEN_TOPIC[title];
  const ids = LISTEN.byTopic?.[topic] || [];
  if (!ids.length) return null;
  const id = ids[dayIndex(date) % ids.length];
  return LISTEN.episodes[id] || null;
}

function quizFor(title, date) {
  const rules = /rule/i.test(title);
  const bank = TRIVIA.filter((row) => rules ? row.category === "Golf rules" : (row.topics || []).includes("strategy") || (row.topics || []).includes("golf"));
  return bank[dayIndex(date) % bank.length];
}

function applyActionMode(element, rx) {
  const title = element.title;
  if (LISTEN_TOPIC[title]) {
    const item = listenItem(title, rx.date);
    if (item) {
      return {
        ...rx,
        mode: "listen",
        kind: "music",
        widget: "listen",
        what: `Listen: ${item.title}`,
        how: `Play the episode in the post. Mark Done after you listen, or when the player has been running.`,
        why: `${title}: this episode is about the mental skill behind the next tournament round.`,
        title: item.title,
        artist: item.artist,
        show: item.show,
        duration: item.duration,
        uri: item.uri,
        artwork: item.artwork,
        musicWhy: `${title}: listen, then take the cue into today's session.`,
      };
    }
  }
  const inapp = INAPP[title];
  if (inapp === "gratitude") {
    return { ...rx, mode: "inapp", inapp, kind: "reflection", widget: "gratitude", what: "Write three things that support today's work", how: "Fill all three lines on this card. Saving them completes the action.", why: "Gratitude steadies attention before practice and keeps the LPGA goal tied to today's work." };
  }
  if (inapp === "journal") {
    return { ...rx, mode: "inapp", inapp, kind: "reflection", widget: "journal", what: `Journal: ${title} — one keep, one change, one next action`, how: "Write the three lines on this card.", why: `${title} improves when the lesson is captured the same day.` };
  }
  if (inapp === "reframe") {
    return { ...rx, mode: "inapp", inapp, kind: "reflection", widget: "reframe", what: "Rewrite one negative golf thought into a committed cue", how: "Type the negative thought, then the reframe you will use over the ball.", why: "Self-talk that names the next action holds up better than a vague positive line." };
  }
  if (inapp === "mindful") {
    const styles = [
      { widget: "breathe", what: "Box breathing: 4 rounds of 4-4-4-4", how: "Follow the pacer: in 4, hold 4, out 4, hold 4." },
      { widget: "breathe478", what: "4-7-8 breathing: 4 rounds", how: "Follow the pacer: in 4, hold 7, out 8." },
      { widget: "bodyscan", what: "Guided body scan, 8 steps", how: "Move attention from feet to jaw, one step at a time." },
      { widget: "reset", what: "One-minute present-moment reset", how: "Name 3 things you see, 2 you feel, and 1 next shot." },
    ];
    const style = styles[dayIndex(rx.date) % styles.length];
    return { ...rx, mode: "inapp", inapp: "mindful", kind: "challenge", widget: style.widget, what: style.what, how: style.how, why: "A short reset keeps attention on the next shot instead of the last miss.", seconds: 64, steps: ["Feet and legs", "Hips", "Belly", "Chest", "Shoulders", "Arms and hands", "Neck", "Jaw and face"] };
  }
  if (inapp === "scenario") {
    const scenarios = [
      { hole: "Par 4, water right, pin tucked right.", choices: ["Fat left-center of the green", "Go at the pin", "Driver at the water"], answer: "Fat left-center of the green", explain: "The fat side leaves the easiest next shot. The tucked pin and water make the aggressive line the costly miss." },
      { hole: "Par 3, 155 yards, wind into, bunker short.", choices: ["Take one more club and swing smooth", "Punch a hard 8-iron", "Aim at the flag over the bunker"], answer: "Take one more club and swing smooth", explain: "Into the wind, the miss is short. Extra club and a controlled swing holds the green." },
      { hole: "Par 5, layup leaves 90 yards, green slopes back to front.", choices: ["Lay up to a full wedge", "Go for the green from 230", "Chip from the fairway rough"], answer: "Lay up to a full wedge", explain: "A full wedge from a known yardage beats a forced long shot into a sloping green." },
    ];
    const scenario = scenarios[dayIndex(rx.date) % scenarios.length];
    return { ...rx, mode: "inapp", inapp: "scenario", kind: "scenario", widget: "scenario", what: `${title}: choose the shot`, how: scenario.hole, why: `${title}: pick the safe scoring decision, like taking the fat side of the green.`, hole: scenario.hole, choices: scenario.choices, answer: scenario.answer, explain: scenario.explain };
  }
  if (inapp === "breathe" || inapp === "preshot") {
    return { ...rx, mode: "inapp", inapp, kind: "challenge", widget: inapp, what: inapp === "breathe" ? "Box breathing: 4 rounds of 4-4-4-4" : "Pre-shot routine: 8 paced rehearsals", how: "Follow the pacer on this card until the timer ends.", why: "A repeatable downshift is what keeps the routine intact when the score is tight.", seconds: 64 };
  }
  if (inapp === "visualize") {
    return { ...rx, mode: "inapp", inapp, kind: "reflection", widget: "visualize", what: "Visualize the first tee shot in four steps", how: "Step through the script on this card. No audio.", why: "A clear first-tee picture makes the opening routine familiar before competition.", steps: ["See the target and the safe miss", "Feel the rehearsal swing", "Hear the start line you want", "Commit and watch the ball flight"] };
  }
  if (inapp === "quiz") {
    const quiz = quizFor(title, rx.date);
    return { ...rx, mode: "inapp", inapp, kind: "trivia", widget: "quiz", what: "Answer today's golf rules question", how: "Pick an answer on the card. The result is saved with Done.", why: "Rules knowledge prevents penalty strokes in LPGA competition.", question: quiz.question, choices: quiz.choices, answer: quiz.answer };
  }
  if (inapp === "checklist") {
    const checklist = title === "Sleep"
      ? ["Phone away", "Write tomorrow's first session", "Lights low", "5 minutes of breathing"]
      : title === "Financial stability and management"
        ? ["Review this week's spending", "Move one amount to the competition fund", "Write the next money decision"]
        : title === "Sponsorships"
          ? ["Update one line of the one-pager", "Name three fitting brands", "Note one relationship to nurture"]
          : ["Name today's non-negotiable", "Start the first block on time", "Check the plan before evening"];
    return { ...rx, mode: "inapp", inapp, kind: "challenge", widget: "checklist", what: `${title}: complete today's checklist`, how: "Check each item on this card.", why: `${title} becomes reliable when the steps are finished, not just planned.`, checklist };
  }
  if (inapp === "ounces") {
    return { ...rx, mode: "inapp", inapp, kind: "challenge", widget: "ounces" };
  }
  if (inapp === "meals" && !String(rx.what).startsWith("Meal prep")) {
    return { ...rx, mode: "inapp", inapp, kind: "challenge", widget: "meals", what: "Log today's meals against the fueling plan", how: "Mark breakfast, practice fuel, and dinner on this card.", why: "Logged meals make the fueling plan real around gym and practice." };
  }
  if (String(rx.what).startsWith("Meal prep")) {
    return { ...rx, mode: "offline", widget: "grocery", checklist: ["Chicken or salmon", "Rice and potatoes", "Oats and yogurt", "Fruit and vegetables", "Eggs", "Electrolyte packets"] };
  }
  if (/^Gym:/.test(rx.what)) {
    return { ...rx, mode: "offline", widget: "sets" };
  }
  return { ...rx, mode: "offline" };
}

function recentUris(db, date) {
  const rows = db.prepare("SELECT payload FROM feed_cards WHERE date < ? AND date >= date(?, '-3 day')").all(date, date);
  const used = new Set();
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload);
      if (payload.uri) used.add(payload.uri);
      if (payload.playlistUri) used.add(payload.playlistUri);
    } catch {
      // Ignore a damaged payload from an older feed.
    }
  }
  return used;
}

function pickTrack(bucket, used, date, salt) {
  const pool = (LISTEN.tracks || []).filter((row) => row.bucket === bucket);
  if (!pool.length) return null;
  for (let i = 0; i < pool.length; i += 1) {
    const item = pool[(dayIndex(date) + salt + i) % pool.length];
    if (!used.has(item.uri)) return item;
  }
  return pool[(dayIndex(date) + salt) % pool.length];
}

function attachSpotify(db, date, cards) {
  const used = recentUris(db, date);
  cards.forEach((card, index) => {
    const rx = card.prescription;
    let bucket = "";
    if (/^Gym:/.test(rx.what) || card.title === "Mobility and flexibility") bucket = "gym";
    else if (rx.domain === "practice") bucket = "practice";
    else if (rx.domain === "play" || /tournament/i.test(card.title)) bucket = "preround";
    else if (card.title === "Sleep" || card.title === "Recovery") bucket = "recovery";
    if (!bucket || rx.mode === "listen") return;
    const track = pickTrack(bucket === "practice" ? "practice" : bucket, used, date, index);
    const playlist = bucket === "gym" ? LISTEN.playlists?.gym : bucket === "practice" ? LISTEN.playlists?.focus : bucket === "recovery" ? LISTEN.playlists?.recovery : LISTEN.playlists?.confidence;
    if (!track && !playlist) return;
    if (track) used.add(track.uri);
    rx.pumpTitle = track?.title || "";
    rx.pumpArtist = track?.artist || "";
    rx.uri = track?.uri || playlist?.uri;
    rx.url = track?.url || playlist?.url;
    rx.artwork = track?.artwork || playlist?.artwork || "";
    rx.title = track?.title || playlist?.title;
    rx.artist = track?.artist || "Spotify";
    rx.playlistUri = playlist?.uri || "";
    rx.playlistTitle = playlist?.title || "";
    rx.playlistUrl = playlist?.url || "";
    rx.source = "Spotify";
    rx.musicWhy = bucket === "gym" ? "Pre-lift pump-up track before the first working set." : bucket === "practice" ? "Focus music for the practice block." : bucket === "preround" ? "Walk-up energy before the first tee." : "Calm music for recovery or wind-down.";
  });
}

export function buildDailyPlan(db, date) {
  return buildAssignedPlan(db, date);
}

const PLAN_VERSION = 13;

function cardPlanVersion(payload) {
  try { return JSON.parse(payload).planVersion; } catch { return 0; }
}

export function dayPlanIsCurrent(db, date) {
  const day = db.prepare("SELECT plan_version FROM feed_days WHERE date = ?").get(date);
  if (!day || Number(day.plan_version) !== PLAN_VERSION) return false;
  const active = db.prepare("SELECT payload FROM feed_cards WHERE date = ? AND status = 'active'").all(date);
  if (active.length > 9) return false;
  return active.every((row) => cardPlanVersion(row.payload) === PLAN_VERSION);
}

export function applyDailyPlan(db, date, { rebuild = false } = {}) {
  db.prepare("INSERT OR IGNORE INTO feed_days (date, created_at, refresh_count) VALUES (?, ?, 0)").run(date, new Date().toISOString());
  if (!rebuild && dayPlanIsCurrent(db, date)) {
    const saved = db.prepare("SELECT payload FROM daily_plans WHERE date = ?").get(date);
    if (saved) {
      try { return JSON.parse(saved.payload); } catch { /* rebuild below */ }
    }
  }
  const plan = buildDailyPlan(db, date);
  db.prepare(`
    INSERT INTO daily_plans (date, payload, created_at) VALUES (?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET payload = excluded.payload
  `).run(date, JSON.stringify(plan), new Date().toISOString());

  const existing = db.prepare("SELECT id, status, payload FROM feed_cards WHERE date = ?").all(date);
  const stale = rebuild || existing.some((row) => row.status === "active" && cardPlanVersion(row.payload) !== PLAN_VERSION)
    || existing.filter((row) => row.status === "active").length > 9;
  if (stale && existing.length) {
    db.prepare("DELETE FROM feed_cards WHERE date = ? AND status = 'active'").run(date);
    try { db.prepare("DELETE FROM feed_stream WHERE date = ?").run(date); } catch { /* stream table may not exist yet */ }
  }
  const current = db.prepare("SELECT id, element_id, status, payload FROM feed_cards WHERE date = ?").all(date);
  const doneKeys = new Set(current.filter((row) => row.status === "done").map((row) => {
    try { return JSON.parse(row.payload).planKey || ""; } catch { return ""; }
  }));
  const activeByKey = new Map();
  for (const row of current.filter((item) => item.status === "active")) {
    try { activeByKey.set(JSON.parse(row.payload).planKey, row); } catch { /* rebuild below */ }
  }
  const insert = db.prepare(`
    INSERT INTO feed_cards (date, element_id, position, kind, payload, status, planned_start, planned_end)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  const update = db.prepare(`
    UPDATE feed_cards SET element_id = ?, position = ?, kind = ?, payload = ?, planned_start = ?, planned_end = ?
    WHERE id = ? AND status = 'active'
  `);
  const keep = new Set();
  plan.cards.forEach((card, index) => {
    card.prescription.planKey = card.key;
    if (doneKeys.has(card.key)) return;
    const payload = JSON.stringify(card.prescription);
    const row = activeByKey.get(card.key);
    if (row) {
      update.run(card.elementId, index, card.prescription.kind, payload, card.prescription.when, card.when || card.prescription.when, row.id);
      keep.add(row.id);
    } else {
      insert.run(date, card.elementId, index, card.prescription.kind, payload, card.prescription.when, card.prescription.when);
    }
  });
  for (const row of current.filter((item) => item.status === "active")) {
    if (!keep.has(row.id) && activeByKey.size) {
      const still = [...activeByKey.values()].some((item) => item.id === row.id && keep.has(item.id));
      if (!still) db.prepare("DELETE FROM feed_cards WHERE id = ? AND status = 'active'").run(row.id);
    }
  }
  db.prepare("UPDATE feed_days SET plan_version = ? WHERE date = ?").run(PLAN_VERSION, date);
  return plan;
}

export function swapCard(db, cardId) {
  const card = db.prepare("SELECT * FROM feed_cards WHERE id = ?").get(cardId);
  if (!card) return null;
  const payload = JSON.parse(card.payload);
  if (!payload.alt) {
    payload.alt = { what: payload.quick || payload.what, how: payload.how, why: payload.why };
  }
  const next = {
    ...payload,
    what: payload.alt.what || payload.alt.name || payload.what,
    how: payload.alt.how || payload.how,
    why: payload.alt.why || payload.why,
    prompt: payload.alt.what || payload.what,
    headline: payload.alt.what || payload.headline || payload.what,
    swappedFrom: payload.what,
  };
  next.caption = next.why;
  db.prepare("UPDATE feed_cards SET payload = ?, swapped = 1 WHERE id = ?").run(JSON.stringify(next), cardId);
  db.prepare("INSERT INTO plan_swaps (card_id, date, from_what, to_what, swapped_at) VALUES (?, ?, ?, ?, ?)").run(
    cardId,
    card.date,
    payload.what,
    next.what,
    new Date().toISOString()
  );
  return next;
}

export { PILLARS };
