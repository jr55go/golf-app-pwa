import { TODO_WHYS } from "./todo-whys.js";

const check = (id, headline, items, how) => ({
  id,
  widget: "checklist",
  mode: "inapp",
  kind: "challenge",
  headline,
  checklist: items,
  how,
});

const note = (id, headline, how) => ({
  id,
  widget: "journal",
  mode: "inapp",
  kind: "reflection",
  headline,
  how,
});

const listen = (id, headline, topic) => ({
  id,
  widget: "listen",
  mode: "listen",
  kind: "music",
  headline,
  topic,
  how: "Play it on this card, then mark Done.",
});

const task = (id, headline, how, extra = {}) => ({
  id,
  widget: extra.widget || "habit",
  mode: extra.mode || "offline",
  kind: extra.kind || "challenge",
  headline,
  how,
  ...extra,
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
    task("plate", "Build today's practice plate", "Mark protein, carbohydrate, produce, and fat.", { widget: "plate", mode: "inapp" }),
    check("recipe", "Cook and pack today's meal", ["Protein cooked", "Carbohydrate portioned", "Produce packed", "Water bottle filled"], "Check each part once it is cooked or packed."),
    note("fuel-note", "Write tomorrow's first meal", "One line: what you will eat before the first session."),
    check("shop", "Buy one food that supports training", ["Item chosen", "Item bought or already home"], "Check both when the food is in the kitchen."),
  ],
  Hydration: [
    task("ounces", "Log your water before the first session", "Tap to log ounces. Start before practice.", { widget: "ounces", mode: "inapp", targetOz: 80 }),
    check("bottle", "Fill the bottle and drink before leaving", ["Bottle filled", "Drank before leaving", "Bottle packed"], "Check each step."),
    note("water-note", "Write when you will drink today", "One line: the first drink, and the bottle you will carry."),
    check("refill", "Refill the bottle after practice", ["Bottle emptied", "Bottle refilled"], "Check both."),
  ],
  Recovery: [
    task("walk", "Cool down with an easy walk and breathing", "Walk easy, then breathe in 4 and out 6.", { widget: "timer", seconds: 180 }),
    check("recover-list", "Finish the recovery checklist", ["Easy walk", "Hips and T-spine", "Downshift breathing"], "Check each recovery step."),
    note("body-note", "Write how your body feels after training", "One line: fresh, tired, or sore, and what you will do about it."),
    listen("recover-listen", "Listen to a recovery episode", "recovery"),
  ],
  "Mobility and flexibility": [
    task("mobility-timer", "Move hips, T-spine, ankles, and shoulders", "Slow mobility. No jumps.", { widget: "timer", seconds: 180 }),
    check("mobility-list", "Check off today's mobility areas", ["Hip switches", "T-spine openers", "Ankle rocks", "Shoulder circles"], "Check each area after one easy round."),
    note("mobility-note", "Write the tight spot you will open tomorrow", "One line: hips, T-spine, ankles, or shoulders."),
    check("stretch", "Hold two stretches for the hips and shoulders", ["Hip stretch held", "Shoulder stretch held"], "Check each hold."),
  ],
  Sleep: [
    check("lights", "Put the phone away and get to lights out", ["Phone away", "Tomorrow's first session written", "Lights low", "5 minutes of breathing"], "Finish the wind-down list."),
    note("sleep-note", "Write tomorrow's first session before lights out", "One line: the first thing you will do tomorrow."),
    listen("sleep-listen", "Listen to a short sleep episode", "sleep"),
    check("wind", "Dim the lights and breathe for 5 minutes", ["Lights low", "5 minutes of breathing"], "Check both before bed."),
  ],
  Accountability: [
    note("account-note", "Write what you finished and what you skipped", "Three lines: finished, skipped, first block tomorrow."),
    check("account-list", "Tell someone today's non-negotiable", ["Non-negotiable named", "Someone told"], "Check both."),
    check("close-day", "Check off the plan before the day ends", ["Finished items marked", "Skipped items named"], "Check both."),
    note("promise", "Write the one promise you will keep today", "One sentence."),
  ],
  "Habits and character": [
    check("habit", "Keep one small promise to yourself today", ["Promise named", "Promise kept"], "Check both."),
    note("habit-note", "Write the habit you will keep today", "One sentence: the habit, and when you will do it."),
    check("leave-better", "Leave the practice area better than you found it", ["Balls picked up", "Area left tidy"], "Check both."),
    listen("habit-listen", "Listen to a habits episode or audiobook", "habits"),
  ],
  "Consistency and humility": [
    note("same-cue", "Write the same cue for a good shot and a miss", "One cue you will use either way."),
    check("repeat", "Repeat yesterday's useful routine", ["Routine named", "Routine repeated"], "Check both."),
    note("still-work", "Write what still needs work after a good day", "One honest line."),
    check("basic-rep", "Finish practice on one clean basic rep", ["Basic rep chosen", "Rep finished"], "Check both."),
  ],
  Confidence: [
    listen("confidence-listen", "Listen to a confidence podcast episode", "confidence"),
    task("talk", "Go talk to someone new today", "Start one conversation with a person you do not usually talk to. Mark Done after."),
    note("earned", "Write one sentence of earned confidence", "Name the work that earned it, not a hope."),
    check("rehearse", "Rehearse one shot you trust", ["Shot named", "Rehearsal done"], "Check both."),
  ],
  "Self-validation": [
    note("credit", "Write one thing you did well today", "One line, specific to today's work."),
    task("reframe-self", "Rewrite one harsh thought about yourself", "Type the thought, then the fair version.", { widget: "reframe", mode: "inapp", kind: "reflection", thoughtLabel: "Harsh thought", cueLabel: "Fair version" }),
    check("no-poll", "Make one decision and do not ask for a second opinion", ["Decision made", "No second opinion sought"], "Check both."),
    note("progress", "Note one improvement that needs no applause", "One line."),
  ],
  "Commitment and trust": [
    task("see-shot", "See the first tee shot, then commit", "Picture the target, rehearse, then commit.", { widget: "visualize", mode: "inapp", kind: "reflection", steps: ["See the target and the safe miss", "Feel the rehearsal swing", "Hear the start line", "Commit"] }),
    task("routine", "Rehearse the pre-shot routine 8 times", "Same routine on every rehearsal.", { widget: "preshot", mode: "inapp", seconds: 64 }),
    check("finish-block", "Finish the planned block without changing it", ["Block started", "Block finished as planned"], "Check both."),
    listen("commit-listen", "Listen to a commitment episode", "commitment"),
  ],
  "Courage and acceptance": [
    task("avoided", "Do the one task you have been avoiding", "Name it, then do the first step today."),
    task("accept", "Name the miss you will accept, then take the next action", "Write the miss, then the next action.", { widget: "reframe", mode: "inapp", kind: "reflection", thoughtLabel: "Miss you will accept", cueLabel: "Next action" }),
    listen("courage-listen", "Listen to a courage episode", "courage"),
    check("speak", "Say one honest thing you usually hold back", ["Thing named", "Said out loud or written to the person"], "Check both."),
  ],
  "Faith and gratitude": [
    task("gratitude", "Write three gratitudes", "Fill all three lines on this card.", { widget: "gratitude", mode: "inapp", kind: "reflection" }),
    note("thanks", "Write one line of gratitude", "One line about today's work."),
    task("quiet", "Take one quiet minute before the day starts", "Sit still for one minute. No phone."),
    listen("gratitude-listen", "Listen to a gratitude practice", "gratitude"),
  ],
  "Self-reflection": [
    note("journal", "Write one keep, one miss, and one next action", "One thing you owned, one miss, one next action."),
    check("reflect-list", "Name one keep, one miss, and one next action", ["Keep named", "Miss named", "Next action named"], "Check each line after you write it."),
    note("learned", "Write what you learned in the last session", "Two honest lines."),
    note("five", "Write the day in five honest lines", "Five lines, no score required."),
  ],
  Resilience: [
    listen("resilience-listen", "Listen to a resilience episode", "resilience"),
    check("reset", "Reset with the same routine after a miss", ["Miss happened or imagined", "Same routine used"], "Check both."),
    note("bounce", "Write the next action after a setback", "One line: what you will do next, not how the miss felt."),
    check("finish", "Finish the block even if the start was messy", ["Block started", "Block finished"], "Check both."),
  ],
  "Mental toughness": [
    task("breathe-tough", "Do 4 rounds of box breathing before a pressure set", "In 4, hold 4, out 4, hold 4.", { widget: "breathe", mode: "inapp", seconds: 64 }),
    check("stay", "Stay with today's plan for the full practice window", ["Plan named", "Window finished"], "Check both."),
    listen("tough-listen", "Listen to a mental toughness episode", "toughness"),
    note("pressure", "Write the cue you will use when it gets tight", "One cue."),
  ],
  "Focus and present moment awareness": [
    task("breathe-focus", "Do 4 rounds of box breathing before practice", "Follow the pacer: in 4, hold 4, out 4, hold 4.", { widget: "breathe", mode: "inapp", seconds: 64 }),
    task("reset-focus", "Name 3 things you see, 2 you feel, and 1 next action", "Do the reset on this card.", { widget: "reset", mode: "inapp", steps: ["Name 3 things you see", "Name 2 things you feel", "Name the next action"] }),
    check("phone-away", "Put the phone away for one practice block", ["Phone away", "Block finished"], "Check both."),
    listen("focus-listen", "Listen to a focus episode", "focus"),
  ],
  "Self-belief": [
    task("cue", "Write one committed cue you trust", "Turn the doubt into the cue.", { widget: "reframe", mode: "inapp", kind: "reflection", thoughtLabel: "The doubt", cueLabel: "The cue you trust" }),
    task("picture", "Picture the shot you trust", "See the target, feel the swing, then commit.", { widget: "visualize", mode: "inapp", kind: "reflection", steps: ["See the target", "Feel the rehearsal", "Commit"] }),
    listen("belief-listen", "Listen to a self-belief episode", "self-belief"),
    note("proof", "Write one piece of proof that you can do this", "One specific past action."),
  ],
  Adaptability: [
    note("change", "Write how you will adjust if the plan changes", "One line: the change, and the new first step."),
    check("backup", "Name a backup plan for today's first session", ["Backup named", "Backup is doable today"], "Check both."),
    listen("adapt-listen", "Listen to an adaptability episode", "adaptability"),
    task("switch", "Change one part of the plan and still finish the task", "If the first plan fails, do the backup and mark Done."),
  ],
  "Time management": [
    check("start", "Start the first block on time", ["First block started", "Tomorrow's first session written"], "Check both."),
    note("tomorrow", "Write what starts tomorrow", "One line: the first block, and when it starts."),
    check("cut", "Cut one low-value task from today", ["Task named", "Task cut"], "Check both."),
    note("blocks", "Write today's practice and recovery blocks", "Two lines: practice, then recovery."),
  ],
  "Practice quality": [
    check("one-skill", "Give one skill 25 focused minutes", ["Skill named", "25 minutes done"], "Check both."),
    note("miss-pattern", "Write the miss pattern from practice", "One line: the miss, and the next drill."),
    check("no-random", "Hit 20 balls with one intention", ["Intention named", "20 balls hit"], "Check both."),
    note("end", "Write how practice ended", "One line: the last drill, and whether attention held."),
  ],
  "Tournament preparation": [
    check("prep", "Pack or list what competition day requires", ["Clothes listed", "Food listed", "Clubs listed"], "Check each item."),
    note("open", "Write the opening-hole plan", "Target, safe miss, and the first routine."),
    check("week", "Review this week's tournament checklist", ["Checklist opened", "Gaps named"], "Check both."),
    listen("prep-listen", "Listen to a tournament preparation episode", "tournament"),
  ],
  "Tournament routines": [
    task("preshot", "Walk through the pre-shot routine 8 times", "Same routine on every rehearsal.", { widget: "preshot", mode: "inapp", seconds: 64 }),
    check("routine-steps", "Check the three routine steps", ["Target chosen", "Rehearsal swing", "Committed step"], "Check each step."),
    note("first-tee", "Write the first-tee routine", "One short sequence you will repeat."),
    listen("routine-listen", "Listen to a pre-shot routine episode", "tournament"),
  ],
  "Competitive development": [
    check("consequence", "Add a consequence to the last three practice reps", ["Consequence named", "Last three reps done"], "Check both."),
    note("compete-note", "Write one competitive note from today", "One line."),
    task("scenario-compete", "Choose the competitive shot", "Pick the shot, then read why.", { widget: "scenario", mode: "inapp", kind: "scenario" }),
    check("game", "Play a short scored practice game", ["Game named", "Game finished"], "Check both. No hole-by-hole stat log."),
  ],
  "Professional development": [
    check("network-msg", "Send one networking message to a club pro or coach", ["Person named", "Message sent"], "Check both."),
    check("career-skill", "Spend 20 minutes on one career skill", ["Skill named", "20 minutes done", "What you finished written"], "Check each step after the 20 minutes."),
    check("standard", "Review one professional standard you want to meet", ["Standard named", "One gap named"], "Check both."),
    note("next-step", "Write the next professional step", "One line you will do this week."),
  ],
  "Performance analysis": [
    note("stat", "Write one number and one next action", "The number, and what you will practice because of it."),
    note("pattern", "Review yesterday's misses by pattern", "One pattern, and the drill that answers it."),
    check("watch", "Pick one thing to watch in the next session", ["Thing named", "Written down"], "Check both."),
    note("numbers", "Write what the numbers say, then what to train", "Two lines."),
  ],
  "Target accuracy": [
    check("landing", "Hit 10 balls to a specific landing spot", ["Spot named", "10 balls hit"], "Check both. No make/miss counter."),
    check("call-target", "Call the target out loud before each swing", ["Target called", "Set finished"], "Check both."),
    note("window", "Write the landing spot you will use tomorrow", "One line."),
    check("change-target", "Change targets every two balls for 10 balls", ["Targets named", "10 balls hit"], "Check both."),
  ],
  "Target selection": [
    task("choose-target", "Choose the fat side of the green", "Pick the shot, then read why.", { widget: "scenario", mode: "inapp", kind: "scenario" }),
    note("safe-miss", "Write the target and the safe miss", "Two lines: where you aim, and the miss you accept."),
    check("reject-pin", "Reject one sucker pin and name the safer target", ["Sucker pin named", "Safer target named"], "Check both."),
    note("before-club", "Write the target before naming the club", "Target first, club second."),
  ],
  "Club and shot selection": [
    task("choose-club", "Pick the club after the target is clear", "Pick the shot, then read why.", { widget: "scenario", mode: "inapp", kind: "scenario" }),
    check("stock", "Hit the stock shot you would actually play", ["Shot named", "Stock shot hit"], "Check both."),
    note("shape-first", "Name the shot shape before choosing the club", "Shape, then club."),
    check("three-holes", "On paper, pick the club for three holes after the target", ["Hole 1", "Hole 2", "Hole 3"], "Check each hole after the choice."),
  ],
  "Course management and golf IQ": [
    task("choose-shot", "Choose the shot that leaves the easiest next shot", "Pick the shot, then read why the safe miss is the scoring miss.", { widget: "scenario", mode: "inapp", kind: "scenario" }),
    note("smart-play", "Write the smart play for a tight driving hole", "One line: the shot, and why it scores."),
    check("backward", "Play one hole backward from the green on paper", ["Green target named", "Approach yardage named", "Tee shot named"], "Check each line."),
    note("miss-choice", "Write the miss that leaves the easiest next shot", "One line."),
  ],
  "Environmental assessment": [
    check("conditions", "Check wind, lie, and temperature before practice", ["Wind checked", "Lie checked", "Temperature checked"], "Check each read."),
    note("wind-note", "Write how wind, lie, and temperature change the club", "One line."),
    check("three-reads", "Call wind, lie, and temperature out loud", ["Wind called", "Lie called", "Temperature called"], "Check each call."),
    note("adjust", "Write the club change for today's wind", "Wind, and the club you will use."),
  ],
  "Course strategy mapping": [
    note("map", "Map three holes", "Tee target, layup or go, and the miss you accept."),
    check("hole-plan", "Write the plan for one hole", ["Tee target written", "Layup or go chosen", "Accepted miss written"], "Check each line."),
    note("safe", "Mark the safe miss on one hole", "One line."),
    check("scoring-club", "Decide the scoring club before you get there", ["Hole named", "Club named"], "Check both."),
  ],
  "Dispersion awareness": [
    check("spread", "Hit 8 balls and note the real spread", ["8 balls hit", "Spread written"], "Check both, then write the spread."),
    note("pattern-miss", "Write the miss you actually own with one club", "Left, right, short, or long."),
    check("center", "Aim for the center of your pattern, not the flag", ["Pattern named", "Center aim used"], "Check both."),
    note("club-spread", "Write one club's usual miss", "Club and miss."),
  ],
  "Miss management and recovery": [
    check("recovery-shot", "Practice a recovery shot for a missed drive", ["Miss named", "Recovery shot practiced"], "Check both on the range or practice hole."),
    note("hero", "Write the recovery shot you will choose instead of a hero shot", "One line."),
    check("leave", "Practice the shot that leaves an easier next shot", ["Easier leave chosen", "Shot practiced"], "Check both on the range."),
    note("poor-lie", "Write the plan for a poor lie", "One line: the safe shot."),
  ],
  "Golf rules and knowledge": [
    task("fact", "Read today's rules fact", "Read the fact, then reveal why it matters.", { widget: "fact", mode: "inapp", kind: "reflection" }),
    task("quiz", "Answer today's rules question", "Pick an answer on the card.", { widget: "quiz", mode: "inapp", kind: "trivia" }),
    note("drop", "Write the correct drop procedure for one situation", "One short procedure."),
    check("rule", "Review one rule you might meet in competition", ["Rule named", "Rule reviewed"], "Check both."),
  ],
  "Driving accuracy and distance": [
    check("grip-drive", "Hit 20 balls focused on grip pressure", ["Grip pressure chosen", "20 balls hit"], "Check both."),
    task("speed", "Do the speed session: jumps, throws, and bounds", "Full recovery between jumps. Stop when speed drops.", { widget: "sets", target: 4 }),
    note("window", "Write the fairway window you will aim at", "One line: the window, not a fairway count."),
    check("tee-routine", "Finish practice with one committed tee-shot routine", ["Routine done", "One tee shot hit"], "Check both."),
  ],
  "Fairway wood accuracy and distance": [
    check("wood-grip", "Hit 15 fairway woods with one grip-pressure cue", ["Cue named", "15 balls hit"], "Check both."),
    note("landing", "Write the landing area for the fairway wood", "One line."),
    check("lie-ok", "Decide the fairway-wood lie rule before practice", ["Lie rule written", "Rule used on the range"], "Check both. This is a practice rule, not a hole-by-hole log."),
    note("start", "Write the start line you want with the wood", "One line."),
  ],
  "Iron accuracy and distance": [
    check("iron-window", "Hit 10 irons to one yardage window", ["Window named", "10 balls hit"], "Check both."),
    note("carry", "Write the stock carry for one iron", "Club and carry."),
    check("change-target", "Change iron targets every two balls", ["Targets named", "Set finished"], "Check both."),
    note("miss-iron", "Write the iron miss you are training to avoid", "One line."),
  ],
  "Full swing and ball striking": [
    check("grip", "Practice your grip mechanics: 10 slow grip set-ups in a mirror", ["Mirror set", "10 set-ups done"], "Check both."),
    check("strike", "Hit 12 balls with one strike priority", ["Priority named", "12 balls hit"], "Check both."),
    note("contact", "Write the strike priority for tomorrow", "One line."),
    check("stop", "Stop the set when contact quality drops", ["Set started", "Stopped when contact dropped"], "Check both."),
  ],
  "Swing mechanics": [
    check("mirror", "Rehearse one mechanical feel for 10 slow swings", ["Feel named", "10 slow swings done"], "Check both."),
    check("film", "Film or mirror-check one swing position", ["Position named", "Check done"], "Check both."),
    note("feel", "Write the one feel you will use tomorrow", "One line."),
    check("blend", "Blend the feel into five normal swings", ["Feel named", "Five swings done"], "Check both."),
  ],
  "Shot shaping": [
    check("shape", "Hit five draws or fades to a start line", ["Shape named", "Five balls hit"], "Check both."),
    note("call-shape", "Write the shape you will call before the swing", "Draw or fade, and the start line."),
    check("stock-back", "Return to the stock shot after the shape set", ["Shape set done", "Stock shot hit"], "Check both."),
    note("start-shape", "Write the start line for the shape", "One line."),
  ],
  "Wedge distance control": [
    check("wedge-ladder", "Hit 12 wedges to three distances", ["Three distances named", "12 wedges hit"], "Check both."),
    note("miss-yard", "Write the wedge yardage you miss most", "One yardage."),
    check("one-distance", "Hit 8 wedges to the yardage you miss most", ["Yardage named", "8 wedges hit"], "Check both."),
    note("carry-wedge", "Write the carry for one wedge", "Club and carry."),
  ],
  "Short game and putting": [
    check("chips-putts", "Hit 9 chips and 10 short putts", ["9 chips hit", "10 putts hit"], "Check both."),
    note("leave", "Write the leave you want from a chip", "One line."),
    check("gate", "Roll 10 putts through a gate", ["Gate set", "10 putts rolled"], "Check both."),
    note("speed", "Write the speed cue for short putts", "One cue."),
  ],
  Scrambling: [
    check("six-spots", "Get the ball up and down from 6 different spots", ["6 spots chosen", "Shots played"], "Check both. No save counter."),
    note("high-pct", "Write the high-percentage recovery shot", "One line."),
    check("choose", "Choose the high-percentage shot before each recovery", ["Shot chosen", "Shot played"], "Check both."),
    note("save-note", "Write what should get the ball close", "One line."),
  ],
  "Short game": [
    check("towel", "Hit 12 chips to a towel or circle", ["Target set", "12 chips hit"], "Check both."),
    note("landing-chip", "Write the landing spot, not the hole", "One line."),
    check("vary", "Vary lie and landing spot for 8 chips", ["Lies varied", "8 chips hit"], "Check both."),
    note("below", "Write the leave you want below the hole", "One line."),
  ],
  "Putting strategy and lie control": [
    check("speed-first", "On the practice green, read three putts for speed first", ["Three putts read", "Speed named first"], "Check both."),
    note("side", "Write the side that leaves the easier second putt", "One line."),
    check("lag-circle", "Lag 8 putts to a three-foot circle", ["Circle set", "8 putts lagged"], "Check both."),
    note("read", "Write the read for one putt", "High side and speed."),
  ],
  "Putting speed control": [
    check("lag", "Lag 10 putts from 30 to 40 feet", ["Distance chosen", "10 putts lagged"], "Check both."),
    note("short-long", "After lag practice, write whether misses finished short or long", "One line."),
    check("tap-in", "Finish every lag inside tap-in range", ["10 lags hit", "Leaves checked"], "Check both."),
    note("speed-cue", "Write the speed cue for long putts", "One cue."),
  ],
  "Green reading": [
    check("both-sides", "On the practice green, read three putts from both sides", ["Three putts chosen", "Both sides read"], "Check both."),
    note("fall", "Mark the high side and the fall line", "Write both."),
    check("commit-read", "On the practice green, commit to the read before stepping in", ["Read named", "Committed"], "Check both."),
    note("start-line", "Write where the ball should start", "One line."),
  ],
  "Scoring ability": [
    note("play-focus", "Write the first-tee target, the safe miss, and the closing routine", "Three lines."),
    check("play-nine", "Write one target before a 9-hole practice round", ["Target written", "Target used for the round"], "Check both. No GIR or putt counters."),
    note("cost", "Write the decision that helped or hurt the score", "One line."),
    check("focus-named", "Name today's scoring focus before you play", ["Focus named", "Focus written"], "Check both."),
  ],
  "Multi-round performance": [
    check("between", "Plan recovery between two practice days", ["Fuel packed", "Mobility done", "Tomorrow's first session written"], "Check each item."),
    note("travel", "Write what must hold up tomorrow", "One line."),
    check("repeat-test", "Repeat the same practice test tomorrow", ["Test named", "Tomorrow planned"], "Check both."),
    note("fade", "Write what held up and what faded", "Two lines."),
  ],
  "Closing and winning": [
    task("close-shot", "Choose the closing shot", "Pick the shot, then read why.", { widget: "scenario", mode: "inapp", kind: "scenario" }),
    note("close-routine", "Write the closing routine", "Target, miss, and routine for the last stretch."),
    check("last-reps", "Play the last five practice reps as if they decide the day", ["Routine used", "Five reps done"], "Check both."),
    listen("close-listen", "Listen to a closing episode", "closing"),
  ],
  "Tournament experience": [
    note("lesson", "Write one tournament lesson", "The decision, and what you will do next time."),
    check("first-tee-feel", "Rehearse a first-tee feeling once", ["Feeling named", "Rehearsal done"], "Check both."),
    note("next-event", "Write what you want the next event to teach", "One line."),
    check("review-round", "Review one past competitive decision", ["Decision named", "Next action named"], "Check both."),
  ],
  "Competitive progression": [
    note("goal", "Write one competitive goal", "The goal, and the practice that serves it."),
    check("next-step", "Pick the next competitive step", ["Step named", "Date named"], "Check both."),
    note("compare", "Write what improved since last week", "One line. No scoreboard required."),
    check("schedule", "Put the next scored practice on the calendar", ["Session named", "Calendar updated"], "Check both."),
  ],
  Networking: [
    check("send-note", "Send one useful note to a coach, player, or contact", ["Person named", "Note sent"], "Check both."),
    note("question", "Write one specific question for someone ahead of you", "Write the question, then send it."),
    check("follow-up", "Follow up on a conversation you left open", ["Conversation named", "Follow-up sent"], "Check both."),
    note("new-person", "Write the name of one person to meet this week", "Name and why."),
  ],
  "Coaching and support team": [
    note("coach-q", "Write this week's question for your coach", "One question."),
    check("share", "Share one honest practice note with your team", ["Note written", "Note shared"], "Check both."),
    check("confirm", "Confirm the next session or check-in", ["Session named", "Confirmation sent"], "Check both."),
    note("support", "Write who is on your support team and one ask", "One line."),
  ],
  "Financial stability and management": [
    check("money", "Review this week's spending against the plan", ["Spending reviewed", "One adjustment named"], "Check both."),
    note("decision", "Write the next money decision", "One line."),
    check("fund", "Move one amount toward the competition fund", ["Amount named", "Move done or scheduled"], "Check both."),
    note("date", "Write the date of the next money decision", "One line."),
  ],
  Sponsorships: [
    check("outreach", "Write one sponsor outreach", ["One result written", "One upcoming event named", "One ask written"], "Check each line."),
    note("ask", "Write the sponsor ask", "One result, one event, one ask."),
    check("one-pager", "Update one line of the sponsorship one-pager", ["Line chosen", "Line updated"], "Check both."),
    note("brands", "List three brands that fit the story", "Three names."),
  ],
  "Personal brand and marketing": [
    note("caption", "Draft one public line", "One sentence about the work."),
    check("profile", "Check that public profiles say the same thing", ["Profiles opened", "Mismatch fixed or none found"], "Check both."),
    note("photo", "Collect one photo or note worth keeping", "Write where it is saved."),
    check("post", "Draft one honest post", ["Draft written", "Draft saved"], "Check both."),
  ],
  "Business management": [
    check("admin", "Clear one admin task that supports the career", ["Task named", "Task done"], "Check both."),
    note("deadline", "Write the next deadline", "One line."),
    check("calendar", "Update the weekly calendar", ["Calendar opened", "Obligations written"], "Check both."),
    note("receipt", "File one receipt, contract, or note", "Write what you filed."),
  ],
  "Equipment and training resources": [
    check("gear", "Check grips, balls, and clubs before practice", ["Grips checked", "Balls counted", "Clubs checked"], "Check each item."),
    note("replace", "Write what needs replacing", "One line: the item, and when."),
    check("issue", "Note any equipment issue before it costs a round", ["Bag checked", "Issue written or none found"], "Check both."),
    note("resource", "List the next training resource you actually need", "One item."),
  ],
  "Career planning": [
    note("ninety", "Write the next 90-day goal", "One goal."),
    check("gap", "Name the skill that most limits that goal", ["Goal named", "Skill named"], "Check both."),
    note("action", "Write the next career action", "One line."),
    check("calendar-career", "Put the next career action on the calendar", ["Action named", "Calendar updated"], "Check both."),
  ],
};

export function formatsFor(title) {
  return (FORMATS[title] || []).map((format) => ({
    ...format,
    why: TODO_WHYS[`${title}::${format.id}`] || "",
  }));
}

export function allFormatTitles() {
  return Object.keys(FORMATS);
}
