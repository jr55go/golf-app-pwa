const drill = (headline, how) => ({
  id: "drill",
  widget: "score",
  mode: "offline",
  kind: "challenge",
  headline,
  how,
  keepDrill: true,
});

const check = (headline, items, how) => ({
  id: "checklist",
  widget: "checklist",
  mode: "inapp",
  kind: "challenge",
  headline,
  checklist: items,
  how,
});

const note = (headline, how) => ({
  id: "journal",
  widget: "journal",
  mode: "inapp",
  kind: "reflection",
  headline,
  how,
});

const listen = (headline, topic) => ({
  id: topic === "song" ? "song" : "podcast",
  widget: "listen",
  mode: "listen",
  kind: "music",
  headline,
  topic,
  how: "Play it on this card, then take one cue into the next session.",
});

const scenario = (headline) => ({
  id: "scenario",
  widget: "scenario",
  mode: "inapp",
  kind: "scenario",
  headline,
  how: "Pick the shot, then read why the safe miss is the scoring miss.",
});

export const RULES_FACTS = [
  {
    fact: "A ball in a penalty area may be played as it lies, with no grounding of the club required.",
    explain: "The old hazard rule is gone. You may ground the club, but you do not have to.",
  },
  {
    fact: "If you take relief from an abnormal course condition, the nearest point of complete relief is the reference point.",
    explain: "Measure one club-length from that point, no nearer the hole, and drop in the relief area.",
  },
  {
    fact: "A player may have at most 14 clubs in the bag during a stipulated round.",
    explain: "Starting with more than 14 brings a penalty for each hole, capped at the round maximum.",
  },
  {
    fact: "On the putting green, you may repair spike marks and ball marks on your line.",
    explain: "Repair the mark. Do not press down a raised area just to improve the line.",
  },
];

