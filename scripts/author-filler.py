#!/usr/bin/env python3
"""Write content/filler.json: authored golf filler, no outside APIs."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
items = []


def add(kind, title, body, extra=None):
    row = {
        "id": f"f{len(items) + 1:03d}",
        "kind": kind,
        "title": title,
        "body": body,
        "source": "Keep",
    }
    if extra:
        row.update(extra)
    items.append(row)


trivia = [
    ("How many clubs may a player carry?", "14"),
    ("What is the diameter of the hole?", "4.25 inches"),
    ("A lost ball costs how many penalty strokes?", "1"),
    ("Which club is used on the putting green?", "Putter"),
    ("How long may you search before a ball is lost?", "3 minutes"),
    ("A drop is usually made from what height?", "Knee height"),
    ("Wrong ball in stroke play costs?", "2 strokes"),
    ("May most loose impediments be moved?", "Yes"),
    ("What is a bunker filled with?", "Sand"),
    ("Can the flagstick stay in while putting?", "Yes"),
    ("What does GIR mean?", "Green in regulation"),
    ("What is a three-putt?", "Three putts on one green"),
    ("What is an up-and-down?", "Holing out in two from off the green"),
    ("What is a tap-in?", "A very short remaining putt"),
    ("What does lag putting prioritize?", "Leaving a short next putt"),
    ("What is the fat side of a green?", "The larger safer landing area"),
    ("What should be chosen before the club?", "The target"),
    ("What does dispersion mean?", "The real spread of your shots"),
    ("What is a stock shot?", "Your most reliable shape and flight"),
    ("What is a provisional ball for?", "When the original may be lost or out of bounds"),
    ("LPGA stroke-play events are decided by?", "Total strokes"),
    ("A playoff happens when?", "Players tie after the final round"),
    ("Driving accuracy measures?", "Fairways hit"),
    ("Scrambling measures?", "Up-and-downs after missing a green"),
    ("A cut often happens after?", "36 holes"),
    ("Q-Series is used to?", "Earn LPGA status"),
    ("Putts per round measures?", "Putting"),
    ("The player leading after 54 holes?", "Plays in the final group"),
    ("Into the wind you often need?", "More club"),
    ("A smart miss leaves?", "The easiest next shot"),
    ("Playing backward means?", "Planning from the green to the tee"),
    ("Aim at the center of?", "Your shot pattern"),
    ("From a poor lie, play?", "The high-percentage shot"),
    ("Green reading starts with?", "Speed and slope"),
    ("A birdie is?", "One under par on a hole"),
    ("An eagle is?", "Two under par on a hole"),
    ("A bogey is?", "One over par on a hole"),
    ("Stroke play scores?", "Total strokes"),
    ("Match play scores?", "Holes won"),
    ("A halved hole is?", "Tied"),
    ("The fairway is?", "Closely mown ground between tee and green"),
    ("The rough is?", "Longer grass beside the fairway"),
    ("A mulligan in competition is?", "Not allowed"),
    ("Par on a hole is?", "The expected score"),
    ("White stakes mark?", "Out of bounds"),
    ("A caddie may give advice?", "Yes, during the round"),
    ("The hole is complete when?", "The ball is holed"),
    ("Preferred lies apply only when?", "The committee posts that local rule"),
    ("More than 14 clubs at the start brings?", "Penalty strokes"),
    ("A ball marked on the green should be?", "Replaced on the same spot"),
]
for question, answer in trivia:
    add("trivia", question, answer, {"answer": answer, "reveal": True, "choices": [answer, "A different ruling", "It depends on the pin"]})

legends = [
    ("Patty Berg", "A founding LPGA player who helped organize the tour in 1950."),
    ("Louise Suggs", "An early LPGA star known for ball-striking and competitive longevity."),
    ("Mickey Wright", "Won 13 majors and is still cited for a model swing."),
    ("Kathy Whitworth", "Finished with 88 LPGA wins, a mark that stood for decades."),
    ("Nancy Lopez", "Won five times in 1978 and changed the tour's visibility."),
    ("Annika Sorenstam", "Won 10 majors and shot 59 at the 2001 Standard Register Ping."),
    ("Karrie Webb", "A Hall of Fame champion with wins across multiple decades."),
    ("Lorena Ochoa", "Reached world No. 1 and won two majors."),
    ("Se Ri Pak", "Her 1998 season opened a new wave of LPGA winners."),
    ("Juli Inkster", "Won majors in three different decades."),
    ("Beth Daniel", "Won the 1990 LPGA Championship and later captained."),
    ("Betsy King", "Won six majors and later became a Solheim Cup captain."),
    ("Pat Bradley", "Completed the career Grand Slam in 1986."),
    ("Babe Zaharias", "A founding LPGA figure and multi-sport champion."),
    ("Carol Mann", "Won the 1965 U.S. Women's Open and later led the LPGA."),
    ("Mickey Wright's 13", "Wright's 13 majors stood as the LPGA standard for years."),
    ("Lopez streak", "Lopez won five straight starts during her 1978 rookie season."),
    ("Sorenstam 59", "A 59 remains one of the rarest scoring rounds in LPGA history."),
    ("Whitworth longevity", "Whitworth's win total came from years of steady contention, not one season."),
    ("Inkster decades", "Winning majors in three decades is a test of lasting competitive skill."),
    ("Solheim Cup", "The Solheim Cup is the team event between LPGA and European players."),
    ("Major week", "Major weeks reward patience and a clear miss plan."),
    ("Sunday finish", "Closing a tournament uses the same routine as the first hole."),
    ("Rookie scoring", "A strong rookie year usually comes from scoring, not just distance."),
    ("Tour longevity", "Players who last protect sleep, practice quality, and decisions."),
    ("Hall of Fame path", "LPGA Hall of Fame cases rest on wins, majors, and sustained play."),
    ("Dinah Shore era", "The Nabisco Dinah Shore became a landmark LPGA major week."),
    ("Kraft Nabisco", "The event later known as the ANA Inspiration kept the desert major tradition."),
    ("Women's Open", "The U.S. Women's Open is one of the LPGA's major championships."),
    ("Evian", "The Evian Championship is a modern LPGA major."),
]
for title, body in legends:
    add("legend", title, body)

rules = [
    ("Ball moved by wind", "If wind moves a ball at rest after you have addressed it, the ball is usually replaced."),
    ("Embedded ball", "An embedded ball in the general area may get free relief when the rules conditions are met."),
    ("Wrong green", "Standing on a wrong green is not allowed. Free relief is required."),
    ("Animal hole", "A hole made by a burrowing animal can be an abnormal course condition."),
    ("Loose impediment in a bunker", "You may remove a loose impediment from a bunker. The lie rules still apply."),
    ("Double hit", "If the club hits the ball twice in one stroke, it usually counts as one stroke."),
    ("Ball overhanging the hole", "A short wait is allowed to see whether the ball falls in."),
    ("Caddie advice", "A caddie may give advice during the round."),
    ("Practice swing in a bunker", "Do not ground the club in a bunker while the ball is still there."),
    ("Preferred lies", "Preferred lies apply only when the committee posts that local rule."),
    ("Out of bounds", "A white stake marks the course boundary."),
    ("Red stakes", "Red stakes mark a penalty area with extra relief options."),
    ("Yellow stakes", "Yellow stakes mark a penalty area with more limited relief."),
    ("Ball moved on the green", "If you accidentally move your ball on the green, replace it."),
    ("Identifying a ball", "You may lift to identify a ball after announcing it, then replace it."),
    ("Stroke and distance", "Add a penalty stroke and play again from the previous spot."),
    ("Unplayable ball", "Relief options include stroke and distance, back-on-the-line, and lateral relief."),
    ("Penalty area", "You may play a ball in a penalty area as it lies, with no penalty."),
    ("Provisional ball", "If the original ball is found in bounds, the provisional is abandoned."),
    ("Maximum clubs", "Starting with more than 14 clubs brings penalty strokes."),
    ("Spectator moves a ball", "If a spectator moves your ball, it is usually replaced."),
    ("Ball at rest moves", "A ball at rest that moves for no clear reason is often replaced."),
    ("Mark before lifting", "Mark the ball before lifting it on the putting green."),
    ("Teeing area", "The tee shot starts from inside the teeing area."),
    ("Hole complete", "A hole is complete when the ball is holed."),
    ("Wrong ball", "Playing a wrong ball in stroke play brings a penalty, then the correct ball must be played."),
    ("Ball in motion deflected", "If a ball in motion is deflected by you or your equipment, a penalty can apply."),
    ("Drop in the relief area", "A drop is made in the relief area, and the ball must come to rest there."),
    ("Nearest point of relief", "Free relief from an abnormal condition uses the nearest point of complete relief."),
    ("Flagstick attended", "You may have the flagstick attended, removed, or left in while putting."),
]
for title, body in rules:
    add("rules", title, body)

architecture = [
    ("Redan hole", "A redan green is angled and often falls away, rewarding a shaped approach."),
    ("Cape hole", "A cape hole asks you to carry a hazard toward a green that juts toward the tee."),
    ("Punchbowl green", "A punchbowl green gathers shots toward the center."),
    ("Plateau green", "A plateau green sits above the surrounds and sheds poorly struck shots."),
    ("Forced carry", "A forced carry over water or waste changes the risk of the tee shot."),
    ("Dogleg", "A dogleg rewards a tee shot that opens the best angle, not just the longest one."),
    ("False front", "A false front rejects shots that land short and roll back."),
    ("Run-off", "A run-off area sends a shot that lands hot away from the hole."),
    ("Alister Mackenzie", "Mackenzie designed courses that use natural ground and wide playing angles."),
    ("Donald Ross", "Ross greens often sit on plateaus with closely mown surrounds."),
    ("Pete Dye", "Dye courses often use pot bunkers and bold carries."),
    ("A. W. Tillinghast", "Tillinghast holes often demand a precise angle into the green."),
    ("Links golf", "Links courses are firm, windy, and reward a running game."),
    ("Parkland", "Parkland courses are tree-lined and usually softer underfoot."),
    ("Waste area", "A waste area is not always a bunker, so the club may be grounded."),
    ("Pot bunker", "A pot bunker is small, deep, and often a full-shot escape."),
    ("Fairway bunker", "A fairway bunker asks for enough club to clear the lip."),
    ("Collection area", "A collection area gathers balls below a green."),
    ("Punchbowl approach", "Landing short of a punchbowl can feed the ball toward the hole."),
    ("Redan tee shot", "On a redan, the ideal tee shot often starts away from the green and curves in."),
    ("Island green", "An island green is surrounded by water and asks for a committed carry."),
    ("Split fairway", "A split fairway offers two routes with different angles."),
    ("Plateau miss", "Missing a plateau green short often leaves a delicate pitch."),
    ("Cape risk", "The safe cape line is the one that still leaves a full shot."),
    ("Punchbowl surround", "Short grass around a punchbowl can feed a shot back toward the hole."),
    ("Bierman carry", "A long carry over a hazard asks for a committed club, not a hopeful swing."),
    ("Hogsback fairway", "A hogsback fairway sheds shots to either side."),
    ("Valley green", "A green in a valley can gather shots that land short."),
    ("Thumbprint green", "A thumbprint green has a small central hollow that holds a well-struck shot."),
    (" redan miss", "Missing a redan on the high side often leaves a long, sloping putt."),
]
for title, body in architecture:
    add("architecture", title.strip().title() if title.startswith(" ") else title, body)

physics = [
    ("Backspin", "Grooves and a descending strike create backspin that helps a wedge stop."),
    ("Launch angle", "A higher launch with enough spin holds a green. Too much spin balloons into wind."),
    ("Smash factor", "Smash factor is ball speed divided by clubhead speed."),
    ("Clubhead speed", "More clubhead speed raises distance only if strike quality holds."),
    ("Angle of attack", "Irons usually strike down. A driver often strikes slightly up."),
    ("Gear effect", "Off-center hits can curve the ball because of gear effect."),
    ("Dimples", "Dimples reduce drag and help the ball fly farther than a smooth sphere."),
    ("Groove wear", "Worn grooves reduce spin, especially from rough."),
    ("Ball compression", "Compression affects feel and, with speed, launch and spin."),
    ("Loft", "More loft launches the ball higher and usually adds spin."),
    ("Lie angle", "Lie angle affects start direction, especially on short irons."),
    ("Shaft flex", "Shaft flex changes feel and timing more than raw distance for most players."),
    ("Center strike", "A center strike transfers energy more efficiently than a toe or heel strike."),
    ("Rough flyer", "Grass between the face and the ball can reduce spin and send a flyer."),
    ("Wet face", "Water on the face can cut spin and change distance."),
    ("Altitude", "Thinner air at altitude usually adds carry."),
    ("Temperature", "Cold air is denser, so the ball usually flies shorter."),
    ("Humidity", "Humidity has a smaller effect than temperature and altitude."),
    ("Rollout", "Firm fairways add rollout after the ball lands."),
    ("Spin loft", "Spin loft is the gap between dynamic loft and angle of attack."),
    ("Wind layers", "Wind at ball height can differ from wind at ground level."),
    ("Sidehill lie", "A sidehill lie changes start direction and balance."),
    ("Uphill lie", "An uphill lie adds loft and usually reduces roll."),
    ("Downhill lie", "A downhill lie reduces loft and can add roll."),
    ("Flyer lie", "A flyer comes out hot with less spin."),
    ("Groove direction", "Grooves are cut to grab the ball and start spin."),
    ("Toe strike", "A toe strike on a driver often starts left and curves for a right-handed player."),
    ("Heel strike", "A heel strike often loses speed and can start the ball offline."),
    ("Low point", "Iron contact is cleaner when the low point is just after the ball."),
    ("Descent angle", "A steeper descent helps a wedge hold a firm green."),
]
for title, body in physics:
    add("physics", title, body)

habits = [
    ("Pre-shot routine", "Tour players use the same routine length so the swing starts the same way under pressure."),
    ("Target first", "They pick a specific target before naming the club."),
    ("One swing thought", "Most keep one simple cue, not a list of mechanics."),
    ("Walk pace", "A steady walk between shots keeps tempo and heart rate even."),
    ("Miss plan", "They decide the acceptable miss before the swing."),
    ("Warm-up order", "Many start with wedges and finish with the club they will hit first."),
    ("Green reading", "They read speed first, then line."),
    ("Acceptance", "After a miss they reset. They do not rewrite the whole plan."),
    ("Practice scoring", "They score practice blocks instead of only counting balls."),
    ("Hydration", "They drink on a schedule, not only when thirsty."),
    ("Yardage book", "They use actual numbers, not hoped-for carries."),
    ("Wind check", "They recheck wind on exposed holes."),
    ("Lag practice", "They practice leaving long putts inside tap-in range."),
    ("Bunker routine", "They rehearse the splash before stepping in."),
    ("First tee", "They treat the first tee like any other shot, with the full routine."),
    ("Between rounds", "They recover with food, fluid, and sleep, not extra range balls."),
    ("Caddie talk", "They ask for a number and a wind, then make the decision."),
    ("Commit", "Once the club is chosen, they commit to that shot."),
    ("Short memory", "They judge the process of the last shot, then move on."),
    ("Closing routine", "On the last holes they keep the same routine, not a faster one."),
    ("One-ball practice", "Tournament practice uses one ball and a full routine."),
    ("Honest scorecard", "They write the real score, then the lesson."),
    ("Scored finish", "They end practice with a scored set, not random swings."),
    ("Breakfast timing", "They eat early enough that the first tee is not rushed."),
    ("Phone away", "Phones stay away during the practice block."),
    ("Same ball mark", "They mark the ball the same way so the line stays consistent."),
    ("Club cover habit", "They cover and uncover clubs the same way to keep the bag quiet."),
    ("Practice window", "They protect a start time instead of waiting for a perfect mood."),
    ("One decision", "They make the club decision before the rehearsal swing."),
    ("Walk-off", "After a poor shot they walk to the ball before judging the round."),
]
for title, body in habits:
    add("habit", title, body)

polls = [
    ("Par 3, 155 yards, wind into.", ["7-iron", "6-iron", "8-iron"], "6-iron", "Into the wind, take the extra club and swing smooth."),
    ("Par 4, water right, pin tucked right.", ["Driver at the water", "Fairway wood to the fat side", "Go at the pin"], "Fairway wood to the fat side", "The fat side leaves the easier next shot."),
    ("Greenside bunker, hole 8 yards on.", ["Lob it high", "Standard splash", "Putt from the sand"], "Standard splash", "A standard splash is the high-percentage bunker shot."),
    ("Long lag, 40 feet, downhill.", ["Blast it to the hole", "Die it to tap-in range", "Putt past for a comeback"], "Die it to tap-in range", "Speed first. Leave the next putt short and simple."),
    ("Tight lie, short-sided.", ["Flop shot", "Bump and run", "Full wedge"], "Bump and run", "If the lie is tight, a lower shot is usually safer."),
    ("Par 5, 230 to a back pin.", ["Go for it", "Lay up to a full wedge", "Punch a hybrid sideways"], "Lay up to a full wedge", "A known wedge yardage beats a forced long shot."),
    ("Tee shot, out of bounds left.", ["Aim at the left edge", "Aim center-right", "Driver as hard as possible"], "Aim center-right", "Take the penalty side out of play."),
    ("Wet rough, 40 yards.", ["Hard sand wedge", "Soft lob", "Putter"], "Hard sand wedge", "Wet rough grabs the club. A firmer strike gets the ball out."),
    ("Downhill putt, 8 feet.", ["Firm", "Die it at the front edge", "Lag past"], "Die it at the front edge", "Downhill, die the ball so a miss stays close."),
    ("Into the grain chip.", ["Soft hands", "Firm strike", "Putt"], "Firm strike", "Into the grain, the ball comes out slower, so strike it firmly."),
    ("Uphill lie, 140 yards.", ["Same club", "One more club", "One less club"], "One more club", "Uphill adds effective yardage."),
    ("Downhill putt, fast green.", ["Firm", "Soft", "Lag well past"], "Soft", "A fast downhill putt needs soft speed."),
    ("Short-sided chip, tight lie.", ["Flop", "Bump", "Full lob"], "Bump", "A tight lie favors a lower, simpler shot."),
    ("Par 3 over water, swirling wind.", ["Hero line", "Center green", "Lay up short of water"], "Center green", "Center green is the scoring miss."),
    ("Fairway bunker, 170 to the green.", ["Go for the green", "Advance to a full wedge", "Chip sideways"], "Advance to a full wedge", "Get back in play to a known number."),
    ("Pin tucked behind a bunker, 120 yards.", ["At the pin", "Center green", "Short of the bunker"], "Center green", "The tucked pin makes the short side the costly miss."),
    ("Firm green, 90 yards, pin front.", ["Full lob", "Landing short and releasing", "Punch low"], "Landing short and releasing", "On a firm green, land it short of a front pin and let it release."),
    ("Tree trouble, 150 to the green.", ["Punch out sideways", "Hook under the branches", "Full swing through the gap"], "Punch out sideways", "Get back in play. A hero shot through trees is the costly miss."),
    ("Uphill chip, grain with you.", ["Soft hands", "Firm strike", "Putt from off the green"], "Soft hands", "Uphill with the grain, the ball releases. Soft hands keep it close."),
    ("Long par 4, wind behind.", ["Driver no matter what", "Club that finds the fairway", "Lay up to a wedge always"], "Club that finds the fairway", "Downwind, the fairway still matters more than one extra club."),
]
for title, choices, answer, explain in polls:
    add("poll", title, explain, {"choices": choices, "answer": answer, "reveal": True})

spotify = json.loads((ROOT / "content/spotify.json").read_text())
for episode in (spotify.get("episodes") or {}).values():
    add(
        "podcast",
        episode.get("title") or "Golf podcast",
        episode.get("show") or "Spotify",
        {
            "uri": episode.get("uri"),
            "url": episode.get("url"),
            "artwork": episode.get("artwork"),
            "show": episode.get("show"),
            "source": "Spotify",
        },
    )

# Extra authored items so a long scroll day still has unused filler inside the 14-day window.
extras = [
    ("trivia", "A sand save is?", "Getting up and down from a bunker"),
    ("trivia", "A greenie is?", "Hitting the green on a par 3"),
    ("trivia", "A stinger is?", "A low, boring iron or wood shot"),
    ("trivia", "A bump and run is?", "A low chip that lands and releases"),
    ("trivia", "A flop shot is?", "A high, soft shot over a short distance"),
    ("legend", "Wright and Whitworth", "Wright and Whitworth defined two different eras of LPGA winning."),
    ("legend", "Lopez and Pak", "Lopez and Pak each expanded who the LPGA audience included."),
    ("rules", "Ball moved by natural forces", "Wind, water, and gravity can be natural forces. The ruling depends on whether the ball was at rest and whether it was addressed."),
    ("rules", "Immovable obstruction", "A cart path or sprinkler head can give free relief when it interferes with stance or swing."),
    ("architecture", " redan green", "A redan green asks the player to use the slope instead of flying the ball straight at the hole."),
    ("architecture", "Cape carry line", "The aggressive cape line only pays when the carry is inside the player's real dispersion."),
    ("physics", "Launch monitor numbers", "Ball speed, launch, and spin explain a shot better than the club name alone."),
    ("physics", "Strike location", "Where the ball meets the face changes both speed and start line."),
    ("habit", "Same pre-round meal", "A repeated pre-round meal removes one more decision from tournament morning."),
    ("habit", "Yardage before the swing", "Confirm the number, then start the routine."),
    ("poll", "Downwind par 3, 160 yards.", "One less club", "Downwind, take less club and a controlled swing."),
]
for row in extras:
    if row[0] == "poll":
        add("poll", row[1], "Take the percentage play.", {"choices": ["More club", "One less club", "Same club, harder swing"], "answer": row[2], "reveal": True})
    elif row[0] == "trivia":
        add("trivia", row[1], row[2], {"answer": row[2], "reveal": True, "choices": [row[2], "A different ruling", "It depends on the pin"]})
    else:
        add(row[0], row[1].strip().title() if row[1].startswith(" ") else row[1], row[2])

assert len(items) >= 200, len(items)
ids = [row["id"] for row in items]
assert len(ids) == len(set(ids))
(ROOT / "content/filler.json").write_text(json.dumps({"items": items}, indent=2) + "\n")
print(f"wrote {len(items)} filler items")
