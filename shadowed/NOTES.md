# SHADOWED: project notes

Live (once pushed): https://voice-key.github.io/face-wall/shadowed/
Options: `?debug` (fps, tracking ms, GPU/CPU, next trick timer, each person's movement/bored/bulk), `?cpu` (skip the GPU model), `?model=full` (heavier pose model), `?demo` (start the no-camera preview), `?test` (virtual clock for tests: `__shadowed.step()`).

## The idea
The phone runs this page and is plugged into / mirrored to a projector. Its camera watches you; the projector paints a lit wall with a pure black shadow of you on it (pure black = no projector light, so it looks exactly like a real shadow). In Rebel mode the shadow copies you, then does its own thing.

## Modes
- **Rebel**: copies you; every 8–16 s (Normal) it pulls a trick. Chill 16–28 s, Chaos 3–7 s. Standing still for 3 s+ makes it "bored": the timer runs 2.2x faster and it prefers Wave / Sneak off / Dance / Stretch. No trick repeats within 4.
- **Copycat**: copies every move. Tricks still work from the controls.
- 11 tricks. Puppet tricks (the shadow swaps to a body it moves itself): Wave, Sneak off (tiptoes away side-on, looks back, giggles, runs back), Dance (with a beat), Stretch (yawn), Escape (squats, jumps off the top of the wall, falls back in, ta-da), Bow, Laugh at you. Mask tricks (your real outline bent in time/space): Freeze (then snaps back), Slow-mo (falls 1 s behind, then catches up at 2x), Opposite (flips to a mirror image of you), Grow huge (1.85x from the feet).
- Synth sound effects for every trick (no audio files), through the phone → projector/TV.

## Controls (tap the wall)
Mode, Mischief, Make it… (11 trick buttons), Move & size (drag + pinch the shadow; + / − buttons), Flip, Reset, Light (White / Warm lamp with a slight candle flicker / Spotlight that follows you, where the shadow vanishes outside the light), Brightness, Darkness, Soft edges, People (1 or 2), Switch camera, Show camera, Sound, Full screen, Menu. Panel hides itself after 14 s.
Keyboard (laptop): Space/M panel, 1–9, 0, - tricks, F flip, R mode, P camera preview, arrows move (Shift = bigger steps), [ ] size, Esc.
Settings are saved on the device (`shadowed.v1`). Flip is remembered per camera (back = not mirrored, front = mirrored).

## How it works
- `track.js`: MediaPipe Pose Landmarker (tasks-vision 0.10.14, lite model, on-device) with `outputSegmentationMasks`. The frame is shrunk to 448 px wide first (cheap mask). numPoses = people + 1 so a shadow-shaped false detection can be ignored. If the GPU path keeps returning empty masks with a body clearly in view (45 frames), it switches to the CPU model by itself.
- `actor.js`: one per person. Mask → alpha canvas (smoothstep 0.3–0.7, temporal blend 0.65 new), half-size history ring (80 frames) for Slow-mo, frozen copy for Freeze, One Euro smoothed joints, movement energy (torso lengths/s), bulk (real outline width at the waist ÷ puppet width, only measured with arms out).
- `figure.js`: the puppet body. Forward kinematics from a pose spec (angles from straight down, sizes in torso lengths T), a tracked figure from landmarks (missing joints hang from their parent like a relaxed body; "l" keys always = screen-left so blends never cross limbs), and the drawing (smoothed torso outline with shoulders/waist/hips, capsule limbs, side-on nose).
- `tricks.js`: every trick as a function of time + the Director (scheduler). Puppet tricks: real outline → puppet (0.2 s crossfade, puppet starts on your exact pose) → blend into the scripted move (0.4 s) → scripted → blend back onto wherever you are now (0.5 s) → crossfade to your outline (0.2 s). If you leave mid-trick, it fades instead of snapping back to nobody.
- `main.js`: camera frame → screen (contain fit × size, offset, flip), people matching (nearest hips, 0.3 frame heights), shadow-like rejection (flat dark person-shaped patch: luminance sd < 9 and mean < 60 → ignored unless it's the only thing for 4 s), the shadow layer drawn at 1/soft resolution with 'lighter' then tinted black (soft edges for free), wall lighting, controls, hints (looking for you / can't see your feet), camera preview shown automatically until you're found.
- `demo.js`: a pretend person (12 s loop of arm raises, flaps, pointing, waving, stepping side to side) that feeds the same landmarks + mask as the real tracker. The preview shows a pale "you" so you can see when the shadow stops copying.

## Setup advice (also on the start screen)
Phone next to the projector, back camera at the wall so it sees you head to feet (the projector lights you up for the camera). Stand between projector and wall. Line the fake shadow up over your real one with Move & size, or for the full Peter Pan effect keep your body out of the beam (projector up high or off to the side) so the fake shadow is the only one.

## Tests (2026-12-19)
- `node shadowed/test/logic.test.mjs` (45,764 checks): bone lengths in any pose; tracked figure matches its source either way round and fills lost joints; every puppet trick is finite, has no pose jumps (step-size aware: escape's launch is the fastest at ~67 torso lengths/s, real motion), starts and ends within 0.35 T of standing, Sneak off stays on the wall from left/centre/right, Escape fully leaves the top; mask trick curves; scheduler: Normal = 302 tricks/hour with 8–16 s gaps, every trick used, no repeats within 4, Chill < Normal < Chaos, bored ≈ 2x more often and 55%+ bored-type tricks.
- Headless Chrome, preview mode with the virtual clock: all 11 tricks triggered and filmed frame by frame; a simulated minute of Rebel on Chaos picked 6 different tricks; no errors.
- Headless Chrome, real MediaPipe model on a fake camera made from a real full-body photo moving around: person tracked (17 fps on this slow CPU), the projected outline is the real silhouette, Freeze / Opposite / Grow / Slow-mo / Wave / Sneak off / Escape all ran on it. GPU path (software GPU) gives the same mask; forced GPU→CPU switch keeps tracking.
- Layout: intro, controls and Move & size at iPhone landscape 844×390, portrait 390×844 and desktop 1280×800; tap opens controls, drag moves the shadow. Every sound effect builds without errors.
- **Not testable here:** a real projector, real room light, a real moving person seen from behind, iPhone GPU speed. Use `?debug` to check fps and whether it says GPU or CPU.
