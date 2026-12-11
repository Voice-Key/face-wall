# DON'T BLINK: project notes

Live: https://voice-key.github.io/face-wall/dont-blink/
Co-op horror for 1–4 players. The webcam reads your real eyes (MediaPipe Face Landmarker, on-device). The Mourner statues in Hollow Manor only move when no living player can see them.

## Rules
- A statue is frozen if **any** living player can see it: it is on their screen, nothing tall blocks the view, it is lit (within 6.5 m, in a lamp-lit room, or in anyone's flashlight beam), and that player's eyes are open and facing the screen.
- You stop watching when you blink, turn your head away or leave the camera, alt-tab, open the pause menu, or your flashlight flickers out.
- Unwatched statues walk toward the nearest player (pathfinding through the manor) and pick a new, scarier pose each time they move. Far-off statues move faster (up to 1.7×).
- Touching distance (0.95 m) = taken. The jump scare tells you why: "You blinked", "You looked away" or "It was behind you". Then you spectate a teammate (click to switch).
- Find the glass eyes (4 solo, 5 for two players, 6 for 3–4; hold E for 1 s), then the iron gate south of the foyer opens. Reach the courtyard to escape. The round ends when nobody is left inside.
- Statues: 2 + players (Easy −1, Nightmare +1). Speed: Easy 3.3, Normal 4.3, Nightmare 5.6 m/s. Grace before they wake: 12/10/8 s.

## Files
- `js/map.js`: grid map (33×25 cells, 2.5 m each), collision, line of sight, distance-field pathfinding, seeded RNG.
- `js/sim.js`: the referee (runs on the host only): monsters, relics, gate, catches, escapes, end.
- `js/eyes.js`: blink and look-away detection: both eyes' `eyeBlink` blendshapes over a calibrated threshold (with hysteresis), head yaw/pitch from the face matrix, face missing for 260 ms = away. No-camera mode blinks automatically every 3–6 s (Space closes your eyes).
- `js/world.js`: three.js scene, procedural canvas textures, Statue (7 poses), Avatar, relics, gate, flashlight.
- `js/net.js`: PeerJS rooms (5-letter codes, peer id `dontblink-v1-CODE`). `?net=local` uses BroadcastChannel so two tabs can test together.
- `js/audio.js`: all sound is synthesised (drone, wind, 3D stone scrapes per statue, heartbeat, screech, music box).
- `js/main.js`: menus, eye check, lobby, first-person play, spectating, HUD, end screen.

## Networking
Host-authoritative. Each client sends `{x, z, yaw, pitch, e: eyes, o: [statue ids it can see], fl}` at 20 Hz; the host sends snapshots at 15 Hz plus events. A client never sees a statue move: while it can see one, it keeps drawing the statue where it was. The referee runs on real time in small steps, so a slow PC gets slow frames, not slow monsters. A hidden host tab keeps the referee running (catching up on real time).

## URL options
`?lowfx` (no shadows, lower resolution), `?room=CODE` (prefill join), `?net=local`, `?seed=N`, `?diff=easy|normal|nightmare` (solo), `?nograce`, `?auto=solo|host|join` (test shortcuts).

## Tests run (2026-12-11)
- Node referee test: statues stay put for 5 s while watched; they move during a blink; an unwatched solo player is caught (~8 s); relics → gate → escape → win; far picks and double picks rejected; every spawn and relic is reachable.
- Headless Chrome, solo: watched statue moved 0.0 m in 2 s; moved ~0.6–2 m during a forced blink with a pose change; turning around → caught → jump scare → "It was behind you" → end screen → play again.
- Headless Chrome, two tabs (`?net=local`): lobby with 2 players, start, avatars and eye badges sync, a statue stays frozen for 2.6 s while only the friend watches (host's eyes shut), moves once both blink, catch → spectate the host, gate opens for both, escape, end screen on both, Play again → both back in the lobby. No console errors.
- Live site: a solo round starts with no console errors. Two separate browsers joined the same online room over real PeerJS (code QATST) and both reached the lobby.
- **Still needed:** a real webcam blink test (tune the threshold, or the 30°/26° look-away angles), and a full online round between two real computers.
