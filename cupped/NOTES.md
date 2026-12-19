# CUPPED: project notes

Live (once pushed): https://voice-key.github.io/face-wall/cupped/
Options: `?debug` (live numbers: fps, die size, cup radius, speeds, clacks, odds, what it has learned).

## The game
- Camera looks straight down at the table (rear camera). It scans the empty table first.
- It shows how to place the die (top face + which number faces the top of the phone), reads the pips to check, then you cover it with a cup.
- You slide the cup around; it tracks the cup and simulates the die inside. Stop and let go → it runs the physics, shows odds for 1–6 and its guess.
- Lift the cup: it reads the die, scores the round, and learns from it. One-time question about the die's layout (mirror-image dice exist).
- Settings: exact setup (on), listen for clacks (experimental, off), die size, die layout, switch camera, rescan table, reset learning.

## How it works
- `die.js`: 24 orientations {top, north, east}, rolls, quarter-spins, handedness.
- `see.js`: empty-table model in YCC; foreground = colour (as a share of brightness, so shadows don't count) or brightness change, with auto-exposure correction. Die = small solid blob; pips read from a full-res crop (die found against the crop's border colour, holes filled, dark/bright spots counted). Cup = solid disc with the arm leaving on one side (box fill minus ring), refined by fitting the rim along 64 rays.
- Frame timing uses requestVideoFrameCallback: a live video's currentTime moves every screen refresh, which doubled speeds on duplicate frames.
- `physics.js`: die slides inside the cup (friction μ=0.35, restitution 0.25), wall hits recorded with speed, push direction and whether it was a shove (wall into a resting die) or a slam (die into the wall). Hits become 0–3 quarter-rolls by speed vs. a tipping speed; glancing hits spin it. Five possible start spots under the cup are averaged.
- Learning: 360 physics settings (tipping speed, tips toward/away/any, spin, how much shoves tip, camera tilt). After each round, settings are reweighted by how well they predicted the real result (Bayesian). Saved in localStorage on the device.

## Tests (2026-12-19)
- `node cupped/test/physics.test.mjs`: die maths (both handednesses); gentle slides keep the top 99%; slam spreads odds; violent shaking → best guess 17% (honest); learning recovers a hidden tipping speed (~34 vs 32 cm/s) and direction, and the shove-vs-slam behaviour; prediction ~80 ms.
- `node cupped/test/vision.test.mjs`: pip reading 431/432 over 6 table colours, die sizes 34–76 px, rotation, light, blur, noise; black die with white pips 6/6; ≥ 26 px dice reliable. Cup found and tracked on wood/grey/beige with an arm, shadow and exposure drift, worst error 0.06 die widths at 18 die widths/s.
- Headless Chrome with rendered top-down videos through the real page: gentle round → guessed 5 at 99.6%, read 5 after the lift, scored. Slam round (die tips) → it guessed wrong at first, learned, and by round 4 called it (odds on the real face 3% → 38%). Phone portrait layout, X-ray and settings checked.
- Not testable here: real cups, dice, lighting, how real dice tip. That's what the learning is for; tune from `?debug`.

## Fix round 1 (2026-12-19, after the first real top-down test)
Reported: scan wouldn't finish top-down; it looked at everything but the die; covering only worked at an angle.
- Scan: steadiness now compares 8x8 block averages with exposure correction (camera grain no longer counts as motion); "Scan now" button after 3 s; "your phone is moving" hint.
- Phone lying flat can flip portrait/landscape (turns the camera feed): detected → automatic rescan + "turn on rotation lock" tip.
- Table model keeps per-pixel noise; a pixel only counts as "not table" if it differs from the table at its spot and all 8 neighbours (wobble), after a whole-frame shift search (bumps).
- Table model updates itself: things that stop moving (a cup set aside, the spot a die used to be) fold into the table; the die is protected.
- Die = only a blob whose pips read, and whose pips are point-symmetric about the die's centre (rejects fingers/cup edges). Up to 4 candidates checked per frame.
- Cup found and tracked by its rim (outline pixels vote for the centre), so a hand on top that matches the table colour doesn't matter.
- `?debug` tints what the camera counts as "not table" and shows motion/noise/shift.
- Tests: `cupped/test/stress.test.mjs` (grain σ8, wobble, bumps, ghost die, skin-tone hand on red/white cups on wood/beige) all pass; hard-case video through the real page called 5 at 99.6%.

## Fix round 2 (2026-12-19): "worked once, now it scans everything but my high-contrast die"
Causes found: (1) shiny dice: glare spots looked like extra pips, failing the symmetry check; (2) the self-updating table absorbed the die itself after 2.5 s of not reading it; (3) the bottom panel swallowed taps over the lower screen.
- Tap your die once: it reads it there and saves its colour (Settings > Your die > Forget). From then on it's found by colour every round, even if it was on the table during the scan.
- Pip reading tries dark-on-light and light-on-dark, and picks the subset of spots that forms a real face (drops up to 2 glare spots; uneven pip sizes and spots tinted toward the die colour count as glare). A "double" (two blurred pips) needs a matching double opposite it.
- Unsure reads (dropped spots, uneven sizes, polarities disagree) ask "Is it a N?" instead of scoring. Result screen has "Wrong number?" which restores score + learning and re-scores.
- Die-shaped things are never folded into the table; no automatic rescan on big changes (a "Rescan table" button appears instead). Rotation change still rescans.
- Panel/HUD let taps through to the camera view except on buttons.
- Tests: `cupped/test/color.test.mjs`: 7 die colours × 5 tables: matte 97.1% right, 0 confidently wrong; harsh glare on every die: 0/210 confidently wrong (flagged instead). Tap flow with a red die that was in the scan: picked, read, round called; round 2 found by colour without a tap; glare reveal → "Is it a …?"; fix-it restores score.
