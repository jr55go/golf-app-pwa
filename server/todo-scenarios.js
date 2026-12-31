function dayIndex(date) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
}

const ELEMENT_SITUATIONS = {
  Nutrition: [
    "Tomorrow starts with a 7 a.m. range session, and the kitchen closes tonight.",
    "You have gym in the morning and practice after lunch. The first meal is not packed yet.",
  ],
  Hydration: [
    "Practice starts in 40 minutes. The bottle is empty and you have not had a first drink.",
    "It is a hot range day. You will be outside for two sessions.",
  ],
  Recovery: [
    "You just finished a long range session. Your legs feel heavy and tomorrow starts early.",
    "Tonight is the only recovery window before tomorrow's first block.",
  ],
  "Mobility and flexibility": [
    "Your hips and upper back felt tight on the first tee yesterday.",
    "Tomorrow's range session starts cold. You have 12 minutes before the first ball.",
  ],
  Sleep: [
    "It is late, the phone is still in your hand, and tomorrow's first session is not written.",
    "You need to be up early. The room is still bright and the day is not closed.",
  ],
  Accountability: [
    "The day is almost over. Some items are done, and one promise is still open.",
    "You told yourself this morning that one task was non-negotiable.",
  ],
  "Habits and character": [
    "You have one small promise left, and nobody is checking whether you keep it.",
    "Practice is over. The area is still messy and the easy exit is available.",
  ],
  "Consistency and humility": [
    "Yesterday one routine actually helped. Today you are tempted to change everything.",
    "The last session went well. The useful question is what still needs work.",
  ],
  Confidence: [
    "You will see new people at the range or the club today.",
    "Before tomorrow's first shot, you want confidence that comes from work you already did.",
  ],
  "Self-validation": [
    "You finished a solid session and immediately started looking for someone else's opinion.",
    "One improvement from this week is real, even if nobody mentioned it.",
  ],
  "Commitment and trust": [
    "Tomorrow's first tee shot needs a target, a rehearsal, and a commit before you step in.",
    "You have 8 rehearsals to do before the next practice block.",
  ],
  "Courage and acceptance": [
    "One task has been sitting undone for three days.",
    "A miss is likely tomorrow. You can name the miss you will accept before you play.",
  ],
  "Faith and gratitude": [
    "Before the day starts, you have one quiet minute and three things that supported the work.",
    "Tonight, name one thing from today's work that you are grateful for.",
  ],
  "Self-reflection": [
    "The last session is over. You can name one keep, one miss, and one next action.",
    "You have five honest lines to write before the day ends. No score is required.",
  ],
  Resilience: [
    "The last block started messy, or a setback landed today.",
    "After a miss, the next action matters more than the feeling.",
  ],
  "Mental toughness": [
    "The next practice set will get tight around the last few balls.",
    "You have 4 rounds of box breathing before a pressure set.",
  ],
  "Focus and present moment awareness": [
    "The phone is nearby and the next practice block has not started.",
    "Attention drifted in the last session. You can reset before the next ball.",
  ],
  "Self-belief": [
    "A doubt showed up before the last session. You need one cue you actually trust.",
    "Name one past action that proves you can do the next piece of work.",
  ],
  Adaptability: [
    "Tomorrow's first session may move. You need a backup that still finishes the task.",
    "The original plan changed once already this week.",
  ],
  "Time management": [
    "Tomorrow's first block has a start, and today's low-value task is still on the list.",
    "Practice and recovery both need a place in the day.",
  ],
  "Practice quality": [
    "The next range session should have one skill and one intention, not a bucket of random balls.",
    "The last practice ended. Write the miss pattern or whether attention held.",
  ],
  "Tournament preparation": [
    "The next event needs clothes, food, and clubs decided before the travel day.",
    "Opening hole of the next event: par 4, 385 yards, wind into, pin front-right.",
  ],
  "Tournament routines": [
    "The first tee of the next round needs the same routine every time.",
    "You can rehearse the pre-shot routine 8 times before you play.",
  ],
  "Competitive development": [
    "The last three practice reps should have a consequence, the way a score does.",
    "Practice match, last three holes, you are 1 up. Par 4, water right, pin tucked right.",
  ],
  "Professional development": [
    "You have 20 minutes tonight for one career skill, not a vague plan.",
    "One professional standard you want to meet still has a gap.",
  ],
  "Performance analysis": [
    "Yesterday left one number and one miss pattern. The next session should answer it.",
    "You have last week's notes. Pick one thing to watch tomorrow.",
  ],
  "Target accuracy": [
    "Range station: one landing spot, 10 balls, no make/miss sheet.",
    "Tomorrow's session needs one landing spot written before you start.",
  ],
  "Target selection": [
    "Par 4 approach, pin tucked right, bunker short-right. The fat of the green is left-center.",
    "Hole 8 at your home course: the green slopes hard to the left.",
  ],
  "Club and shot selection": [
    "Par 3, 155 yards, wind into, bunker short. The target is the center, not the flag.",
    "Hole 5 at your home course: 140 yards, wind left-to-right, pin left.",
  ],
  "Course management and golf IQ": [
    "Par 5, the layup leaves 90 yards, and the green slopes back to front.",
    "Tight driving hole, 390 yards, out of bounds right.",
  ],
  "Environmental assessment": [
    "Before practice: note wind, lie, and temperature, then decide whether the club changes.",
    "Today's wind is one club stronger than yesterday.",
  ],
  "Course strategy mapping": [
    "Pick three holes from your home course and map them on paper before you play.",
    "Hole 3: tee target, layup or go, and the miss you will accept.",
  ],
  "Dispersion awareness": [
    "One club, 8 balls, and the real spread written down. No flag hunting.",
    "Name the miss you actually own with that club: left, right, short, or long.",
  ],
  "Miss management and recovery": [
    "The drive misses to the right, trees between you and the green. Hero shot or recovery?",
    "Poor lie in the rough, 140 yards, green firm. Write the safe shot.",
  ],
  "Golf rules and knowledge": [
    "Ball in a red penalty area, and you cannot play it as it lies.",
    "You may meet one rules situation in the next competition. Review it before you play.",
  ],
  "Driving accuracy and distance": [
    "Par 4, 410 yards, out of bounds right, fairway bunker left at 250.",
    "Hole 1 at your home course: tree right, open left. Name the fairway window.",
  ],
  "Fairway wood accuracy and distance": [
    "Par 5, 235 yards to the front, water short-right, wind left-to-right.",
    "Hole 14 at your home course: slight dogleg left, bunker short-right, pin back-left.",
  ],
  "Iron accuracy and distance": [
    "Range station: one iron, one 10-yard carry window, 10 balls.",
    "Name the stock carry for your 7-iron before tomorrow's session.",
  ],
  "Full swing and ball striking": [
    "Mirror or range: 10 slow grip set-ups, then 12 balls with one strike priority.",
    "Tomorrow's range session gets one strike priority, written tonight.",
  ],
  "Swing mechanics": [
    "One mechanical feel, 10 slow swings, then a mirror or video check.",
    "Write the one feel you will use in tomorrow's first 10 swings.",
  ],
  "Shot shaping": [
    "Range: call a draw or a fade, then hit five balls to a start line.",
    "After the shape set, return to the stock shot.",
  ],
  "Wedge distance control": [
    "Three wedge distances, 12 balls. Name the yardage you miss most.",
    "Write the carry for one wedge before the next short-game session.",
  ],
  "Short game and putting": [
    "Practice green: 9 chips and 10 short putts. No make/miss counter.",
    "Write the leave you want from the next chip, and the speed cue for short putts.",
  ],
  Scrambling: [
    "Six different recovery spots around the practice green. Play the high-percentage shot.",
    "Write the recovery shot that gets the ball close most often.",
  ],
  "Short game": [
    "Towel or circle on the practice green, 12 chips. Aim at the landing spot, not the hole.",
    "Write the leave you want below the hole.",
  ],
  "Putting strategy and lie control": [
    "Practice green: read three putts for speed first, then line.",
    "One putt, from both sides. Write the high side and the easier second putt.",
  ],
  "Putting speed control": [
    "Lag 10 putts from 30 to 40 feet to a three-foot circle.",
    "After the lags, write whether the misses finished short or long.",
  ],
  "Green reading": [
    "Practice green, 12-foot putt, falls a cup left-to-right.",
    "Hole 4 green at your home course, putt from above the hole.",
  ],
  "Scoring ability": [
    "Before a 9-hole practice round, write the first-tee target, the safe miss, and the closing routine.",
    "After the round, write the one decision that helped or hurt the score. No stat sheet.",
  ],
  "Multi-round performance": [
    "Two practice days in a row. Fuel, mobility, and tomorrow's first session need a plan.",
    "Write what must hold up tomorrow, and what faded today.",
  ],
  "Closing and winning": [
    "Last hole of the practice round, par 4, you need par. Pin tucked, bunker short.",
    "The last five practice reps decide the day. Use the closing routine.",
  ],
  "Tournament experience": [
    "Recall one competitive decision from a past event and the next action it taught.",
    "Write what you want the next event to teach, not the score you hope for.",
  ],
  "Competitive progression": [
    "Write one competitive goal and the practice that serves it.",
    "Put the next scored practice on the calendar.",
  ],
  Networking: [
    "You can send one useful note today to a coach, player, or contact.",
    "Name one person ahead of you and one specific question.",
  ],
  "Coaching and support team": [
    "Write this week's question for your coach before the next check-in.",
    "Name who is on the support team and one ask.",
  ],
  "Financial stability and management": [
    "Review this week's spending against the competition plan.",
    "Name the next money decision and the date you will make it.",
  ],
  Sponsorships: [
    "One sponsor note needs a result, an upcoming event, and one ask.",
    "List three brands that fit the story you actually live.",
  ],
  "Personal brand and marketing": [
    "Draft one public line about the work, then save it. Do not post it unless you choose to.",
    "Check that public profiles say the same thing.",
  ],
  "Business management": [
    "One admin task is blocking the week: a deadline, a calendar gap, or a receipt.",
    "Write the next deadline and where the paper lives.",
  ],
  "Equipment and training resources": [
    "Before practice, check grips, ball count, and clubs.",
    "Write what needs replacing, and when.",
  ],
  "Career planning": [
    "Write the next 90-day goal and the skill that most limits it.",
    "Put the next career action on the calendar.",
  ],
};

