# Wall Rush — project notes

Live: https://voice-key.github.io/face-wall/
Options: `?lowfx` (no shadows, half resolution), `?model=full` (heavier but more accurate pose model), `?sim` (keyboard test mode: 1–9 strike a pose, M matches the wall, X stands still, Space raises your hands).

Replaced Kaiju City (still in git history) on 2026-11-14.

## The game
- A wall with a body-shaped hole slides down a game-show runway toward your 3D contestant, who copies your full-body pose. Fit through or get knocked into the pool.
- Solo: 3 lives, walls speed up (6.5 s → 2.8 s to arrive) and holes tighten (margin 13 cm → 5 cm). Pose tiers unlock every 3 walls. Local top-10 leaderboard with names.
- 2 Players: side by side, each with their own hole in the same wall, separate lives and scores. Highest score wins.
- Hands-free: raise both hands to start, and raise them again on the game-over screen to play again.

## Fit scoring (js/poses.js)
- `inside`: share of your body's surface samples that are inside the hole mask (nothing pokes through the wall).
- `cover`: share of the hole's limb centre-lines that your matching limb is near, so you actually struck the pose. Standing still can't pass.
- `score = min(inside, cover, 0.3 + 0.7 × worst body part)`. Pass ≥ 90%, perfect ≥ 97.5%. Judged as the best score while the wall is within 0.6 m of you.
- Body parts below 85% glow red on your contestant as the wall gets close.
- Points: good 150, perfect 300, × combo (+0.5 every 3 in a row, max ×3), + 10 per wall number.

## Tracking (js/tracking.js)
- MediaPipe Pose (lite by default), mirrored so your left = screen left, with x scaled by the video aspect so units are square.
- One Euro smoothing per joint. A joint below 0.25 visibility keeps its last value.
- Standing calibration (arms at your sides, 1.4 s) sets scale from your ankle-to-head height, the floor line and your centre, so 1 m of real side-step ≈ 1 m on stage.
- Framing needs head to ankles in view. Duo splits the frame left/right. The round pauses after 0.8 s without a player, and on resume the wall is pushed back.

## Tests run
- Fit fairness (browser): every one of 17 poses scores 100% against its own hole at both margins. Standing still scores ≤ 70% on all of them, so it fails. A sloppy pose (every limb 12° off) passes early but often fails at the tight late margin.
- Tracking unit test (node, synthetic landmarks): framing, arms-down and hands-up detection, calibration, camera→stage mapping error 0.6 cm, side-step scale, too-close and feet-hidden messages, duo left/right assignment.
- Headless sim games, solo and duo: match → PERFECT, stand → SPLASH with a life lost, 3 misses → game over, score saved to the leaderboard, raising hands restarts.
- **Still needed:** a real full-body camera test on the phone + TV, and tuning PASS and margins from the dev view's live fit %.
