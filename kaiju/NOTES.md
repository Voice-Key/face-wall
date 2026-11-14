# Kaiju City — project notes

Live build: https://voice-key.github.io/face-wall/kaiju/
Options: add `?lowfx` (no shadows, half resolution) for weak laptops, `?sim` for mouse/keyboard input without a camera.

## Status
- Milestone 1 (laptop webcam, setup, calibration, live arms, dev view): built. **Not yet verified with a real person on camera.**
- Milestone 2 (one punchable building, smash, grab/throw): built and tested with simulated input.
- Milestones 3–6: not started.

## Update 3 — low phone angle + marching + head turns
- Recommended setup: phone in landscape at about waist height, 7–9 ft back, tilted slightly up, centred under the TV. The front camera should see your head down to your knees.
- New calibration step 2, "Point both arms straight at the screen". It learns which direction the camera sees as forward and rotates every copied arm direction so that pointing at the TV means straight ahead (`AIM_CAL`). This fixes low, high and off-centre cameras. The dev view shows the correction in degrees.
- Marching: alternating knee lifts (hip→knee, in shoulder widths) above 0.30 count as a step. It re-arms below 0.14 and needs the other knee next, or a 0.9 s gap. The standing baseline drifts slowly with your stance. Each step keeps the kaiju walking for 0.75 s at 5 units/s along the current heading, with a stomp sound, a small jolt and dust.
- Walking stops 6.5 units from any building footprint and 9 units short of a wall straight ahead. Parked props underfoot get stomped (+points). A strong punch plants the kaiju.
- Head turns (brief milestone 3 values): yaw past 15° for 120 ms turns the view 90° over 240 ms. It re-arms after the head is within 7° for 180 ms. Attacks are suppressed while the view turns, and there's a toolbar toggle to switch turns off.
- Phones: render at pixel ratio 1 with 1024 px shadows.
- The toolbar auto-hides during play. Touch or move the mouse to bring it back.
- Tests: march unit test (standing still and weight-shifting = 0 steps, 8 knee lifts = 8 steps). Aim-pose detection with level and low cameras. Browser sim: marching moves and stops when steps end, stops before the tower, one turn per gesture, two turns face backward, no hits during turns. Full setup flow with a simulated low camera ends with a forward pose mapped to straight ahead.

## Update 2 — arms copy the real arm pose (after first real playtest: "arms don't go where mine go")
- Old method: tracked only the hand's screen position and guessed depth from palm size, so arm movement felt jumpy and disconnected.
- New method: each kaiju arm copies the player's own shoulder→elbow→wrist directions from the pose skeleton. Depth comes from foreshortening: a segment that looks shorter than its calibrated length is pointing at the camera, which maps to pointing into the city.
- Fixed a real bug: x and y were measured in different units (video aspect ratio), so sideways motion was under-scaled and diagonals were distorted.
- Segment lengths come from the relaxed-arms calibration. They can grow by at most 25% (slowly), and within 6% of full length a segment counts as flat to stop arms wobbling in and out.
- Copied arm directions tilt up 9° (`AIM_UP_DEG`) so a straight punch at the screen lands near the crosshair.
- Kaiju arm segments are 27 + 27 units with shoulders at (±14, −10, 4), so a boxing guard shows both clawed hands in the lower middle of the view.
- If an elbow is out of frame, that arm is treated as straight from shoulder to wrist.
- The hand model runs every other frame when tracking takes more than 38 ms. The arm skeleton still updates every frame.
- Half-closed hands also count as punches. An open hand doesn't hit.
- The toolbar moved to a compact top-right row so it no longer covers the punch area.
- Tests: a synthetic pose unit test (14/14 pass) covering relaxed, T-pose, guard, punch at the camera, raised arm, mirroring, elbow hidden and no body. Rendered screenshots of each pose. The sim gameplay test still collapses, grabs and throws.

## How tracking works (original version)
- MediaPipe Pose (lite) and Hand Landmarker run in the browser on the camera device. Video frames never leave the device.
- Everything is mirrored so the player's left hand drives the kaiju's left hand (screen left).
- Hands are matched to the pose's left/right wrists, never to MediaPipe's handedness label.
- Hand position is measured in shoulder widths from the shoulder centre. Reach (depth) blends apparent palm size (65%) with pose-world wrist depth (35%).
- If the hand model drops a fast fist, the pose wrist keeps the arm moving for up to 0.7 s with the last hand shape. After that the arm settles to neutral and attacks from it are suppressed. The other hand keeps working.
- Smoothing: One Euro filter (position min cutoff 1.0 Hz, beta 0.6; reach min cutoff 0.9 Hz, beta 0.9).

## Calibration
1. Framing: shoulder width 0.13–0.40 of the frame, centred within 0.32–0.68, nose below 17% from the top. One instruction at a time.
2. Arms relaxed for 1.2 s: shoulder width, arm length, neutral head yaw and pitch.
3. Hands raised comfortably for 1.2 s: palm size and wrist depth become "reach = low".
4. Raise both hands (above shoulders by 0.55 shoulder widths) and hold 0.9 s to start a 3 s countdown. Hands must come down first after calibration.

## Control thresholds (js/main.js `TUNE`)
| Control | Value |
|---|---|
| Rattle (touch, no damage, cracks glass) | fist speed > 18 units/s |
| Break a section | > 50 units/s |
| Heavy hit (bigger radius, camera jolt) | > 115 units/s |
| Smash | downward swing (perpendicular to aim) > 35 units/s and > 60% of speed |
| Fist radius | 4.2 units |
| Grab reach | open hand within 5.5 units of a prop, then close within 0.35 s |
| Release | open for 80 ms. Faster than 25 units/s throws, otherwise drops |
| Re-arm on the same contact | pull reach back by 0.18, or drop below reach 0.28 |
| Re-arm for a different target | hold still (< 10 units/s) for 0.15 s |
| Pulling a fist back out of a wall | never counts (radial speed < −35% of speed is ignored) |
| Pause | body missing for 0.6 s. Resume after 1 s back in frame, then a 3 s countdown with gesture state cleared |

Hand mapping: screen point `(xr·15, −2 + yr·13)` at depth 14, distance from the eye `18 + reach·35` (max ~53). The kaiju eye is 30 units up, pitched 16° down.

## Building rules
- The tower is 7 levels × 5 × 3 sections. Outer glass sections take 1 hit, the lobby and interior take 2.
- Floors above a level fall when that level is under 50% intact, or when a whole edge line (front, back or a side) is gone. They tip toward the missing side, pivoting on the footprint edge.
- Scores: section (level ≥ 40% destroyed) 400, collapse 1000, vehicle 250, prop 100. Each is awarded once.

## Tests actually run
- Synthetic-landmark unit test (`node`), all pass: framing messages, relaxed and raised detection, mirroring (player's left = screen left), open and fist classification, asymmetric hands, reach growth on a punch, pose-wrist fallback, per-hand loss.
- Headless browser with simulated input (software GL, about 8 fps):
  - A slow push breaks nothing, and wiggling a fist against a wall gains 0 points.
  - Pulling back out of a wall used to score. It was fixed and retested.
  - Repeated corner punches collapse the tower toward the damaged side.
  - Falling sections wreck props.
  - Grabbing the car highlights it, holds it and throws it. Smashing the water tank works.
  - Losing tracking pauses the round, and resuming clears gesture state.
  - Reset restores everything.
- **Still needed:** real-person webcam tests. Check left/right in the mirrored preview, slow reaches, fast punches, crossed arms, and fingers pointed at the camera. Tune the depth cue and the speed thresholds from the dev view.
