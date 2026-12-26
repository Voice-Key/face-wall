# DUBBED: project notes

Live: https://voice-key.github.io/face-wall/dubbed/
A voice over game. Pick a video, say who's in it, mark when each one talks, type the real lines, then record new voices one line at a time. Step 1 of 3.

## The player's picks
- Everyone on their own phone (that's step 2, online rooms). Read the real lines on screen. No winner, just watch it. Recording studio look.

## The steps
1. **Core (this):** load, mark, type, record, play back. One phone.
2. **Online:** a room code, each friend picks a character on their own phone, takes get sent to the host. Reuse `dont-blink/js/net.js` (PeerJS rooms).
3. **Extras:** voice effects, save the finished video.

## Files
- `js/sync.js`: all timing. VideoClock (requestVideoFrameCallback), mic capture with audio-clock stamps, rollTake (run-up, 3 beeps, record), DubPlayer (picture + takes + old sound), polish (rumble cut, gap hush, same loudness for everyone).
- `js/band.js`: the script strip. Words cross the red line at the moment to say them (a "rythmo band", like real dubbing studios use).
- `js/store.js`: saves the clip, script and takes on the phone (IndexedDB). Nothing is uploaded.
- `js/main.js`: screens. Data: `P = {name, dur, ar, cast:[{id,name,color}], lines:[{id,who,start,end,text}], keepOld}`, `takes[lineId] = {pcm, sr, at}` where `at` is the video time of the first sample.
- `clip/`: the practice clip (original, made for this). `img/`: booth renders, sign on and off. Fonts are self-hosted (National Park, Shantell Sans, both OFL).

## Rules
- The old sound is muted during lines that have a new take and kept in the gaps (switch on the playback screen). Lines nobody recorded keep their original voice.
- Marking is shifted 0.14 s earlier because people press late. Clips must be under 3 minutes.
- The mic opens for each take and closes right after, because iPhones play sound quietly while the mic is open.

## Tests run (2026-12-25, headless Chrome, 390x750)
- `test/flow.mjs`: a fake "perfect actor" makes a sound at known video times. Also checks that the old voice is silent under new lines and that a refresh keeps the takes.
- `test/own-clip.mjs`: own portrait video, scripted holds, typing, blocked mic, cancel, unplayable file, too-long file, Chrome's fake mic, other screen sizes.
- **Still needed:** a real iPhone with a real voice: mic permission, loudness after recording, and whether Voice timing should stay at Normal.
