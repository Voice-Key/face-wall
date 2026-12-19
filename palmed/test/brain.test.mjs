// node palmed/test/brain.test.mjs
// Simulated hands for the tracker: crossings, overlaps, hiding, noisy Left/Right labels.
import { HandTracker, ItemBelief, swapChance, palmItemScore, whichPalm, toLab, curlClue, TUNE } from '../js/brain.js';

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return u - 3; };
let fails = 0; const ok = (c, msg) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + msg); if (!c) fails++; };

// A simulated hand: true identity L or R, position in square units (x 0..1.33, y 0..1).
// Detection label: correct with confidence ~0.9, flipped with probability `flip`.
function det(h, { flip = 0.05, conf = 0.9, size = 0.16 } = {}) {
  const wrong = rnd() < flip, c = Math.min(0.99, conf + gauss() * 0.04);
  const isLeft = (h.id === 'L') !== wrong;
  return { c: { x: h.x + gauss() * 0.003, y: h.y + gauss() * 0.003 }, size: size * (1 + gauss() * 0.03), pLeft: isLeft ? c : 1 - c, open: h.open ?? 0.45, lm: null };
}
// Run a scripted motion; returns fraction of frames where tracker identities are correct
function run(name, frames, { fps = 30, flipNear = 0.25, dropNear = 0 } = {}) {
  const T = new HandTracker(); let good = 0, n = 0, evs = [], map = null;
  frames.forEach((f, i) => {
    const t = i / fps, near = f.L && f.R && Math.hypot(f.L.x - f.R.x, f.L.y - f.R.y) < 0.2;
    const dets = [];
    for (const h of [f.L, f.R]) if (h && !(near && dropNear && h.id === 'R' && rnd() < dropNear)) dets.push(det(h, { flip: near ? flipNear : 0.05 }));
    if (rnd() < 0.5) dets.reverse(); // MediaPipe output order is not stable
    const e = T.update(dets, t); evs.push(...e.map(x => ({ ...x, t })));
    if (!map && T.A.visible && T.B.visible) map = { A: f.L && Math.abs(T.A.pos.x - f.L.x) < 0.05 ? 'L' : 'R' };
    if (map && T.A.visible && f[map.A] && !near) { n++; if (Math.abs(T.A.pos.x - f[map.A].x) < 0.05 && Math.abs(T.A.pos.y - f[map.A].y) < 0.05) good++; }
  });
  const acc = n ? good / n : 0;
  const last = frames[frames.length - 1];
  const finalOk = map && last[map.A] ? Math.abs(T.A.pos.x - last[map.A].x) < 0.05 : null;
  return { acc, evs, T, map, finalOk };
}
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);