const FORMATS = {
  Nutrition: [
    {
      id: "plate",
      widget: "plate",
      mode: "inapp",
      kind: "challenge",
      headline: "Build the practice-day plate",
      how: "Mark protein, carbohydrate, produce, and fat. A complete plate is the log.",
      why: "A fueled first session keeps strike quality from fading before lunch.",
      imageUrl: "/photos/meal-plate.jpg",
      credit: "Unsplash",
    },
    {
      id: "recipe",
      widget: "recipe",
      mode: "inapp",
      kind: "challenge",
      headline: "Cook and portion today's meal",
      how: "Use the photo as the plate check. Mark each part once it is cooked or packed.",
      why: "A repeated meal makes the week's practice repeatable.",
      checklist: ["Protein cooked", "Carbohydrate portioned", "Produce packed", "Water bottle filled"],
      imageUrl: "/photos/meal-plate.jpg",
      credit: "Unsplash",
    },
  ],
  Hydration: [
    { id: "ounces", widget: "ounces", mode: "inapp", kind: "challenge", headline: "Log your water", how: "Tap the bottle to log ounces. Start before the first session." },
    check("Pack and finish the bottle", ["Bottle filled before leaving", "Drank before the first ball", "Logged the ounces"], "Check each item as you do it."),
  ],
  Recovery: [
    { id: "timer", widget: "timer", mode: "offline", kind: "challenge", headline: "Cool down: walk, hips, breathing", how: "Walk easy, then hips and T-spine, then breathe in 4 and out 6.", seconds: 180 },
    check("Recovery checklist", ["Easy walk", "Hips and T-spine", "Downshift breathing"], "Finish the three recovery steps."),
  ],
  "Mobility and flexibility": [
    { id: "timer", widget: "timer", mode: "offline", kind: "challenge", headline: "Mobility: hips, T-spine, ankles, shoulders", how: "Move slowly through hips, T-spine, ankles, and shoulders. No jumps.", seconds: 180 },
    check("Mobility checklist", ["Hip switches", "T-spine openers", "Ankle rocks", "Shoulder circles"], "Check each area after one easy round."),
  ],
  Sleep: [
    check("Lights out on schedule", ["Phone away", "Tomorrow's first session written", "Lights low", "5 minutes of breathing"], "Finish the wind-down list."),
    note("Write tomorrow's first session", "One line: the first thing you will do tomorrow."),
  ],
  Accountability: [
    note("Write what you finished and what you skipped", "Three lines: finished, skipped, first block tomorrow."),
    check("Accountability check", ["Named what was finished", "Named what was skipped", "Named the next block"], "Check each line after you write it."),
  ],
  "Habits and character": [
    check("Name today's non-negotiable", ["Non-negotiable named", "First block started"], "Check both before the day gets crowded."),
    note("Write the habit you will keep today", "One sentence: the habit, and when you will do it."),
  ],
  "Consistency and humility": [
    drill("Same stock shot, same routine", "Hit the stock shot with the same routine. Record makes."),
    note("Write the same cue after a good shot and a miss", "One cue you will use either way."),
  ],
  Confidence: [
    listen("Today's confidence episode", "confidence"),
    listen("A walk-up song", "song"),
    { id: "visualize", widget: "visualize", mode: "inapp", kind: "reflection", headline: "See the first tee shot", how: "Step through the picture, the rehearsal, and the start line.", steps: ["See the target and the safe miss", "Feel the rehearsal swing", "Hear the start line", "Commit"] },
  ],
  "Self-validation": [
    { id: "reframe", widget: "reframe", mode: "inapp", kind: "reflection", headline: "Rewrite one golf thought", how: "Type the negative thought, then the cue you will use over the ball." },
    note("Write one thing you did well", "One line, specific to today's work."),
  ],
  "Commitment and trust": [
    { id: "visualize", widget: "visualize", mode: "inapp", kind: "reflection", headline: "See the first tee shot", how: "Step through the picture, the rehearsal, and the start line.", steps: ["See the target and the safe miss", "Feel the rehearsal swing", "Hear the start line", "Commit"] },
    { id: "preshot", widget: "preshot", mode: "inapp", kind: "challenge", headline: "Pre-shot routine, 8 rehearsals", how: "Follow the pacer until the timer ends.", seconds: 64 },
  ],
  "Courage and acceptance": [
    { id: "reframe", widget: "reframe", mode: "inapp", kind: "reflection", headline: "Name the shot and the miss you accept", how: "Write the target, then the miss you will accept." },
    listen("A courage episode", "courage"),
  ],
  "Faith and gratitude": [
    { id: "gratitude", widget: "gratitude", mode: "inapp", kind: "reflection", headline: "Write three gratitudes", how: "Fill all three lines on this card." },
    note("Write one line of gratitude", "One line about today's work."),
  ],
  "Self-reflection": [
    note("Journal: keep, miss, next", "One shot you owned, one miss pattern, one next action."),
    check("Reflection checklist", ["Named one good shot", "Named one miss", "Named the next action"], "Check each line after you write it."),
  ],
  Resilience: [
    listen("A resilience episode", "resilience"),
    drill("Bounce-back ball after a miss", "After any miss, the next ball must finish inside the target."),
  ],
  "Mental toughness": [
    drill("Finish the set, same routine", "A miss does not change the routine or the target. Record makes."),
    { id: "breathe", widget: "breathe", mode: "inapp", kind: "challenge", headline: "Box breathing, 4 rounds", how: "In 4, hold 4, out 4, hold 4.", seconds: 64 },
  ],
  "Focus and present moment awareness": [
    { id: "breathe", widget: "breathe", mode: "inapp", kind: "challenge", headline: "Box breathing, 4 rounds", how: "Follow the pacer: in 4, hold 4, out 4, hold 4.", seconds: 64 },
    { id: "reset", widget: "reset", mode: "inapp", kind: "challenge", headline: "Present-moment reset", how: "Name 3 things you see, 2 you feel, and 1 next shot.", steps: ["Name 3 things you see", "Name 2 things you feel", "Name the next shot"] },
  ],
  "Self-belief": [
    { id: "reframe", widget: "reframe", mode: "inapp", kind: "reflection", headline: "Write one committed cue", how: "Turn the doubt into the cue you will use over the ball." },
    { id: "visualize", widget: "visualize", mode: "inapp", kind: "reflection", headline: "Picture the shot you trust", how: "See the target, feel the swing, then commit.", steps: ["See the target", "Feel the rehearsal", "Commit"] },
  ],
  Adaptability: [
    drill("Change the lie or the wind", "Name the new lie or wind, then change the club or start line."),
    scenario("Choose the shot when the lie changes"),
  ],
  "Time management": [
    check("Start on time", ["First block started", "Tomorrow's first session written"], "Check both."),
    note("Write tomorrow's first session", "One line: what starts the day."),
  ],
  "Practice quality": [
    drill("Start-line gates", "Call the start line, then record makes through the gate."),
    note("Write the miss pattern from practice", "One line: the miss, and the next drill."),
  ],
  "Tournament preparation": [
    check("Tournament prep list", ["First-tee target named", "Safe miss named", "Closing routine named"], "Check each item."),
    note("Write the first-tee plan", "Target, safe miss, and the first routine."),
  ],
  "Tournament routines": [
    { id: "preshot", widget: "preshot", mode: "inapp", kind: "challenge", headline: "Pre-shot routine, 8 rehearsals", how: "Same routine on every rehearsal.", seconds: 64 },
    check("Routine checklist", ["Target chosen", "Rehearsal swing", "Committed step"], "Check the three routine steps."),
  ],
  "Competitive development": [
    drill("Pressure putts, full routine", "Full routine every ball. A miss restarts the current set."),
    scenario("Choose the competitive shot"),
  ],
  "Professional development": [
    check("Confirm next week's blocks", ["Practice confirmed", "Gym confirmed", "Play or rest confirmed"], "Check each block."),
    note("Write one professional next step", "One line you will do this week."),
  ],
  "Performance analysis": [
    note("Write one stat and one next action", "The number, and what you will practice because of it."),
    scenario("Choose the shot the numbers support"),
  ],
  "Target accuracy": [
    drill("Start-line gates", "Call the start line before the swing. Record makes."),
    check("Target checklist", ["Target named", "Start line called", "Miss recorded"], "Check each item after the set."),
  ],
  "Target selection": [
    scenario("Choose the target"),
    note("Write the target and the safe miss", "Two lines: where you aim, and the miss you accept."),
  ],
  "Club and shot selection": [
    scenario("Choose the club and the shot"),
    check("Club checklist", ["Yardage confirmed", "Wind noted", "Club chosen"], "Check each item before the swing."),
  ],
  "Course management and golf IQ": [
    scenario("Choose the shot"),
    note("Write the safe scoring decision", "One line: the shot, and why it scores."),
  ],
  "Environmental assessment": [
    drill("Wind, lie, and temperature read", "Call wind, lie, and temperature, then hit. Record whether the read matched the flight."),
    check("Conditions checklist", ["Wind called", "Lie called", "Temperature noted"], "Check each read before the swing."),
  ],
  "Course strategy mapping": [
    note("Map three holes", "Tee target, layup or go, and the miss you accept."),
    check("Hole-plan checklist", ["Tee target written", "Layup or go chosen", "Accepted miss written"], "Check each line."),
  ],
  "Dispersion awareness": [
    drill("Yardage window, note the miss side", "Record carry and the miss side."),
    note("Write today's miss pattern", "Left, right, short, or long, and the next adjustment."),
  ],
  "Miss management and recovery": [
    drill("Up-and-down circuit", "Play each ball as a hole. Record saves."),
    check("Miss checklist", ["Safe miss named", "Recovery club chosen", "Next target named"], "Check each item after a miss."),
  ],
  "Golf rules and knowledge": [
    { id: "fact", widget: "fact", mode: "inapp", kind: "reflection", headline: "Did you know?", how: "Read the fact, then reveal why it matters in a round." },
    { id: "quiz", widget: "quiz", mode: "inapp", kind: "trivia", headline: "Quick rules quiz", how: "Pick an answer on the card." },
  ],
  "Driving accuracy and distance": [
    drill("Fairway window", "Track fairways, not longest drive."),
    { id: "sets", widget: "sets", mode: "offline", kind: "challenge", headline: "Speed session: jumps, throws, bounds", how: "Full recovery between jumps. Stop when speed drops.", target: 4 },
  ],
  "Fairway wood accuracy and distance": [
    drill("Fairway wood landing box", "Only swing if the lie would be playable."),
    check("Fairway wood checklist", ["Lie checked", "Landing box named", "Result recorded"], "Check each item."),
  ],
  "Iron accuracy and distance": [
    drill("Yardage window, stock iron", "Record carry. Change nothing mid-set."),
    note("Write the stock yardage", "The club, the carry, and the miss."),
  ],
  "Full swing and ball striking": [
    drill("Start-line gates", "Call the start line. Record makes through the gate."),
    check("Strike checklist", ["Setup checked", "Start line called", "Contact noted"], "Check each item."),
  ],
  "Swing mechanics": [
    check("One swing feel", ["Feel named", "8 rehearsal swings", "5 balls with that feel"], "Check each step."),
    drill("Rehearse the feel, then score 8 balls", "Same feel every ball. Record makes."),
  ],
  "Shot shaping": [
    drill("Call the shape, then the start line", "Name the shape before the swing. Record makes."),
    check("Shape checklist", ["Shape named", "Start line named", "Flight matched"], "Check each item."),
  ],
  "Wedge distance control": [
    drill("Wedge ladder, 10-yard window", "One ball per target. Score carry, not hope."),
    check("Wedge distance checklist", ["50-yard window", "70-yard window", "90-yard window"], "Check a window after you hit it."),
  ],
  "Short game and putting": [
    drill("Putting gate, read the break", "Start the ball on line. Record makes through the gate."),
    check("Short-game checklist", ["Landing spot named", "Speed chosen", "Result recorded"], "Check each item."),
  ],
  Scrambling: [
    drill("Up-and-down circuit", "Play each ball as a hole. Record saves."),
    note("Write the save and the miss", "One line on what got the ball up and down."),
  ],
  "Short game": [
    drill("Landing-spot chips", "Pick a landing spot, not the hole. Score the landing."),
    check("Short-game checklist", ["Landing spot named", "Club chosen", "Proximity noted"], "Check each item."),
  ],
  "Putting strategy and lie control": [
    drill("Lag ladder: 20, 30, and 40 feet", "Speed first. Record long and short misses."),
    note("Write the leave", "Where the lag finished, and the next speed cue."),
  ],
  "Putting speed control": [
    drill("Lag ladder: 20, 30, and 40 feet", "Leave every putt below the hole when you can."),
    check("Speed checklist", ["20-foot lag", "30-foot lag", "40-foot lag"], "Check a distance after the lag finishes inside 3 feet."),
  ],
  "Green reading": [
    drill("Read the break, then putt the gate", "Read the break before each putt. Record makes."),
    note("Write the read", "High side, speed, and where the ball started."),
  ],
  "Scoring ability": [
    note("Rehearse the play focus", "First-tee target, safe miss, and closing routine."),
    check("Scoring checklist", ["Fairways noted", "GIR noted", "Three-putts noted"], "Check each scoring note."),
  ],
  "Multi-round performance": [
    check("Between-round checklist", ["Fuel packed", "Mobility done", "Tomorrow's first tee written"], "Check each item."),
    note("Write what must hold up tomorrow", "One line: the part of the game that has to travel."),
  ],
  "Closing and winning": [
    scenario("Choose the closing shot"),
    note("Write the closing routine", "The last three holes: target, miss, and routine."),
  ],
  "Tournament experience": [
    note("Write one tournament lesson", "The decision, and what you will do next time."),
    check("Round checklist", ["Warm-up done", "First-tee routine done", "Score written"], "Check each item."),
  ],
  "Competitive progression": [
    note("Write one competitive goal", "The goal, and the practice that serves it."),
    check("Progress checklist", ["Goal named", "Practice named", "Review date named"], "Check each item."),
  ],
  Networking: [
    note("Write one useful note", "Who it is for, and the first line."),
    check("Outreach checklist", ["Person named", "Note written", "Note sent"], "Check each step."),
  ],
  "Coaching and support team": [
    note("Write one note and one question for the coach", "The practice note, then the question."),
    check("Coach checklist", ["Practice note written", "Question written", "Message sent"], "Check each step."),
  ],
  "Financial stability and management": [
    check("Weekly money check", ["Spending reviewed", "Competition fund updated", "Next money decision written"], "Check each item."),
    note("Write the next money decision", "One line."),
  ],
  Sponsorships: [
    check("Sponsor outreach", ["One result written", "One upcoming event named", "One ask written"], "Check each line of the outreach."),
    note("Write the sponsor ask", "One result, one event, one ask."),
  ],
  "Personal brand and marketing": [
    check("Brand checklist", ["One result named", "One photo or note chosen", "One line drafted"], "Check each item."),
    note("Draft one public line", "One sentence about the work, not the score alone."),
  ],
  "Business management": [
    check("Business checklist", ["Calendar checked", "One admin task done", "Next deadline written"], "Check each item."),
    note("Write the next business task", "One line."),
  ],
  "Equipment and training resources": [
    check("Equipment check", ["Grips checked", "Balls counted", "Yardage card ready"], "Check each item before practice."),
    note("Write what needs replacing", "One line: the club or item, and when."),
  ],
  "Career planning": [
    check("Career checklist", ["Next event named", "One gap named", "One action this week"], "Check each item."),
    note("Write the next career step", "One line."),
  ],
};

export function formatsFor(title) {
  return FORMATS[title] || [];
}

export function allFormatTitles() {
  return Object.keys(FORMATS);
}
