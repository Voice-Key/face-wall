// node cupped/test/physics.test.mjs
import { roll, spinCCW, handedness, eastFor, makeStates, DIRS } from '../js/die.js';
import { simulate, propagate, topProbs, predict, learn, prior, summary, GRID, AXES, gFor, cmps, rollOdds } from '../js/physics.js';

let fails = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

console.log('Die');
for (const chir of [1, -1]) {
  const S = makeStates(chir);
  ok(S.n === 24, `${chir > 0 ? 'western' : 'mirror'} die has 24 orientations`);
  let good = true;
  for (const o of S.list) {
    for (const d of DIRS) { const r = roll(o, d); if (handedness(r) !== chir) good = false; if (r.t === 7 - o.t || r.t === o.t) good = false; }
    let x = o; for (let i = 0; i < 4; i++) x = roll(x, 'N'); if (JSON.stringify(x) !== JSON.stringify(o)) good = false;
    let y = roll(roll(o, 'E'), 'W'); if (JSON.stringify(y) !== JSON.stringify(o)) good = false;
    let z = o; for (let i = 0; i < 4; i++) z = spinCCW(z); if (JSON.stringify(z) !== JSON.stringify(o)) good = false;
  }
  ok(good, 'rolls keep handedness, never flip to the opposite face, and undo correctly');
}
ok(eastFor(1, 2, 1) === 4, 'western die: 1 on top, 2 to the north → 3 on the west (4 east)');
{
  const S = makeStates(1), o = S.list[S.find({ t: 6, n: 2, e: eastFor(6, 2, 1) })];
  ok(roll(o, 'N').t === 5 && roll(o, 'S').t === 2, 'tipping north brings the south face up, tipping south the north face');
}

console.log('Physics');
const S = makeStates(1);
const startOf = (t, n) => { const P = new Float64Array(24); P[S.find({ t, n, e: eastFor(t, n, 1) })] = 1; return P; };
// cup path helpers (die widths, screen coords)
function path(segs, fps = 30) { // segs: [[duration, x, y]] eased moves
  const out = [{ t: 0, x: 0, y: 0 }]; let t = 0, x = 0, y = 0;
  for (const [d, nx, ny, sharp] of segs) {
    const n = Math.max(1, Math.round(d * fps));
    for (let i = 1; i <= n; i++) { const k = i / n, e = sharp ? k : k * k * (3 - 2 * k); out.push({ t: t + d * k, x: x + (nx - x) * e, y: y + (ny - y) * e }); }
    t += d; x = nx; y = ny;
  }
  return out;
}
const R = 2.9, g = gFor(16);
{
  const r = simulate(path([[2, 0, 0]]), { R, g }); ok(r.hits.length === 0, 'cup sitting still: no hits');
  const slow = path([[1.5, 6, 0], [1.5, 6, 5], [1.5, 0, 5], [1.5, 0, 0]]);
  const s2 = simulate(slow, { R, g }); const mx = Math.max(0, ...s2.hits.map(h => h.vn));
  ok(mx < 14, `gentle slides: hardest hit ${cmps(mx, 16).toFixed(0)} cm/s (below tipping speeds)`);
  const pr = predict(S, { traj: slow, R, g, start: startOf(5, 3) }, prior());
  ok(pr.probs[4] > 0.9, `gentle slides keep the 5 on top: ${(pr.probs[4] * 100).toFixed(0)}%`);
  // fast move then dead stop: the die slams into the far wall
  const slam = path([[0.25, 0, 0], [0.18, 9, 0, true], [0.02, 9, 0, true], [1, 9, 0]]);
  const s3 = simulate(slam, { R, g }); const east = s3.hits.filter(h => h.nx > 0.9).reduce((a, h) => h.vn > a.vn ? h : a, { vn: 0 });
  ok(s3.hits.some(h => h.nx < -0.9) && east.vn > 20, `fast slide then dead stop: trailing wall shoves the die, then it slams the leading wall at ${cmps(east.vn, 16).toFixed(0)} cm/s`);
  const p3 = predict(S, { traj: slam, R, g, start: startOf(5, 3) }, prior());
  ok(p3.probs[4] < 0.75, `…so it's no longer sure it's still a 5 (${(p3.probs[4] * 100).toFixed(0)}%)`);
  // one hit just over the tipping speed: one roll to a side face, almost never the opposite face
  const one = topProbs(S, propagate(S, startOf(5, 3), [{ t: 0, vn: 32, vt: 0, nx: 1, ny: 0, slam: 1 }], { vTip: 28, dir: 1, spin: 0.15, shove: 1 }));
  ok(one[1] < 0.08 && one[4] < 0.35, `single hit at 1.15× tipping speed: still 5 ${(one[4] * 100).toFixed(0)}%, opposite face 2 only ${(one[1] * 100).toFixed(1)}%`);
  const sideTop = one.indexOf(Math.max(...one.slice(0, 4), ...one.slice(5)));
  ok(sideTop + 1 === 7 - eastFor(5, 3, 1), `…and it rolls east, so the west face (${7 - eastFor(5, 3, 1)}) comes up`);
  // violent random shaking → honest uncertainty
  const shake = [{ t: 0, x: 0, y: 0 }]; for (let i = 1; i < 180; i++) shake.push({ t: i / 30, x: Math.sin(i * 1.9) * 3 + (rnd() - 0.5) * 2, y: Math.cos(i * 2.3) * 2 + (rnd() - 0.5) * 2 });
  const p4 = predict(S, { traj: shake, R, g, start: startOf(5, 3) }, prior());
  ok(Math.max(...p4.probs) < 0.4, `6 s of violent shaking: best guess only ${(Math.max(...p4.probs) * 100).toFixed(0)}% (honest)`);
  const k = rollOdds(80, 28); ok(k[2] + k[3] > 0.5, 'a very hard hit usually rolls it more than once');
}