console.log('Tracker');
{ // 1. apart, small wobble
  const fr = []; for (let i = 0; i < 150; i++) fr.push({ L: { id: 'L', x: 0.4 + Math.sin(i / 9) * 0.05, y: 0.5 }, R: { id: 'R', x: 0.95 + Math.cos(i / 7) * 0.05, y: 0.5 } });
  const r = run('apart', fr); ok(r.acc === 1, `apart: identity kept ${(r.acc * 100).toFixed(1)}%`);
}
{ // 2. cross over fast, overlapping in the middle, noisy labels while overlapping
  const fr = []; for (let i = 0; i < 30; i++) fr.push({ L: { id: 'L', x: 0.35, y: 0.5 }, R: { id: 'R', x: 1.0, y: 0.5 } });
  for (let i = 0; i <= 24; i++) { const t = ease(i / 24); fr.push({ L: { id: 'L', x: lerp(0.35, 1.0, t), y: 0.5 + Math.sin(t * Math.PI) * 0.03 }, R: { id: 'R', x: lerp(1.0, 0.35, t), y: 0.5 - Math.sin(t * Math.PI) * 0.03 } }); }
  for (let i = 0; i < 30; i++) fr.push({ L: { id: 'L', x: 1.0, y: 0.5 }, R: { id: 'R', x: 0.35, y: 0.5 } });
  const r = run('cross', fr); ok(r.acc > 0.99, `fast cross with overlap: identity ${(r.acc * 100).toFixed(1)}%`);
  ok(r.evs.some(e => e.type === 'crossed'), 'crossing reported');
  ok(r.evs.some(e => e.type === 'touchStart') && r.evs.some(e => e.type === 'touchEnd'), 'touch start + end reported while passing');
}
{ // 3. one hand passes behind the other (detection drops), then comes out the other side
  const fr = []; for (let i = 0; i < 20; i++) fr.push({ L: { id: 'L', x: 0.4, y: 0.5 }, R: { id: 'R', x: 0.9, y: 0.5 } });
  for (let i = 0; i <= 40; i++) { const t = i / 40; fr.push({ L: { id: 'L', x: lerp(0.4, 0.9, t), y: 0.5 }, R: t > 0.3 && t < 0.7 ? null : { id: 'R', x: lerp(0.9, 0.4, t), y: 0.52 } }); }
  for (let i = 0; i < 20; i++) fr.push({ L: { id: 'L', x: 0.9, y: 0.5 }, R: { id: 'R', x: 0.4, y: 0.5 } });
  const r = run('behind', fr); ok(r.acc > 0.99, `hand hidden behind the other mid-cross: identity ${(r.acc * 100).toFixed(1)}%`);
  const te = r.evs.find(e => e.type === 'touchEnd'); ok(te && te.occluded, 'reported as an occluded touch');
}
{ // 4. both hands vanish 1 s (behind back), come back on swapped sides
  const fr = []; for (let i = 0; i < 40; i++) fr.push({ L: { id: 'L', x: 0.4, y: 0.5 }, R: { id: 'R', x: 0.95, y: 0.5 } });
  for (let i = 0; i < 30; i++) fr.push({});
  for (let i = 0; i < 40; i++) fr.push({ L: { id: 'L', x: 0.95, y: 0.5 }, R: { id: 'R', x: 0.4, y: 0.5 } });
  const r = run('hide', fr); ok(r.acc > 0.97, `both hidden then swapped: re-identified by hand shape ${(r.acc * 100).toFixed(1)}%`);
  ok(r.evs.some(e => e.type === 'bothGone') && r.evs.some(e => e.type === 'bothBack'), 'bothGone / bothBack reported');
}
{ // 5. label noise while apart: 20% wrong labels must not swap identities
  const fr = []; for (let i = 0; i < 300; i++) fr.push({ L: { id: 'L', x: 0.4 + Math.sin(i / 11) * 0.1, y: 0.5 + Math.cos(i / 13) * 0.1 }, R: { id: 'R', x: 0.95 + Math.cos(i / 10) * 0.1, y: 0.5 + Math.sin(i / 8) * 0.1 } });
  const T = new HandTracker(); let good = 0, map;
  fr.forEach((f, i) => { const d = [det(f.L, { flip: 0.2 }), det(f.R, { flip: 0.2 })]; T.update(d, i / 30); if (!map) map = Math.abs(T.A.pos.x - f.L.x) < 0.05 ? 'L' : 'R'; if (Math.abs(T.A.pos.x - f[map].x) < 0.05) good++; });
  ok(good === 300, `20% wrong labels while apart: identity ${(good / 3).toFixed(1)}%`);
}
{ // 6. long random shuffle: many crossings, overlaps, occasional drops, 25 s
  let worst = 1, sum = 0, crossings = 0, endOk = 0, relabels = 0; const runs = 40;
  for (let k = 0; k < runs; k++) {
    const fr = []; const P = { L: { x: 0.4, y: 0.5, vx: 0, vy: 0 }, R: { x: 0.95, y: 0.5, vx: 0, vy: 0 } };
    for (let i = 0; i < 750; i++) {
      for (const id of ['L', 'R']) { const h = P[id]; h.vx = h.vx * 0.92 + gauss() * 0.06; h.vy = h.vy * 0.92 + gauss() * 0.04; h.x = Math.min(1.25, Math.max(0.08, h.x + h.vx / 30)); h.y = Math.min(0.9, Math.max(0.1, h.y + h.vy / 30)); }
      if (i % 120 === 60) { const tx = P.L.x; P.L.vx = (P.R.x - P.L.x) * 2; P.R.vx = (tx - P.R.x) * 2; }
      fr.push({ L: { id: 'L', x: P.L.x, y: P.L.y }, R: { id: 'R', x: P.R.x, y: P.R.y } });
    }
    // end with a 1.5 s freeze, like the game does before guessing
    const end = fr[fr.length - 1]; for (let i = 0; i < 45; i++) fr.push(end);
    const r = run('random', fr, { dropNear: 0.3 });
    worst = Math.min(worst, r.acc); sum += r.acc; crossings += r.evs.filter(e => e.type === 'crossed').length; endOk += r.finalOk ? 1 : 0;
    relabels += r.evs.filter(e => e.type === 'relabel').length;
  }
  ok(endOk === runs, `random 25 s shuffles x${runs}, ${crossings} crossings: right hand at the freeze ${endOk}/${runs}`);
  ok(sum / runs > 0.99, `frame-by-frame identity mean ${(sum / runs * 100).toFixed(1)}% (worst run ${(worst * 100).toFixed(1)}%, ${relabels} mix-ups self-corrected)`);
}

