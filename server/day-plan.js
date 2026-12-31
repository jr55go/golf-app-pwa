import {
  GYM,
  IMAGES,
  LISTEN,
  NUTRITION,
  PRACTICE,
  RECOVERY,
  TRIVIA,
  weekSettings,
  buildSessions,
} from "./plan.js";
import { RULES_FACTS, formatsFor } from "./element-formats.js";
import { pickSpotifyItem, recentSpotifyUris, typeLabel } from "./spotify-select.js";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DUPLICATE_TITLES = new Set([
  "Accountability",
  "Consistency and humility",
  "Courage and acceptance",
  "Resilience",
  "Mental toughness",
]);

function weekdayKey(date) {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function addDays(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function dayIndex(date) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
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

function pick(list, date, salt = 0) {
  return list[(dayIndex(date) + salt) % list.length];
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

function listenItem(topic, date) {
  const ids = LISTEN.byTopic?.[topic] || [];
  if (!ids.length) return null;
  const id = ids[dayIndex(date) % ids.length];
  return LISTEN.episodes[id] || null;
}

function quiz(date) {
  const bank = TRIVIA.filter((row) => row.category === "Golf rules");
  return bank[dayIndex(date) % bank.length];
}

function drill(area, date, salt) {
  const list = PRACTICE[area] || PRACTICE.irons;
  return list[(dayIndex(date) + salt) % list.length];
}

function gymVariant(key, date) {
  const session = GYM.sessions[key] || GYM.sessions.recovery;
  return pick(session.variants, date, key.length);
}

function base(partial) {
  return {
    planVersion: 3,
    mode: "offline",
    kind: "challenge",
    widget: "habit",
    target: 1,
    targetOz: 0,
    timed: false,
    seconds: 0,
    checkin: partial.widget || "habit",
    source: "Keep",
    imageUrl: "",
    credit: "",
    license: "",
    url: "",
    title: "",
    artist: "",
    show: "",
    duration: "",
    uri: "",
    artwork: "",
    musicWhy: "",
    embed: "",
    ...partial,
  };
}

function withImage(rx, title) {
  const image = imageFor(title);
  if (!image) return rx;
  return {
    ...rx,
    imageUrl: image.imageUrl || "",
    credit: image.credit || "",
    license: image.license || "",
    url: rx.url || image.url || "",
  };
}

function listenCard(topic, title, date, why) {
  const item = listenItem(topic, date);
  if (!item) {
    return base({
      mode: "inapp",
      widget: "visualize",
      what: `Visualize the first tee shot, then write one ${title.toLowerCase()} cue`,
      how: "See the target, feel the rehearsal, hear the start line, then commit.",
      why,
      steps: ["See the target and the safe miss", "Feel the rehearsal swing", "Hear the start line you want", "Commit and watch the ball flight"],
    });
  }
  return base({
    mode: "listen",
    kind: "music",
    widget: "listen",
    what: `Listen: ${item.title}`,
    how: "Play the episode on this card. Mark Done after you listen.",
    why,
    title: item.title,
    artist: item.artist,
    show: item.show,
    duration: item.duration,
    uri: item.uri,
    artwork: item.artwork,
    url: item.url || "",
    source: "Spotify",
    musicWhy: why,
    embed: item.uri ? `https://open.spotify.com/embed/${item.uri.replace("spotify:", "").replace(":", "/")}` : "",
  });
}

const CATALOG = [
  {
    key: "hydrate",
    match: [{ title: "Hydration" }],
    session: "practice",
    place: "during",
    minutes: 0,
    anchor: true,
    build(ctx) {
      const oz = ctx.playDay ? NUTRITION.hydrationOz.long : NUTRITION.hydrationOz.medium;
      const target = Math.max(80, oz + 40);
      return base({
        mode: "inapp",
        widget: "ounces",
        checkin: "ounces",
        what: `Drink and log water during today's sessions. Start with 20 oz before the first block`,
        how: `Log ounces on this card. Target ${target} oz by dinner. If urine is dark, drink 12 oz and recheck in 30 minutes.`,
        why: "Hydration holds attention and tempo over a long practice or tournament day.",
        target,
        targetOz: target,
        quick: "Drink and log 8 oz.",
      });
    },
  },
  {
    key: "fuel",
    match: [{ title: "Nutrition" }],
    session: "fuel",
    place: "slot",
    minutes: 20,
    anchor: true,
    build(ctx) {
      if (ctx.day === ctx.week.mealPrepDay) {
        const recipe = pick(NUTRITION.recipes, ctx.date, 1);
        return base({
          mode: "offline",
          widget: "grocery",
          what: `Meal prep: cook ${recipe.name} for ${recipe.portions}`,
          how: `Shop the weekly list, cook once, and portion containers. Grocery: ${NUTRITION.grocery.slice(0, 8).join(", ")}.`,
          why: `${recipe.why} Fueled sessions are what make the week's practice repeatable.`,
          checklist: ["Chicken or salmon", "Rice and potatoes", "Oats and yogurt", "Fruit and vegetables", "Eggs", "Electrolyte packets"],
          quick: "Prep one meal container.",
        });
      }
      return base({
        mode: "inapp",
        widget: "meals",
        what: "Eat the practice-day plate: protein, carbohydrate, and produce",
        how: `${NUTRITION.fueling.practice} Mark breakfast on this card.`,
        why: "A fueled first session keeps strike quality from fading before lunch.",
        quick: "Eat the planned breakfast.",
      });
    },
  },
  {
    key: "gym",
    match: [{ title: "Habits and character" }, { title: "Driving accuracy and distance" }],
    session: "gym",
    place: "slot",
    minutes: 45,
    when: (ctx) => ctx.gymDay,
    build(ctx) {
      const key = ctx.day === "wed" ? "upper" : ctx.day === "fri" ? "power" : "lower";
      const variant = gymVariant(key, ctx.date);
      return base({
        widget: "sets",
        what: variant.what,
        how: `${GYM.warmup.steps.join("; ")}. ${variant.how}`,
        why: variant.why,
        target: 4,
        quick: "Complete one working set.",
        musicBucket: "gym",
      });
    },
  },
  {
    key: "mobility",
    match: [{ title: "Mobility and flexibility" }],
    session: "practice",
    place: "after",
    minutes: 18,
    anchor: true,
    build(ctx) {
      const variant = gymVariant("mobility", ctx.date);
      return base({
        widget: "timer",
        timed: true,
        seconds: 180,
        what: variant.what,
        how: variant.how,
        why: variant.why,
        quick: "Do one round of hip switches and T-spine openers.",
        musicBucket: "recovery",
      });
    },
  },
  {
    key: "recover",
    match: [{ title: "Recovery" }],
    session: "practice",
    place: "after",
    minutes: 12,
    anchor: true,
    build() {
      return base({
        widget: "timer",
        timed: true,
        seconds: 180,
        what: "Cool down: 8 min easy walk, hips and T-spine, 4 rounds of breathing in 4 and out 6",
        how: RECOVERY.afterHeavy,
        why: "Recovery is the downshift after training, not another hard effort.",
        quick: "Walk easy for 4 minutes.",
        musicBucket: "recovery",
      });
    },
  },
  {
    key: "sleep",
    match: [{ title: "Sleep" }],
    session: "wind",
    place: "slot",
    minutes: 20,
    anchor: true,
    build(ctx) {
      return base({
        mode: "inapp",
        kind: "reflection",
        widget: "checklist",
        what: "Lights out on schedule: phone away, write tomorrow's first session, 5 minutes of breathing",
        how: RECOVERY.windDown.join(". ") + ".",
        why: "Sleep is when speed and skill consolidate. A fixed lights-out protects tomorrow's first session.",
        checklist: ["Phone away", "Write tomorrow's first session", "Lights low", "5 minutes of breathing"],
        quick: "Put the phone away.",
        musicBucket: "recovery",
      });
    },
  },
  {
    key: "breathe",
    match: [{ title: "Focus and present moment awareness" }],
    session: "practice",
    place: "before",
    minutes: 8,
    build() {
      return base({
        mode: "inapp",
        widget: "breathe",
        what: "Box breathing: 4 rounds of 4-4-4-4 before the first practice ball",
        how: "Follow the pacer: in 4, hold 4, out 4, hold 4.",
        why: "A short downshift keeps the first practice block from starting rushed.",
        seconds: 64,
        quick: "Take four paced breaths.",
      });
    },
  },
  {
    key: "preshot",
    match: [{ title: "Tournament routines" }, { title: "Commitment and trust" }],
    session: "practice",
    place: "before",
    minutes: 8,
    build() {
      return base({
        mode: "inapp",
        widget: "preshot",
        what: "Pre-shot routine: 8 paced rehearsals before the scored block",
        how: "Follow the pacer on this card until the timer ends. Same routine on every later ball.",
        why: "The routine is what stays when the score gets tight.",
        seconds: 64,
        quick: "Rehearse the routine twice.",
      });
    },
  },
  {
    key: "visualize",
    match: [{ title: "Confidence" }, { title: "Self-belief", pillar: "Emotional regulation" }],
    session: "practice",
    place: "before",
    minutes: 6,
    build(ctx) {
      return listenCard("confidence", "Confidence", ctx.date, "Confidence: listen, then take one cue into the first practice ball.");
    },
  },
  {
    key: "gates",
    match: [
      { title: "Full swing and ball striking" },
      { title: "Target accuracy" },
      { title: "Practice quality" },
      { title: "Shot shaping" },
      { title: "Swing mechanics" },
    ],
    session: "practice",
    place: "slot",
    minutes: 18,
    build(ctx) {
      const item = drill("irons", ctx.date, 1);
      const name = item.name === "Start-line gates" ? item : PRACTICE.irons.find((row) => row.name === "Start-line gates") || item;
      return base({
        widget: "score",
        what: `${name.name}: ${name.setup}`,
        how: `${name.how} Time: ${name.minutes} min. Pass: ${name.pass}. Record makes and attempts.`,
        why: "One scored start-line block advances strike, target, and practice quality together.",
        target: name.reps || 10,
        quick: "Hit five scored reps.",
        musicBucket: "practice",
      });
    },
  },
  {
    key: "irons",
    match: [{ title: "Iron accuracy and distance" }, { title: "Dispersion awareness" }],
    session: "practice",
    place: "slot",
    minutes: 18,
    build(ctx) {
      const item = PRACTICE.irons.find((row) => row.name === "Yardage window") || drill("irons", ctx.date, 2);
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: `${item.how} Record carry and the miss side.`,
        why: "A yardage window shows both distance control and the miss pattern.",
        target: item.reps || 10,
        quick: "Hit five scored reps.",
      });
    },
  },
  {
    key: "driver",
    match: [{ title: "Driving accuracy and distance" }],
    session: "practice",
    place: "slot",
    minutes: 16,
    when: (ctx) => !ctx.gymDay || ctx.day !== "fri",
    build() {
      const item = PRACTICE.driver[0];
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: `${item.how} Record fairways, not longest drive.`,
        why: "Driving distance only scores when the ball is in a playable window.",
        target: item.reps,
        quick: "Hit five scored reps.",
      });
    },
  },
  {
    key: "woods",
    match: [{ title: "Fairway wood accuracy and distance" }],
    session: "practice2",
    place: "slot",
    minutes: 16,
    build() {
      const item = PRACTICE.woods[0];
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: item.how,
        why: "A landing box trains the fairway wood as a scoring club, not a hopeful swing.",
        target: item.reps,
        quick: "Hit five scored reps.",
      });
    },
  },
  {
    key: "wedges",
    match: [{ title: "Wedge distance control" }],
    session: "practice",
    place: "slot",
    minutes: 18,
    build(ctx) {
      const item = drill("wedges", ctx.date, 3);
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: `${item.how} Pass: ${item.pass}.`,
        why: "Wedge distance control is what turns a good drive into a birdie look.",
        target: item.reps,
        quick: "Hit five scored reps.",
      });
    },
  },
  {
    key: "lag",
    match: [{ title: "Putting speed control" }, { title: "Putting strategy and lie control" }],
    session: "practice2",
    place: "slot",
    minutes: 16,
    build() {
      const item = PRACTICE.putting.find((row) => row.name === "Lag ladder");
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: item.how,
        why: "Lag speed keeps three-putts off the card.",
        target: item.reps,
        quick: "Hit five scored reps.",
      });
    },
  },
  {
    key: "putt-gate",
    match: [{ title: "Short game and putting" }, { title: "Green reading" }],
    session: "practice2",
    place: "slot",
    minutes: 15,
    build() {
      const item = PRACTICE.putting.find((row) => row.name === "Gate drill");
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup} Read the break before each putt.`,
        how: item.how,
        why: "Start line and a committed read are the putting skills that hold on the course.",
        target: item.reps,
        quick: "Hit five scored reps.",
      });
    },
  },
  {
    key: "short",
    match: [{ title: "Short game" }, { title: "Scrambling" }, { title: "Miss management and recovery" }],
    session: "practice2",
    place: "slot",
    minutes: 18,
    build(ctx) {
      const item = drill("short", ctx.date, 4);
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: item.how,
        why: "Scrambling practice is how a missed green stays a one-shot mistake.",
        target: item.reps,
        quick: "Play three up-and-down balls.",
      });
    },
  },
  {
    key: "environment",
    match: [{ title: "Environmental assessment" }],
    session: "practice",
    place: "slot",
    minutes: 16,
    build() {
      const item = PRACTICE.environment[0];
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: item.how,
        why: "Wind, lie, and temperature change the club and the start line. The read has to happen before the swing.",
        target: 3,
        quick: "Read wind, lie, and temperature on one ball.",
      });
    },
  },
  {
    key: "scenario",
    match: [{ title: "Course management and golf IQ" }, { title: "Target selection" }, { title: "Club and shot selection" }],
    session: "practice",
    place: "slot",
    minutes: 8,
    build(ctx) {
      const scenarios = [
        { hole: "Par 4, water right, pin tucked right.", choices: ["Fat left-center of the green", "Go at the pin", "Driver at the water"], answer: "Fat left-center of the green", explain: "The fat side leaves the easiest next shot." },
        { hole: "Par 3, 155 yards, wind into, bunker short.", choices: ["Take one more club and swing smooth", "Punch a hard 8-iron", "Aim at the flag over the bunker"], answer: "Take one more club and swing smooth", explain: "Into the wind, extra club and a smooth swing hold the green." },
        { hole: "Par 5, layup leaves 90 yards, green slopes back to front.", choices: ["Lay up to a full wedge", "Go for the green from 230", "Chip from the fairway rough"], answer: "Lay up to a full wedge", explain: "A full wedge from a known yardage beats a forced long shot." },
      ];
      const scenario = scenarios[dayIndex(ctx.date) % scenarios.length];
      return base({
        mode: "inapp",
        kind: "scenario",
        widget: "scenario",
        what: "Choose the shot for today's course scenario",
        how: scenario.hole,
        why: "Course decisions transfer when the safe scoring shot is chosen before the swing.",
        hole: scenario.hole,
        choices: scenario.choices,
        answer: scenario.answer,
        explain: scenario.explain,
        quick: "Pick the safe answer.",
      });
    },
  },
  {
    key: "map",
    match: [{ title: "Course strategy mapping" }],
    session: "admin",
    place: "slot",
    minutes: 12,
    build() {
      return base({
        mode: "inapp",
        widget: "journal",
        what: "Map three holes: tee target, layup or go, and the miss you will accept",
        how: "Write the three hole plans on this card.",
        why: "A written plan keeps the first tee from becoming an improvisation.",
        quick: "Write one hole plan.",
      });
    },
  },
  {
    key: "rules",
    match: [{ title: "Golf rules and knowledge" }],
    session: "admin",
    place: "slot",
    minutes: 8,
    build(ctx) {
      const item = quiz(ctx.date);
      return base({
        mode: "inapp",
        kind: "trivia",
        widget: "quiz",
        what: "Answer today's golf rules question",
        how: "Pick an answer on the card.",
        why: "Rules knowledge prevents penalty strokes in LPGA competition.",
        question: item.question,
        choices: item.choices,
        answer: item.answer,
        quick: "Pick the safe answer.",
      });
    },
  },
  {
    key: "play",
    match: [
      { title: "Scoring ability" },
      { title: "Tournament experience" },
      { title: "Closing and winning" },
      { title: "Multi-round performance" },
      { title: "Competitive development" },
      { title: "Competitive progression" },
    ],
    session: "play",
    place: "slot",
    minutes: 12,
    build(ctx) {
      if (ctx.playDay) {
        return base({
          widget: "score",
          what: "Play 9 holes, own ball. Track GIR, up-and-downs, and three-putts",
          how: "Play one ball. Write the shot that cost or saved each side. No rep count.",
          why: "A scored nine is the practice that looks like tournament golf.",
          target: 9,
          quick: "Play the first three holes with a written target.",
          musicBucket: "preround",
        });
      }
      return base({
        mode: "inapp",
        widget: "journal",
        what: "Rehearse tomorrow's play focus: name the first-tee target, the safe miss, and the closing routine",
        how: "Write those three lines. Do not add a rep count to a rehearsal.",
        why: "A named play focus makes the next round a test, not a range session.",
        quick: "Write the first-tee target.",
      });
    },
  },
  {
    key: "journal",
    match: [{ title: "Self-reflection" }, { title: "Performance analysis" }],
    session: "practice",
    place: "after",
    minutes: 8,
    build() {
      return base({
        mode: "inapp",
        kind: "reflection",
        widget: "journal",
        what: "Journal after practice: one shot you owned, one miss pattern, one next action",
        how: "Write the three lines on this card.",
        why: "A short review turns today's work into tomorrow's plan.",
        quick: "Write one next action.",
      });
    },
  },
  {
    key: "gratitude",
    match: [{ title: "Faith and gratitude" }],
    session: "wake",
    place: "slot",
    minutes: 6,
    build() {
      return base({
        mode: "inapp",
        kind: "reflection",
        widget: "gratitude",
        what: "Write three things that support today's work",
        how: "Fill all three lines on this card.",
        why: "Gratitude steadies attention before practice and keeps the LPGA goal tied to today's work.",
        quick: "Write one line of gratitude.",
      });
    },
  },
  {
    key: "reframe",
    match: [{ title: "Self-validation" }],
    session: "wake",
    place: "slot",
    minutes: 6,
    build() {
      return base({
        mode: "inapp",
        kind: "reflection",
        widget: "reframe",
        what: "Rewrite one negative golf thought into a committed cue",
        how: "Type the negative thought, then the reframe you will use over the ball.",
        why: "Self-talk that names the next action holds up better than a vague positive line.",
        quick: "Write one committed cue.",
      });
    },
  },
  {
    key: "habits",
    match: [{ title: "Habits and character" }],
    session: "wake",
    place: "slot",
    minutes: 6,
    build() {
      return base({
        mode: "inapp",
        widget: "checklist",
        what: "Name today's non-negotiable and start the first block on time",
        how: "Check both items on this card.",
        why: "Character shows up as the habit you keep when the day gets crowded.",
        checklist: ["Name today's non-negotiable", "Start the first block on time"],
        quick: "Name today's non-negotiable.",
      });
    },
  },
  {
    key: "body-account",
    match: [{ title: "Accountability", pillar: "Body" }],
    session: "admin",
    place: "slot",
    minutes: 8,
    build() {
      return base({
        mode: "inapp",
        widget: "journal",
        what: "Training log: what you finished, what you skipped, and the first block tomorrow",
        how: "Write the three lines. This is the body accountability check, not a pep talk.",
        why: "A written log is how training load stays honest across the week.",
        quick: "Write what you finished today.",
      });
    },
  },
  {
    key: "emo-account",
    match: [{ title: "Accountability", pillar: "Emotional regulation" }],
    session: "admin",
    place: "slot",
    minutes: 8,
    build() {
      return base({
        mode: "inapp",
        widget: "journal",
        what: "Name the commitment you made today and whether you kept it",
        how: "Write the commitment, the result, and who you will tell if you missed it.",
        why: "Emotional accountability is owning the promise, not rewriting the story.",
        quick: "Write the commitment and the result.",
      });
    },
  },
  {
    key: "body-consist",
    match: [{ title: "Consistency and humility", pillar: "Body" }],
    session: "practice",
    place: "slot",
    minutes: 10,
    build() {
      return base({
        widget: "score",
        what: "Repeat the same stock shot 8 times with the same routine and the same target",
        how: "No swing change mid-set. Record makes and the miss you accept.",
        why: "Consistency is repeating the stock shot, not chasing a new feel.",
        target: 8,
        quick: "Hit three stock shots with the same routine.",
      });
    },
  },
  {
    key: "emo-consist",
    match: [{ title: "Consistency and humility", pillar: "Emotional regulation" }],
    session: "practice",
    place: "after",
    minutes: 6,
    build() {
      return base({
        mode: "inapp",
        widget: "reframe",
        what: "After a good shot and a miss, write the same next-shot cue",
        how: "Type the cue once. Use it on the next ball whether the last one was good or poor.",
        why: "Humility is keeping the same process after both outcomes.",
        quick: "Write one committed cue.",
      });
    },
  },
  {
    key: "belief-courage",
    match: [{ title: "Courage and acceptance", pillar: "Self-belief" }],
    session: "practice",
    place: "before",
    minutes: 6,
    build(ctx) {
      return listenCard("courage", "Courage and acceptance", ctx.date, "Courage: commit to the shot you chose, then accept the result.");
    },
  },
  {
    key: "emo-courage",
    match: [{ title: "Courage and acceptance", pillar: "Emotional regulation" }],
    session: "practice2",
    place: "before",
    minutes: 6,
    build() {
      return base({
        mode: "inapp",
        widget: "reframe",
        what: "Pick the shot, say the target out loud, and do not re-grip after the rehearsal",
        how: "Write the target and the miss you will accept. Then hit the ball.",
        why: "Acceptance starts before the swing, when the decision is already made.",
        quick: "Write the target and the accepted miss.",
      });
    },
  },
  {
    key: "belief-resilience",
    match: [{ title: "Resilience", pillar: "Self-belief" }],
    session: "practice",
    place: "before",
    minutes: 10,
    build(ctx) {
      return listenCard("resilience", "Resilience", ctx.date, "Resilience: after a miss, the next ball gets the full routine.");
    },
  },
  {
    key: "emo-resilience",
    match: [{ title: "Resilience", pillar: "Emotional regulation" }],
    session: "practice2",
    place: "slot",
    minutes: 10,
    build() {
      return base({
        widget: "score",
        what: "Bounce-back set: after any miss, the next ball must finish inside the target",
        how: "Hit 8 balls. A miss means the next ball is the bounce-back. Record bounce-back makes.",
        why: "Resilience on the course is the shot after the mistake.",
        target: 8,
        quick: "Hit one bounce-back ball.",
      });
    },
  },
  {
    key: "emo-tough",
    match: [{ title: "Mental toughness", pillar: "Emotional regulation" }],
    session: "practice2",
    place: "slot",
    minutes: 10,
    build() {
      return base({
        widget: "score",
        what: "Finish set: 6 balls, and a miss does not change the routine or the target",
        how: "Full routine every ball. Record makes. Do not restart the set in your head.",
        why: "Mental toughness is staying with the routine after the score wobbles.",
        target: 6,
        quick: "Hit three balls with the same routine.",
      });
    },
  },
  {
    key: "belief-tough",
    match: [{ title: "Mental toughness", pillar: "Self-belief" }],
    session: "practice2",
    place: "slot",
    minutes: 12,
    build() {
      const item = PRACTICE.putting.find((row) => row.name === "Pressure 6-footer");
      return base({
        widget: "score",
        what: `${item.name}: ${item.setup}`,
        how: item.how,
        why: "Mental toughness is finishing the set after a miss, not starting over in your head.",
        target: item.reps,
        quick: "Hole three pressure putts.",
      });
    },
  },
  {
    key: "adapt",
    match: [{ title: "Adaptability" }],
    session: "practice",
    place: "slot",
    minutes: 12,
    build() {
      return base({
        widget: "score",
        what: "Change drill: 6 balls, and the lie or the wind call changes every two balls",
        how: "Before each pair, name the new lie or wind. Change the club or the start line. Record whether the adjustment matched the flight.",
        why: "Adaptability is changing the plan when the conditions change.",
        target: 6,
        quick: "Hit two balls after naming a new lie.",
      });
    },
  },
  {
    key: "time",
    match: [{ title: "Time management" }, { title: "Tournament preparation" }],
    session: "wake",
    place: "slot",
    minutes: 5,
    build() {
      return base({
        mode: "inapp",
        widget: "checklist",
        what: "Start the first training block on time and write tomorrow's first session",
        how: "Check both items before the first ball.",
        why: "A written start time is what makes the week plan real.",
        checklist: ["First block started on time", "Tomorrow's first session written"],
        quick: "Write tomorrow's first session.",
      });
    },
  },
  {
    key: "pro-dev",
    match: [{ title: "Professional development" }, { title: "Career planning" }],
    session: "admin",
    place: "slot",
    minutes: 12,
    build() {
      return base({
        mode: "inapp",
        widget: "checklist",
        what: "Confirm next week's practice, gym, and play blocks on the calendar",
        how: "Check each block on this card.",
        why: "A written week is what makes the training plan actually happen.",
        checklist: ["Practice blocks confirmed", "Gym blocks confirmed", "Play or rest day confirmed"],
        quick: "Confirm tomorrow's first block.",
      });
    },
  },
  {
    key: "coach",
    match: [{ title: "Coaching and support team" }],
    session: "admin",
    place: "slot",
    minutes: 10,
    build() {
      return base({
        mode: "inapp",
        widget: "journal",
        what: "Send the coach one practice note and one question",
        how: "Write the note and the question on this card, then send them.",
        why: "A specific note gets a specific correction before the next scored session.",
        quick: "Write one question for the coach.",
      });
    },
  },
  {
    key: "network",
    match: [{ title: "Networking" }],
    session: "admin",
    place: "slot",
    minutes: 8,
    build() {
      return base({
        mode: "inapp",
        widget: "journal",
        what: "Send one useful note to a player, coach, or event contact",
        how: "Write the note on this card, then send it.",
        why: "A golf career is built on specific relationships, not a vague network.",
        quick: "Write the first line of the note.",
      });
    },
  },
  {
    key: "money",
    match: [{ title: "Financial stability and management" }, { title: "Business management" }],
    session: "admin",
    place: "slot",
    minutes: 10,
    build() {
      return base({
        mode: "inapp",
        widget: "checklist",
        what: "Review this week's spending against the competition budget",
        how: "Check each item on this card.",
        why: "A weekly money check keeps tournament costs from surprising the season plan.",
        checklist: ["Review this week's spending", "Move one amount to the competition fund", "Write the next money decision"],
        quick: "Write the next money decision.",
      });
    },
  },
  {
    key: "sponsor",
    match: [{ title: "Sponsorships" }, { title: "Personal brand and marketing" }],
    session: "admin",
    place: "slot",
    minutes: 12,
    build() {
      return base({
        mode: "inapp",
        widget: "checklist",
        what: "Update the sponsor one-pager: one result, one upcoming event, one ask",
        how: "Check each line on this card.",
        why: "Sponsors fund tournament travel; a current one-pager makes the ask concrete.",
        checklist: ["One result", "One upcoming event", "One ask"],
        quick: "Write the first line of one sponsor email.",
      });
    },
  },
  {
    key: "equipment",
    match: [{ title: "Equipment and training resources" }],
    session: "practice",
    place: "before",
    minutes: 6,
    build() {
      return base({
        mode: "inapp",
        widget: "checklist",
        what: "Check grips, ball count, and today's yardage card before practice",
        how: "Check each item. Replace a slick grip before the scored block.",
        why: "Equipment that is ready keeps practice from becoming troubleshooting.",
        checklist: ["Grips checked", "Balls counted", "Yardage card ready"],
        quick: "Check the grips.",
      });
    },
  },
];

function matches(action, element) {
  return action.match.some((rule) => rule.title === element.title && (!rule.pillar || rule.pillar === element.pillar));
}

function recentCoverage(db, date) {
  const start = addDays(date, -6);
  const covered = new Map();
  const rows = db.prepare("SELECT date, element_id, payload FROM feed_cards WHERE date >= ? AND date < ?").all(start, date);
  for (const row of rows) {
    const ids = [row.element_id];
    try {
      const payload = JSON.parse(row.payload);
      for (const item of payload.elements || []) ids.push(item.id);
    } catch {
      // Ignore a damaged payload.
    }
    for (const id of ids) covered.set(id, row.date);
  }
  const done = db.prepare("SELECT element_id, MAX(date) AS date FROM goal_completions WHERE date >= ? AND date < ? GROUP BY element_id").all(start, date);
  for (const row of done) covered.set(row.element_id, row.date);
  return covered;
}

function skipScore(db, elementId) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(s.skips), 0) AS n
    FROM card_skips s JOIN feed_cards c ON c.id = s.card_id
    WHERE c.element_id = ?
  `).get(elementId);
  return row?.n || 0;
}

