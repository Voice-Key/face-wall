# PALMED: project notes

Live: https://voice-key.github.io/face-wall/palmed/
Options: `?debug` (live numbers: fps, openness, palm scores, belief log), `?cpu` (skip the GPU model path).

## The game
- Put a colourful item on one open palm, both hands up. The camera spots which palm has it and locks on (or tap the hand).
- Close both fists, then shuffle: cross, swap, overlap, hide. Freeze with both fists in view (1.3 s) or tap Guess now.
- It flicks between your hands, lands on its guess with a % confidence, then you open your hands. It checks the palms itself to score the round (or tap You got it / Wrong!).
- Score: Eye vs You. X-ray shows what it thinks live. Flip switches to the back camera.

## How it tracks (js/brain.js, pure logic, tested in Node)
- MediaPipe Hand Landmarker (tasks-vision 0.10.14, on-device) gives 21 points + Left/Right per hand.
- Two identities A and B. Each frame detections are matched by predicted position (velocity) and by hand shape (Left/Right label). One number `beta` = "A is the left hand". Labels count less while hands overlap.
- If labels keep contradicting who-is-who once hands are apart (~0.5 s), the hands were mixed up in an overlap and get swapped back (`relabel`).
- Item on palm: colour of palm points vs. the same hand's fingers (Lab, lightness down-weighted). Real photos: bare 0.7–1.6, coloured items 4.1–5.4. Grey/silver on pale skin doesn't stand out.
- Belief the item is in A: touches mix in a handoff chance (tight fists brushing 4–12%, a hand opening during contact up to ~45%); both hands out of view ≈ 30–45%; an open palm seen mid-shuffle is strong evidence; fist tightness vs. right after locking is a small clue.

## Tests run (2026-12-19)
- Node (`node palmed/test/brain.test.mjs`): crossings, hide-behind, both hidden then swapped, 20% wrong labels, 40 random 25 s shuffles (463 crossings, right hand at the freeze 40/40), mix-up correction 0.5–0.6 s, belief maths, palm score on synthetic hands.
- Real model on MediaPipe's sample photos: labels 0.95–0.99 correct; openness flat hands 1.08–1.24, fists 0.28–0.49; painted red/blue/gold/tiny items detected, silver not.
- Headless Chrome with a fake camera built from real hand photos (CPU model, ~12 fps, real time): full round with 3 overlapping crossings → right (81%); both hands leave and come back swapped → re-identified, right (54%, it says it had to guess); secret handoff → it guesses the tracked hand, sees the item in the other one, You win; two rounds in a row; phone portrait layout.
- Bug found and fixed: an element with id="dbg" broke MediaPipe (it calls a global `dbg`).
- **Still needed:** a real phone test with real hands: lighting, item colours, how often it locks on, and tuning ITEM_HI / OPEN / FIST from `?debug`.