{ // 7. tracker mixed up the hands (forced): labels must swap them back within ~0.6 s
  const T = new HandTracker(); const L = { id: 'L', x: 0.4, y: 0.5 }, R = { id: 'R', x: 0.95, y: 0.5 };
  for (let i = 0; i < 60; i++) T.update([det(L), det(R)], i / 30);
  const aWasL = Math.abs(T.A.pos.x - 0.4) < 0.05; T.swapIdentity();
  let fixedAt = -1; for (let i = 60; i < 120; i++) { const e = T.update([det(L), det(R)], i / 30); if (fixedAt < 0 && e.some(x => x.type === 'relabel')) fixedAt = (i - 60) / 30; }
  ok(fixedAt > 0 && fixedAt < 0.7 && (Math.abs(T.A.pos.x - 0.4) < 0.05) === aWasL, `mix-up corrected after ${fixedAt.toFixed(2)} s`);
  // a burst of 0.25 s of wrong labels must NOT swap
  const T2 = new HandTracker(); let rel = 0;
  for (let i = 0; i < 60; i++) T2.update([det(L), det(R)], i / 30);
  for (let i = 60; i < 68; i++) rel += T2.update([det(L, { flip: 1 }), det(R, { flip: 1 })], i / 30).filter(x => x.type === 'relabel').length;
  for (let i = 68; i < 120; i++) rel += T2.update([det(L), det(R)], i / 30).filter(x => x.type === 'relabel').length;
  ok(rel === 0, '0.25 s burst of wrong labels ignored');
}

console.log('Belief');
{
  const b = new ItemBelief(); b.set(true); ok(b.pA > 0.98, 'lock sets 99%');
  b.mix(swapChance({ dur: 0.15, openA: 0.45, openB: 0.5, occluded: false }), 'quick touch'); ok(b.pA > 0.9 && b.guess === 'A', `quick fist bump keeps the guess (A ${(b.pA * 100) | 0}%)`);
  const s = swapChance({ dur: 0.9, openA: 1.1, openB: 1.05, occluded: true }); ok(s > 0.4 && s <= 0.45, `long open-handed touch = likely handoff (${(s * 100) | 0}%)`);
  b.evidence('B', 3, 'saw item on B'); ok(b.guess === 'B' || b.pA < 0.75, 'seeing the item on B pulls the guess over');
  ok(curlClue(0.02, true, 0.1) === null, 'tiny fist difference: curl clue ignored');
  ok(curlClue(0.12, true, -0.12) < -0.8, 'fists traded tightness: curl clue points to the other hand');
}

console.log('Palm item score');
{
  // synthetic hand landmarks: palm around (0.5,0.55), fingers up
  const lm = [];
  const P = (x, y) => ({ x, y, z: 0 });
  lm[0] = P(0.5, 0.75); lm[1] = P(0.42, 0.7); lm[2] = P(0.37, 0.64); lm[3] = P(0.34, 0.58); lm[4] = P(0.32, 0.53);
  const fx = [0.44, 0.49, 0.54, 0.59]; [5, 9, 13, 17].forEach((b, k) => { const x = fx[k]; lm[b] = P(x, 0.5); lm[b + 1] = P(x, 0.42); lm[b + 2] = P(x, 0.36); lm[b + 3] = P(x, 0.31); });
  const skin = [222, 170, 140];
  const make = (coin, light = 1) => (x, y) => {
    let c = skin.map(v => v * light + gauss() * 4);
    if (y > 0.56 && y < 0.62) c = c.map(v => v * 0.9); // a crease
    if (coin && Math.hypot(x - 0.51, y - 0.6) < 0.05) c = coin.map(v => v + gauss() * 4);
    return toLab(...c.map(v => Math.max(0, Math.min(255, v))));
  };
  const bare = palmItemScore(lm, make(null)).score, dim = palmItemScore(lm, make(null, 0.6)).score;
  ok(bare < TUNE.ITEM_LO, `bare palm ${bare.toFixed(2)} < ${TUNE.ITEM_LO}`);
  ok(dim < TUNE.ITEM_LO, `bare palm in dim light ${dim.toFixed(2)}`);
  for (const [name, col] of [['red cap', [200, 30, 30]], ['blue LEGO', [30, 80, 200]], ['silver coin', [170, 170, 175]], ['gold coin', [200, 160, 60]], ['green candy', [40, 170, 60]]]) {
    const s = palmItemScore(lm, make(col)).score; ok(s > TUNE.ITEM_HI, `${name} on palm ${s.toFixed(2)} > ${TUNE.ITEM_HI}`);
  }
  ok(whichPalm(3.4, 1.0) === 'A' && whichPalm(1.1, 3.0) === 'B' && whichPalm(1.2, 1.3) === null && whichPalm(2.8, 2.5) === null, 'whichPalm picks only a clear winner');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