const CARD_SITUATIONS = {
  "Fairway wood accuracy and distance::start": [
    "Par 5, 235 yards to the front, water short-right, wind left-to-right. Which start line do you want with the wood, and why?",
    "Hole 14 at your home course: slight dogleg left, bunker short-right, pin back-left. Which start line keeps the wood in play?",
  ],
  "Fairway wood accuracy and distance::landing": [
    "Par 5 second shot, 228 yards, fairway narrows at 210. Where should the fairway wood land?",
    "Hole 6 at your home course: downhill lie, water left of the green. Name the landing area for the wood.",
  ],
  "Driving accuracy and distance::window": [
    "Par 4, 410 yards, out of bounds right, fairway bunker left at 250. Which fairway window do you aim at?",
    "Hole 1 at your home course: tree right, open left. Write the fairway window.",
  ],
  "Tournament preparation::open": [
    "Opening hole of the next event: par 4, 385 yards, wind into, pin front-right. Write the tee target, the safe miss, and the first routine.",
    "Hole 1 at your home course, written the night before a practice round. What is the opening plan?",
  ],
  "Green reading::start-line": [
    "Practice green, 12-foot putt, falls a cup left-to-right, medium speed. Where should the ball start?",
    "Hole 4 green at your home course, putt from above the hole. Write the start line.",
  ],
  "Golf rules and knowledge::drop": [
    "Ball in a red penalty area, unplayable as it lies. Write the drop procedure in order.",
    "Embedded ball in the fairway. Write the relief procedure in order.",
  ],
};