function completionCount(db, elementId) {
  return db.prepare("SELECT COUNT(*) AS n FROM goal_completions WHERE element_id = ?").get(elementId).n;
}

function resolveSession(sessions, id) {
  if (sessions.some((row) => row.id === id)) return id;
  if (id === "practice2" && sessions.some((row) => row.id === "practice")) return "practice";
  if ((id === "practice" || id === "practice2") && sessions.some((row) => row.id === "play")) return "play";
  if (id === "gym" && sessions.some((row) => row.id === "recover")) return "recover";
  if (id === "play" && sessions.some((row) => row.id === "practice")) return "practice";
  return sessions[0]?.id || "wake";
}

function sessionOf(sessions, id) {
  const resolved = resolveSession(sessions, id);
  return sessions.find((row) => row.id === resolved) || sessions[0];
}

function placeCards(cards, sessions) {
  const order = ["wake", "fuel", "gym", "practice", "play", "meal", "practice2", "prep", "admin", "recover", "dinner", "wind"];
  const sessionRank = (id) => {
    const index = order.indexOf(id);
    return index < 0 ? 9 : index;
  };
  const durationOf = (card, session) => {
    if (card.key === "play" && card.session === "play") return Math.min(session.duration, 150);
    if (card.key === "play") return 10;
    return Math.max(card.minutes || 5, 5);
  };
  const groups = new Map();
  for (const card of cards) {
    if (!groups.has(card.session)) groups.set(card.session, []);
    groups.get(card.session).push(card);
  }
  const sessionIds = [...groups.keys()].sort((a, b) => sessionRank(a) - sessionRank(b));
  let cursor = sessions[0]?.start || 6 * 60 + 30;
  const placed = [];
  for (const sessionId of sessionIds) {
    const session = sessionOf(sessions, sessionId);
    const group = groups.get(sessionId);
    const before = group.filter((card) => card.place === "before");
    const slots = group.filter((card) => card.place === "slot" || !card.place);
    const afterRank = (card) => card.key === "journal" ? 0 : card.key === "emo-consist" ? 1 : card.key === "mobility" ? 2 : card.key === "recover" ? 3 : 4;
    const after = group.filter((card) => card.place === "after").sort((a, b) => afterRank(a) - afterRank(b));
    const during = group.filter((card) => card.place === "during");
    if (cursor < session.start) cursor = session.start;
    let start = cursor;
    for (const card of [...before, ...slots, ...after]) {
      const duration = durationOf(card, session);
      placed.push({
        ...card,
        startMin: start,
        durationMin: duration,
        when: windowLabel(start, duration),
        sessionLabel: session.label,
      });
      start += duration;
    }
    const windowStart = placed.find((card) => card.session === sessionId && card.place !== "before" && card.place !== "during")?.startMin ?? start;
    cursor = start;
    for (const card of during) {
      placed.push({
        ...card,
        startMin: windowStart,
        durationMin: Math.max(5, start - windowStart),
        when: `During ${windowLabel(windowStart, Math.max(5, start - windowStart))}`,
        sessionLabel: session.label,
      });
    }
  }
  placed.sort((a, b) => a.startMin - b.startMin || Number(a.place === "during") - Number(b.place === "during") || a.key.localeCompare(b.key));
  return placed;
}

