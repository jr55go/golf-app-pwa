export const CENTRAL_GOAL = "Win multiple LPGA tournaments";

export const PILLARS = [
  {
    name: "Body",
    goals: ["Nutrition", "Hydration", "Recovery", "Mobility and flexibility", "Sleep", "Accountability", "Habits and character", "Consistency and humility"],
  },
  {
    name: "Self-belief",
    goals: ["Confidence", "Self-validation", "Commitment and trust", "Courage and acceptance", "Faith and gratitude", "Self-reflection", "Resilience", "Mental toughness"],
  },
  {
    name: "Emotional regulation",
    goals: ["Focus and present moment awareness", "Mental toughness", "Resilience", "Self-belief", "Accountability", "Consistency and humility", "Adaptability", "Courage and acceptance"],
  },
  {
    name: "Focus and present moment awareness",
    goals: ["Time management", "Practice quality", "Tournament preparation", "Tournament routines", "Competitive development", "Professional development", "Performance analysis", "Target accuracy"],
  },
  {
    name: "Risk and reward assessment",
    goals: ["Target selection", "Club and shot selection", "Course management and golf IQ", "Environmental assessment", "Course strategy mapping", "Dispersion awareness", "Miss management and recovery", "Golf rules and knowledge"],
  },
  {
    name: "Course strategy mapping",
    goals: ["Driving accuracy and distance", "Fairway wood accuracy and distance", "Iron accuracy and distance", "Full swing and ball striking", "Swing mechanics", "Shot shaping", "Wedge distance control", "Short game and putting"],
  },
  {
    name: "Miss management and recovery",
    goals: ["Scrambling", "Short game", "Putting strategy and lie control", "Putting speed control", "Green reading", "Scoring ability", "Multi-round performance", "Closing and winning"],
  },
  {
    name: "Professional development",
    goals: ["Tournament experience", "Competitive progression", "Networking", "Coaching and support team", "Financial stability and management", "Sponsorships", "Personal brand and marketing", "Business management", "Equipment and training resources", "Career planning"],
  },
];