console.log('Learning');
{
  // A hidden "real world": tips at 20 die/s (32 cm/s) and away from the wall. Play rounds, learn, compare.
  const truth = { yScale: 1, vTip: 20, dir: -1, spin: 0.15, shove: 1 };
  let w = prior(); const llPrior = [], llLearned = [];
  const w0 = prior();
  let hitsBest = 0, hitsPrior = 0, n = 0;
  for (let r = 0; r < 40; r++) {
    // medium-energy moves: a few jerks with stops
    const segs = []; let x = 0, y = 0;
    for (let i = 0; i < 4; i++) { x = (rnd() - 0.5) * 10; y = (rnd() - 0.5) * 8; segs.push([0.15 + rnd() * 0.35, x, y, rnd() < 0.5], [0.4, x, y]); }
    const traj = path(segs);
    const t0 = 1 + Math.floor(rnd() * 6), n0 = [1, 2, 3, 4, 5, 6].filter(v => v !== t0 && v !== 7 - t0)[Math.floor(rnd() * 4)];
    const start = startOf(t0, n0);
    const hits = simulate(traj, { R, g, start: [(rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6] }).hits;
    const tp = topProbs(S, propagate(S, start, hits, truth));
    let u = rnd(), top = 6; for (let f = 0; f < 6; f++) { u -= tp[f]; if (u <= 0) { top = f + 1; break; } }
    const pl = predict(S, { traj, R, g, start }, w), pp = predict(S, { traj, R, g, start }, w0);
    if (r >= 20) {
      llLearned.push(Math.log(pl.probs[top - 1] + 1e-9)); llPrior.push(Math.log(pp.probs[top - 1] + 1e-9));
      n++; if (pl.probs.indexOf(Math.max(...pl.probs)) === top - 1) hitsBest++; if (pp.probs.indexOf(Math.max(...pp.probs)) === top - 1) hitsPrior++;
    }
    w = learn(w, pl.per, top);
  }
  const sm = summary(w, 16), mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  ok(sm.dir.away > 0.6, `learned the die tips away from the wall (${(sm.dir.away * 100).toFixed(0)}%)`);
  ok(Math.abs(sm.tipCm - cmps(20, 16)) < 14, `learned tipping speed ≈ ${sm.tipCm.toFixed(0)} cm/s (truth ${cmps(20, 16).toFixed(0)})`);
  ok(mean(llLearned) > mean(llPrior) + 0.05, `after learning, predictions fit better (log-lik ${mean(llLearned).toFixed(2)} vs ${mean(llPrior).toFixed(2)} untrained)`);
  console.log(`     rounds 21-40: right ${hitsBest}/${n} after learning vs ${hitsPrior}/${n} untrained (random guessing ≈ ${(n / 6).toFixed(1)})`);
}
{
  // Another world: slams tip the die toward the wall, shoves from behind barely tip it.
  const truth = { yScale: 1, vTip: 28, dir: 1, spin: 0.15, shove: 0.4 };
  let w = prior(); let right = 0, n = 0;
  for (let r = 0; r < 30; r++) {
    const segs = []; for (let i = 0; i < 3; i++) { const x = (rnd() - 0.5) * 12, y = (rnd() - 0.5) * 8; segs.push([0.12 + rnd() * 0.3, x, y, true], [0.5, x, y]); }
    const traj = path(segs), start = startOf(4, 2);
    const hits = simulate(traj, { R, g }).hits, tp = topProbs(S, propagate(S, start, hits, truth));
    let u = rnd(), top = 6; for (let f = 0; f < 6; f++) { u -= tp[f]; if (u <= 0) { top = f + 1; break; } }
    const pl = predict(S, { traj, R, g, start }, w);
    if (r >= 15) { n++; if (pl.probs.indexOf(Math.max(...pl.probs)) === top - 1) right++; }
    w = learn(w, pl.per, top);
  }
  const sm = summary(w, 16);
  ok(sm.dir.toward > 0.5 && sm.shoveTips < 0.5, `learned "slams tip toward the wall, shoves don't" (toward ${(sm.dir.toward * 100) | 0}%, shoves tip ${(sm.shoveTips * 100) | 0}%); rounds 16-30 right ${right}/${n}`);
}
{
  const t0 = performance.now(); const traj = path([[0.3, 5, 0, true], [0.3, 5, 4, true], [0.3, -3, 2, true], [5, 0, 0]]);
  predict(S, { traj, R, g, start: startOf(3, 2) }, prior());
  const ms = performance.now() - t0; ok(ms < 2500, `full prediction over ${GRID.length} physics settings × 5 start spots: ${ms.toFixed(0)} ms`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