function clearSpotify(card) {
  const rx = card.prescription;
  rx.pumpTitle = "";
  rx.pumpArtist = "";
  rx.uri = "";
  rx.url = card.prescription.imageUrl ? rx.url : "";
  rx.artwork = "";
  rx.playlistUri = "";
  rx.playlistTitle = "";
  rx.spotifyType = "";
  rx.listenWhy = "";
}

function applyListenItem(card, item) {
  const rx = card.prescription;
  rx.mode = "listen";
  rx.kind = "music";
  rx.widget = "listen";
  rx.formatId = "listen";
  rx.title = item.title;
  rx.artist = item.creator;
  rx.show = item.creator;
  rx.uri = item.uri;
  rx.url = item.url;
  rx.artwork = item.artwork || "";
  rx.duration = item.duration || "";
  rx.durationSeconds = item.durationSeconds || 0;
  rx.spotifyType = item.type;
  rx.listenWhy = item.why;
  rx.source = "Spotify";
  rx.headline = item.title;
  rx.what = item.title;
  rx.how = `${typeLabel(item.type)}${item.duration ? ` · ${item.duration}` : ""}. ${item.why}`;
  rx.caption = item.why;
}

function spotifySlots(cards, gymDay) {
  const target = Math.max(1, Math.round(cards.length * 0.15));
  const chosen = [];
  const usedElements = new Set();
  const gymIndex = gymDay ? cards.findIndex((card) => card.key === "gym") : -1;
  if (gymIndex >= 0) {
    chosen.push(gymIndex);
    usedElements.add(cards[gymIndex].elements[0].title);
  }
  const eligible = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card, index }) => {
      const title = card.elements[0].title;
      if (index === gymIndex) return false;
      return Boolean(LISTEN.elements?.[title]);
    });
  for (const { card, index } of eligible) {
    if (chosen.length >= target) break;
    const title = card.elements[0].title;
    if (usedElements.has(title)) continue;
    if (chosen.some((picked) => Math.abs(picked - index) === 1)) continue;
    chosen.push(index);
    usedElements.add(title);
  }
  return new Set(chosen);
}