const ACTIONS = {
  Nutrition: ["Plan today's meals around practice and recovery.", "Eat a balanced meal within an hour after training.", "Pack tomorrow's food before the evening."],
  Hydration: ["Drink water before the first practice block.", "Carry a bottle through the full session.", "Check urine color once and correct if needed."],
  Recovery: ["Do 10 quiet minutes of recovery after practice.", "Foam roll or stretch the areas that worked hardest.", "Log how the body feels before bed."],
  "Mobility and flexibility": ["Complete a 12-minute mobility circuit.", "Open hips and thoracic spine before swinging.", "Hold two end-range stretches for 45 seconds each."],
  Sleep: ["Set a fixed lights-out time tonight.", "Put the phone away 30 minutes before bed.", "Write tomorrow's first task before sleep."],
  Accountability: ["Name today's one non-negotiable and tell someone.", "Check off the plan before the day ends.", "Write what you did, not what you meant to do."],
  "Habits and character": ["Keep one small promise to yourself today.", "Leave the practice area better than you found it.", "Choose the harder honest rep over the easy one."],
  "Consistency and humility": ["Repeat yesterday's useful routine without adding noise.", "Ask what still needs work after a good shot.", "Finish the session on a basic, clean rep."],
  Confidence: ["Recall one shot you own and rehearse it.", "Use a confident pre-shot routine on five balls.", "Write one sentence of earned confidence."],
  "Self-validation": ["Credit the work, not only the result.", "Note one improvement that does not need applause.", "Stop seeking a second opinion after a solid decision."],
  "Commitment and trust": ["Commit to the chosen target before the swing.", "Trust the routine even if the last shot missed.", "Finish the planned block without renegotiating it."],
  "Courage and acceptance": ["Hit the shot you have been avoiding, once, with intent.", "Accept a miss without rewriting the plan mid-round.", "Name the fear, then take the next committed action."],
  "Faith and gratitude": ["Write three things that support today's work.", "Take one quiet minute before practice starts.", "Thank the process after the session, win or miss."],
  "Self-reflection": ["Answer: what did I learn in the last session?", "Name one pattern to keep and one to change.", "Write the day in five honest lines."],
  Resilience: ["After a miss, reset with the same routine.", "Do the next rep before judging the last one.", "Finish the block even if the start was messy."],
  "Mental toughness": ["Stay with the plan for the full practice window.", "Use one reset breath after every miss.", "Complete a pressure set: five balls, one target."],
  "Focus and present moment awareness": ["Play five shots with attention only on the next one.", "Put the phone away for the whole practice block.", "Name what you see, then swing."],
  "Time management": ["Block today's practice and recovery times.", "Start the first session within 10 minutes of the plan.", "Cut one low-value task from the day."],
  "Practice quality": ["Pick one skill and give it 25 focused minutes.", "Track makes, not just balls hit.", "End with a scored challenge, not random swings."],
  "Tournament preparation": ["Review the week's tournament checklist.", "Pack or list what competition day requires.", "Rehearse the opening-hole routine."],
  "Tournament routines": ["Walk through the full pre-shot routine five times.", "Practice the between-shot walk and reset.", "Rehearse the first tee routine once, slowly."],
  "Competitive development": ["Play a scored nine-shot or up-and-down game.", "Add a consequence to the last three reps.", "Record the score and one competitive note."],
  "Professional development": ["Spend 20 minutes on one career skill.", "Review one professional standard you want to meet.", "Write the next professional step and its date."],
  "Performance analysis": ["Review yesterday's misses by pattern.", "Pick one stat to watch in the next session.", "Write what the numbers say, then what to train."],
  "Target accuracy": ["Hit 10 balls to a specific landing spot.", "Call the target out loud before each swing.", "Score how many finished inside the window."],
  "Target selection": ["Choose the fat side of three imagined greens.", "Reject one sucker pin and name the safer target.", "Write the target before naming the club."],
  "Club and shot selection": ["For three holes, pick club after the target is clear.", "Name the shot shape before choosing the club.", "Practice the stock shot you would actually play."],
  "Course management and golf IQ": ["Play one hole backward from the green.", "Choose the miss that leaves the easiest next shot.", "Write the smart play for a tight driving hole."],
  "Environmental assessment": ["Check wind, lie, and temperature before practice.", "Hit three shots accounting for today's wind.", "Note how conditions change club choice."],
  "Course strategy mapping": ["Sketch a plan for one hole: tee, layup, target.", "Mark the safe miss on that hole.", "Decide the scoring club before you get there."],
  "Dispersion awareness": ["Hit 8 balls and note the real spread.", "Aim for the center of your pattern, not the flag.", "Write the miss you actually own with one club."],
  "Miss management and recovery": ["Practice the shot you hit when the drive misses.", "Leave yourself an uphill putt on purpose.", "Recover from a poor lie without forcing a hero shot."],
  "Golf rules and knowledge": ["Review one rule you might meet in competition.", "Answer a rules question before checking the answer.", "Write the correct drop procedure for one situation."],
  "Driving accuracy and distance": ["Hit 8 drives to a fairway window.", "Track fairways, not only longest drive.", "Finish with one committed tee shot routine."],
  "Fairway wood accuracy and distance": ["Hit 8 fairway woods to a landing area.", "Note start line and curve.", "Choose the wood only when the lie supports it."],
  "Iron accuracy and distance": ["Hit 10 irons to a yardage window.", "Record carry, not hope.", "Change targets every two balls."],
  "Full swing and ball striking": ["Hit 12 balls with one strike priority.", "Use foot spray or a strike mark if available.", "Stop the set when contact quality drops."],
  "Swing mechanics": ["Rehearse one mechanical feel for 10 slow swings.", "Film or mirror-check one position.", "Blend the feel into five normal swings."],
  "Shot shaping": ["Hit five draws or fades to a start line.", "Call the shape before the swing.", "Return to the stock shot after the set."],
  "Wedge distance control": ["Hit 12 wedges to three distances.", "Score proximity, not effort.", "Finish with the yardage you miss most."],
  "Short game and putting": ["Play 9 up-and-downs from different lies.", "Finish with 10 putts inside 6 feet.", "Record makes and the miss pattern."],
  Scrambling: ["Get up and down from 6 different spots.", "Choose the high-percentage recovery shot.", "Count saves out of attempts."],
  "Short game": ["Play 12 chips to a towel or circle.", "Vary lie and landing spot.", "Leave the ball below the hole when you can."],
  "Putting strategy and lie control": ["Read three putts for speed first, then line.", "Lag 8 putts to a three-foot circle.", "Choose the side that leaves the easier second putt."],
  "Putting speed control": ["Lag 10 putts from 30 to 40 feet.", "Finish every putt inside tap-in range.", "Note whether misses were short or long."],
  "Green reading": ["Read three putts from both sides.", "Mark the high side and the fall line.", "Commit to the read before stepping in."],
  "Scoring ability": ["Play a scored short loop or practice nine.", "Track greens, up-and-downs, and three-putts.", "Write the shot that cost or saved the score."],
  "Multi-round performance": ["Plan recovery between two practice days.", "Repeat the same scoring test tomorrow.", "Note what held up and what faded."],
  "Closing and winning": ["Play the last five reps as if they decide the round.", "Use the full routine when the score is tight.", "Write how you want to feel on the last hole."],
  "Tournament experience": ["Review one past competitive lesson.", "Rehearse a first-tee feeling once.", "Write what you want the next event to teach."],
  "Competitive progression": ["Compare this week's scores with last week's.", "Pick the next competitive step.", "Schedule the next scored test."],
  Networking: ["Send one useful note to a coach, player, or contact.", "Ask one specific question of someone ahead of you.", "Follow up on a conversation you left open."],
  "Coaching and support team": ["Write this week's question for your coach.", "Share one honest practice note with your team.", "Confirm the next session or check-in."],
  "Financial stability and management": ["Review this week's spending against the plan.", "Move one amount toward the competition fund.", "Write the next money decision and its date."],
  Sponsorships: ["Update one line of the sponsorship one-pager.", "List three brands that fit the competitive story.", "Note one relationship to nurture this month."],
  "Personal brand and marketing": ["Write one honest post or caption draft.", "Collect one photo or result worth keeping.", "Check that public profiles say the same thing."],
  "Business management": ["Clear one admin task that supports the career.", "Update the weekly calendar and obligations.", "File one receipt, contract, or note."],
  "Equipment and training resources": ["Check grips, balls, and clubs before practice.", "Note any equipment issue before it costs a round.", "List the next training resource you actually need."],
  "Career planning": ["Write the next 90-day competitive goal.", "Name the skill that most limits that goal.", "Put the next career action on the calendar."],
};

export function actionsFor(goal) {
  return ACTIONS[goal] || [`Spend focused time on ${goal}.`, `Write one note about ${goal}.`, `Choose one concrete rep for ${goal}.`];
}

export function isCuriosity(goal) {
  return /environmental assessment|performance analysis/i.test(goal || "");
}

export function kindFor(goal, index) {
  const text = goal.toLowerCase();
  if (isCuriosity(goal)) return "science";
  if (/rule|knowledge|iq|financial|business|career|sponsor|brand/.test(text)) return index % 2 ? "trivia" : "reflection";
  if (/focus|target|strategy|selection|reading|tough|competitive|closing/.test(text)) return "chess";
  if (/nutrition|sleep|recovery|mobility|hydration|body|course|green|swing|wedge|putt|driv|iron|short/.test(text)) return index % 3 === 0 ? "image" : "challenge";
  if (/confidence|belief|faith|gratitude|resilien|courage|commit/.test(text)) return index % 2 ? "music" : "reflection";
  if (/professional|tournament|network|coach|equipment/.test(text)) return index % 2 ? "trivia" : "reflection";
  const cycle = ["reflection", "challenge", "music", "trivia", "image", "chess"];
  return cycle[index % cycle.length];
}