const CHOICE_SCENARIOS = {
  "Competitive development::scenario-compete": [
    { hole: "Practice match, last three holes, you are 1 up. Par 4, water right, pin tucked right.", choices: ["Fat left-center of the green", "Go at the pin", "Driver at the water"], answer: "Fat left-center of the green", explain: "Protecting the lead means the fat side, not the pin." },
    { hole: "You are 1 down on the practice nine. Par 5, bunker short of the green.", choices: ["Lay up to a full wedge", "Go for the green from 230", "Chip from the fairway rough"], answer: "Lay up to a full wedge", explain: "A full wedge still leaves a birdie putt without a penalty." },
  ],
  "Target selection::choose-target": [
    { hole: "Par 4 approach, pin tucked right, bunker short-right, fat of the green is left-center.", choices: ["Fat left-center of the green", "Go at the pin", "Aim at the bunker"], answer: "Fat left-center of the green", explain: "The fat side leaves the easiest next shot." },
    { hole: "Hole 11 at your home course: pin back-left, slope feeds balls off the right edge.", choices: ["Center of the green", "At the pin", "Short of the green on purpose"], answer: "Center of the green", explain: "The center holds the green when the pin side runs off." },
  ],
  "Club and shot selection::choose-club": [
    { hole: "Par 3, 155 yards, wind into, bunker short. The target is the center, not the flag.", choices: ["Take one more club and swing smooth", "Punch a hard 8-iron", "Aim at the flag over the bunker"], answer: "Take one more club and swing smooth", explain: "Into the wind, extra club and a smooth swing hold the green." },
    { hole: "Hole 5 at your home course: 140 yards, wind left-to-right, pin left. The target is already chosen.", choices: ["One more club, start it into the wind", "Stock club at the pin", "Punch a low shot at the flag"], answer: "One more club, start it into the wind", explain: "Club after target: cover the wind and start the ball on the safe side." },
  ],
  "Course management and golf IQ::choose-shot": [
    { hole: "Par 5, layup leaves 90 yards, green slopes back to front.", choices: ["Lay up to a full wedge", "Go for the green from 230", "Chip from the fairway rough"], answer: "Lay up to a full wedge", explain: "A full wedge from a known yardage beats a forced long shot." },
    { hole: "Tight driving hole, 390 yards, out of bounds right. A mid-iron is left from the left-center.", choices: ["Tee shot to the left-center", "Driver at the right edge", "Fairway wood aimed at the pin"], answer: "Tee shot to the left-center", explain: "The tee shot that leaves the easiest next shot is the scoring shot." },
  ],
  "Closing and winning::close-shot": [
    { hole: "Last hole of the practice round, par 4, you need par. Pin tucked, bunker short.", choices: ["Center of the green", "Go at the pin", "Driver through the dogleg"], answer: "Center of the green", explain: "Closing with par in hand means the center, then two putts." },
    { hole: "Hole 18 at your home course. Water short of the green, 150 yards.", choices: ["Club that clears the water to the center", "Low shot at the flag", "Lay up short of the water with no plan"], answer: "Club that clears the water to the center", explain: "The closing shot is the one that takes the penalty out of play." },
  ],
};

function pick(list, date) {
  if (!list?.length) return null;
  return list[Math.abs(dayIndex(date)) % list.length];
}

export function scenarioFor(title, formatId, date) {
  return pick(CARD_SITUATIONS[`${title}::${formatId}`] || ELEMENT_SITUATIONS[title], date) || "";
}

export function choiceScenarioFor(title, formatId, date) {
  return pick(CHOICE_SCENARIOS[`${title}::${formatId}`], date);
}

export function situationTitles() {
  return Object.keys(ELEMENT_SITUATIONS);
}