function attachMusic(cards, date, db) {
  const used = recentSpotifyUris(db, date);
  const gymDay = cards.some((card) => card.key === "gym");
  const slots = spotifySlots(cards, gymDay);
  cards.forEach((card, index) => {
    clearSpotify(card);
    if (!slots.has(index)) {
      if (card.prescription.widget === "listen" || card.prescription.mode === "listen") {
        const formats = formatsFor(card.elements[0].title).filter((item) => item.widget !== "listen");
        if (formats[0]) {
          card.prescription.widget = formats[0].widget;
          card.prescription.mode = formats[0].mode;
          card.prescription.kind = formats[0].kind;
          card.prescription.how = formats[0].how || card.prescription.how;
          if (formats[0].headline) card.prescription.headline = formats[0].headline;
        }
      }
      return;
    }
    if (card.key === "gym") {
      const item = pickSpotifyItem("gym", { action: card.prescription.what, moment: "gym", used, salt: index });
      if (!item) return;
      used.add(item.uri);
      card.prescription.pumpTitle = item.title;
      card.prescription.pumpArtist = item.creator;
      card.prescription.uri = item.uri;
      card.prescription.url = item.url;
      card.prescription.artwork = item.artwork || "";
      card.prescription.spotifyType = item.type;
      card.prescription.listenWhy = item.why;
      card.prescription.duration = item.duration || "";
      card.prescription.source = "Spotify";
      return;
    }
    const title = card.elements[0].title;
    const element = LISTEN.elements?.[title] ? title : title;
    const item = pickSpotifyItem(element, { action: card.prescription.what, moment: card.session, used, salt: index });
    if (!item) return;
    used.add(item.uri);
    applyListenItem(card, item);
  });
}

export function buildAssignedPlan(db, date) {
  const week = weekSettings(db);
  const day = weekdayKey(date);
  const taper = false;
  const sessions = buildSessions(date, week, taper);
  const gymDay = Boolean(week.gymDays?.includes(day));
  const playDay = Boolean(week.playDays?.includes(day));
  const ctx = { date, week, day, gymDay, playDay };
  const elements = db.prepare(`
    SELECT e.id, e.title, p.name AS pillar
    FROM elements e JOIN pillars p ON p.id = e.pillar_id
    WHERE e.developed = 0
    ORDER BY p.sort_order, e.sort_order
  `).all();
  const covered = recentCoverage(db, date);
  const scored = elements.map((element) => {
    const last = covered.get(element.id);
    const gap = last ? Math.max(1, (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 86400000) : 8;
    const score = (last ? 0 : 1000) + gap * 20 + skipScore(db, element.id) * 30 + Math.max(0, 12 - completionCount(db, element.id));
    return { ...element, score, uncovered: !last };
  });

  const claimed = new Set();
  const usedTitles = new Set();
  const chosen = [];

  const eligible = (action) => {
    if (action.when && !action.when(ctx)) return [];
    if (action.session === "gym" && !sessions.some((row) => row.id === "gym")) return [];
    return scored.filter((element) => {
      if (claimed.has(element.id) || !matches(action, element)) return false;
      if (DUPLICATE_TITLES.has(element.title) && usedTitles.has(element.title)) return false;
      return true;
    });
  };

  const take = (action) => {
    const open = eligible(action);
    if (!open.length) return false;
    let session = action.key === "play" && !playDay ? "admin" : resolveSession(sessions, action.session);
    if ((action.key === "recover" || action.key === "mobility") && gymDay) session = "gym";
    if ((action.key === "recover" || action.key === "mobility") && playDay) session = "play";
    const resolved = { ...action, session };
    if (action.key === "hydrate") resolved.session = resolveSession(sessions, playDay ? "play" : gymDay ? "gym" : "practice");
    for (const element of open) {
      claimed.add(element.id);
      if (DUPLICATE_TITLES.has(element.title)) usedTitles.add(element.title);
    }
    const rankedOpen = [...open].sort((a, b) => b.score - a.score || a.id - b.id);
    const prescription = withImage(resolved.build(ctx), rankedOpen[0].title);
    prescription.elements = rankedOpen.map((element) => ({ id: element.id, title: element.title, pillar: element.pillar }));
    prescription.quick = prescription.quick || "Do the shortest version of today's assigned action.";
    prescription.alt = { what: prescription.quick, how: "This is the shortest version that still advances the goal.", why: prescription.why };
    chosen.push({
      key: resolved.key,
      session: resolved.session,
      place: resolved.place,
      minutes: resolved.minutes,
      elementId: rankedOpen[0].id,
      title: rankedOpen[0].title,
      pillar: rankedOpen[0].pillar,
      elements: prescription.elements,
      prescription,
      score: Math.max(...open.map((element) => element.score)),
    });
    return true;
  };

  for (const action of CATALOG) {
    if (action.anchor) take(action);
  }
  if (gymDay) take(CATALOG.find((row) => row.key === "gym"));
  if (playDay) take(CATALOG.find((row) => row.key === "play"));
  const practiceCore = playDay
    ? ["breathe", "preshot"]
    : ["breathe", "gates", "wedges", "lag", "journal"];
  for (const key of practiceCore) take(CATALOG.find((row) => row.key === key));
  if (!playDay) take(CATALOG.find((row) => row.key === "environment"));

  const ranked = [...CATALOG].sort((a, b) => {
    const scoreOf = (action) => Math.max(0, ...eligible(action).map((element) => element.score));
    return scoreOf(b) - scoreOf(a);
  });
  for (const action of ranked) {
    if (chosen.length >= 20) break;
    if (chosen.some((card) => card.key === action.key)) continue;
    if (playDay && ["gates", "irons", "woods", "wedges", "driver", "lag", "putt-gate", "short", "adapt", "body-consist"].includes(action.key)) continue;
    const open = eligible(action);
    if (!open.length) continue;
    const must = open.some((element) => element.uncovered);
    if (chosen.length >= 16 && !must) continue;
    take(action);
  }

  // Fill to at least 15 when elements remain.
  for (const action of ranked) {
    if (chosen.length >= 15) break;
    if (chosen.some((card) => card.key === action.key)) continue;
    take(action);
  }

  // Any element still uncovered in the rolling window gets a dedicated card if room remains.
  const force = (element) => {
    if (claimed.has(element.id)) return;
    if (DUPLICATE_TITLES.has(element.title) && usedTitles.has(element.title)) return;
    const action = CATALOG.find((row) => matches(row, element) && !chosen.some((card) => card.key === row.key) && eligible(row).some((item) => item.id === element.id));
    if (!action) return;
    if (chosen.length >= 22) {
      const drop = [...chosen].reverse().find((card) => !CATALOG.find((row) => row.key === card.key)?.anchor && card.key !== "gym" && card.key !== "play" && card.key !== "gates");
      if (!drop) return;
      chosen.splice(chosen.indexOf(drop), 1);
      for (const item of drop.elements) {
        claimed.delete(item.id);
        if (DUPLICATE_TITLES.has(item.title)) usedTitles.delete(item.title);
      }
    }
    take(action);
  };
  for (const element of scored.filter((row) => row.uncovered && !claimed.has(row.id))) force(element);

  const placed = placeCards(chosen, sessions);
  for (const card of placed) {
    card.prescription.when = card.when;
    card.prescription.startMin = card.startMin;
    card.prescription.durationMin = card.durationMin;
    card.prescription.planVersion = 8;
    applyElementFormat(card, date);
    card.prescription.label = String(card.elements[0].title || "").toUpperCase();
    card.prescription.pillar = card.elements[0].pillar;
    if (!card.prescription.headline) card.prescription.headline = headlineFor(card);
    card.prescription.caption = card.prescription.why;
    card.prescription.prompt = card.prescription.headline;
    card.prescription.domain = card.session;
    card.prescription.during = card.place === "during";
  }
  attachMusic(placed, date, db);
  return { date, taper, sessions, cards: placed, week, assigned: placed.length };
}

function applyElementFormat(card, date) {
  const preferred = {
    gym: "Driving accuracy and distance",
    fuel: "Nutrition",
    hydrate: "Hydration",
    mobility: "Mobility and flexibility",
    recover: "Recovery",
    sleep: "Sleep",
    rules: "Golf rules and knowledge",
    wedges: "Wedge distance control",
    sponsor: "Sponsorships",
    visualize: "Confidence",
    gratitude: "Faith and gratitude",
    scenario: "Course management and golf IQ",
  };
  const want = preferred[card.key];
  if (want) {
    const index = card.elements.findIndex((element) => element.title === want);
    if (index > 0) {
      const [primary] = card.elements.splice(index, 1);
      card.elements.unshift(primary);
      card.elementId = primary.id;
      card.title = primary.title;
      card.pillar = primary.pillar;
    }
  }
  const primary = card.elements[0];
  const formats = formatsFor(primary.title);
  if (!formats.length) return;
  let format = formats[(Math.floor(dayIndex(date) / 2) + primary.title.length) % formats.length];
  if (card.key === "gym" && formats.some((item) => item.widget === "sets")) {
    format = formats.find((item) => item.widget === "sets");
  }
  if (card.key === "fuel" && card.prescription.what?.startsWith("Meal prep")) {
    format = formats.find((item) => item.widget === "recipe") || format;
  }
  const rx = card.prescription;
  rx.formatId = format.id;
  rx.widget = format.widget;
  rx.mode = format.mode;
  rx.kind = format.kind;
  rx.how = format.how || rx.how;
  if (format.why) rx.why = format.why;
  if (format.headline) rx.headline = format.headline;
  if (format.checklist) rx.checklist = format.checklist;
  if (format.steps) rx.steps = format.steps;
  if (format.seconds) rx.seconds = format.seconds;
  if (format.target) rx.target = format.target;
  if (format.imageUrl) {
    rx.imageUrl = format.imageUrl;
    rx.credit = format.credit || "";
    rx.license = "";
  }
  if (format.keepDrill && rx.what) rx.headline = headlineFor(card);
  if (format.widget === "fact") {
    const fact = RULES_FACTS[dayIndex(date) % RULES_FACTS.length];
    rx.fact = fact.fact;
    rx.explain = fact.explain;
    rx.headline = "Did you know?";
    rx.what = fact.fact;
  }
  if (format.widget === "quiz") {
    const item = quiz(date);
    rx.question = item.question;
    rx.choices = item.choices;
    rx.answer = item.answer;
    rx.headline = "Quick rules quiz";
    rx.what = quiz.question;
  }
  if (format.widget === "scenario") {
    if (!rx.choices) {
      rx.hole = "Par 4, water right, pin tucked right.";
      rx.choices = ["Fat left-center of the green", "Go at the pin", "Driver at the water"];
      rx.answer = "Fat left-center of the green";
    }
    if (!rx.explain) {
      const explains = {
        "Fat left-center of the green": "The fat side leaves the easiest next shot.",
        "Take one more club and swing smooth": "Into the wind, extra club and a smooth swing hold the green.",
        "Lay up to a full wedge": "A full wedge from a known yardage beats a forced long shot.",
      };
      rx.explain = explains[rx.answer] || "The safe miss is the scoring miss.";
    }
  }
  if (format.widget === "plate") {
    rx.plate = ["Protein", "Carbohydrate", "Produce", "Fat"];
    rx.what = "Build the practice-day plate";
  }
  if (format.widget !== "listen") {
    rx.what = rx.headline || rx.what;
  }
  rx.checkin = rx.widget;
}

function applyListenFormat(card, date) {
  const rx = card.prescription;
  const formats = formatsFor(card.elements[0].title);
  const format = formats.find((item) => item.id === rx.formatId) || formats.find((item) => item.widget === "listen");
  if (!format) return;
  if (format.topic === "song") {
    const pool = (LISTEN.tracks || []).filter((row) => row.bucket === "preround" || row.bucket === "practice");
    const track = pool[dayIndex(date) % Math.max(pool.length, 1)];
    if (!track) return;
    rx.mode = "listen";
    rx.kind = "music";
    rx.widget = "listen";
    rx.title = track.title;
    rx.artist = track.artist;
    rx.show = "";
    rx.uri = track.uri;
    rx.url = track.url;
    rx.artwork = track.artwork;
    rx.source = "Spotify";
    rx.headline = track.title;
    rx.what = track.title;
    return;
  }
  const topic = format.topic || "confidence";
  const item = listenItem(topic, date);
  if (!item) return;
  rx.mode = "listen";
  rx.kind = "music";
  rx.widget = "listen";
  rx.title = item.title;
  rx.artist = item.artist;
  rx.show = item.show;
  rx.uri = item.uri;
  rx.url = item.url || "";
  rx.artwork = item.artwork;
  rx.source = "Spotify";
  rx.headline = "Today's episode";
  rx.what = item.title;
}

function labelFor(card) {
  if (card.prescription.mode === "listen") return "LISTEN";
  const labels = {
    gym: "WORKOUT",
    mobility: "WORKOUT",
    fuel: "FUEL",
    hydrate: "HYDRATE",
    recover: "RECOVER",
    sleep: "RECOVER",
    play: "PLAY",
    journal: "JOURNAL",
    gratitude: "JOURNAL",
    reframe: "MINDSET",
    breathe: "MINDSET",
    preshot: "MINDSET",
    visualize: "MINDSET",
    "belief-courage": "MINDSET",
    "belief-resilience": "MINDSET",
    "emo-courage": "MINDSET",
    "emo-consist": "MINDSET",
    coach: "CAREER",
    network: "CAREER",
    money: "CAREER",
    sponsor: "CAREER",
    "pro-dev": "CAREER",
    equipment: "CAREER",
    map: "CAREER",
    rules: "PRACTICE",
  };
  if (labels[card.key]) return labels[card.key];
  if (card.prescription.widget === "journal" || card.prescription.widget === "gratitude") return "JOURNAL";
  if (card.session === "admin") return "CAREER";
  if (card.session === "play") return "PLAY";
  return "PRACTICE";
}

function headlineFor(card) {
  const headlines = {
    gym: card.prescription.what?.startsWith("Gym: countermovement")
      ? "Speed day: jumps 4x3, rotational throws, lateral bounds"
      : card.prescription.what?.startsWith("Gym: single-arm") || card.prescription.what?.startsWith("Gym: chest-supported")
        ? "Upper strength: rows, push-ups, and carries"
        : "Lower strength: deadlift and split squat",
    mobility: "Mobility: hips, T-spine, ankles, shoulders",
    fuel: card.prescription.what?.startsWith("Meal prep") ? "Meal prep for the week" : "Practice-day plate",
    hydrate: "Log your water",
    recover: "Cool down: walk, hips, and easy breathing",
    sleep: "Lights out on schedule",
    breathe: "Box breathing, 4 rounds",
    preshot: "Pre-shot routine, 8 rehearsals",
    gates: "Start-line gates",
    wedges: "Wedge ladder, 10-yard window",
    environment: "Wind, lie, and temperature read",
    journal: "Journal the practice: keep, miss, next",
    lag: "Lag ladder: 20, 30, and 40 feet",
    play: card.session === "play" ? "Play 9 holes, own ball" : "Rehearse the play focus",
    visualize: "Listen, then take one cue to the first ball",
    "belief-courage": "Listen, then commit to the shot",
    "belief-resilience": "Listen, then reset after a miss",
  };
  if (card.prescription.mode === "listen") {
    const title = String(card.prescription.title || card.prescription.what || "Today's episode").replace(/^Listen:\s*/, "");
    return title.length > 42 ? "Today's episode" : title;
  }
  if (headlines[card.key]) return headlines[card.key];
  const extras = {
    irons: "Yardage window, stock iron",
    woods: "Fairway wood landing box",
    "putt-gate": "Putting gate, read the break",
    short: "Up-and-down circuit",
    scenario: "Choose the shot",
    map: "Map three holes",
    rules: "Today's rules question",
    gratitude: "Write three gratitudes",
    reframe: "Rewrite one golf thought",
    habits: "Name today's non-negotiable",
    "body-account": "Write the training log",
    "emo-account": "Name the commitment and the result",
    "body-consist": "Same stock shot, 8 times",
    "emo-tough": "Finish the set, same routine",
    "belief-tough": "Pressure putts, full routine",
    "emo-resilience": "Bounce-back set",
    adapt: "Change the lie or the wind",
    time: "Start on time, write tomorrow",
    "pro-dev": "Confirm next week's blocks",
    driver: "Fairway window",
  };
  if (extras[card.key]) return extras[card.key];
  const text = String(card.prescription.what || "");
  return text.length > 64 ? `${text.slice(0, 61).trim()}…` : text;
}

export function coverageForDates(plans) {
  const byElement = new Map();
  for (const plan of plans) {
    for (const card of plan.cards) {
      for (const element of card.elements || card.prescription.elements || []) {
        if (!byElement.has(element.id)) byElement.set(element.id, { ...element, days: [] });
        byElement.get(element.id).days.push(plan.date);
      }
    }
  }
  return [...byElement.values()];
}
