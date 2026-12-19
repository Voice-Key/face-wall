// node shadowed/test/logic.test.mjs : body maths, every trick's moves, and the scheduler
import assert from 'node:assert/strict';
import { poseFigure, figureFromLandmarks, lerpFigure, drawFigure, spec, REST, KEYS, LEN, runWidth, figureTorsoWidth } from '../js/figure.js?v=1';
import { TRICKS, ORDER, Director, totalTime, cueList, MISCHIEF } from '../js/tricks.js?v=1';

let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const finiteFig = F => KEYS.every(k => F.P[k] && Number.isFinite(F.P[k].x) && Number.isFinite(F.P[k].y));

// 1. forward kinematics keeps bones the right length in any pose
{
  const R = { x: 800, y: 500 }, T = 100;
  for (const s of [spec(), spec({ lean: 0.9, pf: 1, f: -1, la: [2, 3], ra: [-1, 0.4], ll: [0.6, -0.2] })]) {
    const F = poseFigure(s, R, T);
    ok(finiteFig(F), 'pose finite');
    ok(Math.abs(dist(F.P.lS, F.P.lE) - LEN.ua * T) < 1e-6 && Math.abs(dist(F.P.rE, F.P.rW) - LEN.fa * T) < 1e-6, 'arm bones');
    ok(Math.abs(dist(F.P.lH, F.P.lK) - LEN.th * T) < 1e-6 && Math.abs(dist(F.P.rK, F.P.rA) - LEN.sh * T) < 1e-6, 'leg bones');
    ok(Math.abs(dist(F.P.N, F.P.M) - T) < 1e-6, 'torso length');
  }
  const F = poseFigure(spec(), R, T);
  ok(F.P.lS.x < F.P.rS.x && F.P.lA.x < F.P.rA.x, 'l keys on the left');
  ok(F.P.head.y < F.P.N.y && F.P.lF.y > F.P.lK.y, 'head up, feet down');
  console.log(`standing figure: ${((Math.max(F.P.lF.y, F.P.rF.y) - (F.P.head.y - 0.25 * T)) / T).toFixed(2)} torso-lengths tall`);
}

// 2. your tracked body -> figure: matches the pose it came from, either way round, and fills in lost joints
{
  const R = { x: 224, y: 140 }, T = 50, w = 448, h = 252;
  const src = poseFigure(spec({ la: [-1.2, -2.0], ra: [0.4, 1.4], ll: [-0.2, -0.1] }), R, T);
  const IDS = { 11: 'rS', 12: 'lS', 13: 'rE', 14: 'lE', 15: 'rW', 16: 'lW', 19: 'rP', 20: 'lP', 23: 'rH', 24: 'lH', 25: 'rK', 26: 'lK', 27: 'rA', 28: 'lA', 31: 'rF', 32: 'lF' };
  const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
  for (const i in IDS) lm[i] = { x: src.P[IDS[i]].x / w, y: src.P[IDS[i]].y / h, v: 0.99 };
  lm[0] = { x: src.P.head.x / w, y: (src.P.head.y + 2) / h, v: 0.99 };
  for (const sx of [1, -1]) {
    const map = (u, v) => ({ x: 1000 + sx * (u - 0.5) * w * 2, y: 300 + (v - 0.5) * h * 2 });
    const F = figureFromLandmarks(lm, map);
    ok(F && finiteFig(F), 'tracked figure');
    ok(Math.abs(F.T - 2 * T) < 1, 'tracked torso scale');
    ok(F.P.lS.x < F.P.rS.x && F.P.lH.x < F.P.rH.x, `screen-left limbs get l keys (flip ${sx})`);
    const want = sx > 0 ? src.P.lW : src.P.rW, got = F.P.lW;
    ok(Math.abs(got.x - map(want.x / w, want.y / h).x) < 1e-6, 'wrist lands where it was');
  }
  const lost = lm.map((p, i) => ([15, 16, 27, 28, 31, 32].includes(i) ? { ...p, v: 0.05 } : p));
  const F = figureFromLandmarks(lost, (u, v) => ({ x: u * w, y: v * h }));
  ok(F && finiteFig(F), 'lost wrists and ankles are filled in');
  ok(F.P.lA.y > F.P.lK.y + 0.6 * T && F.P.rW.y > F.P.rE.y - 0.2 * T, 'filled joints hang where a relaxed body would');
  ok(figureFromLandmarks(lm.map((p, i) => (i === 23 ? { ...p, v: 0 } : p)), (u, v) => ({ x: u, y: v })) === null, 'no hips, no figure');
}

// 3. every trick: finite, smooth, starts and ends near standing (so blends look natural), and does what it says
{
  const W = 1600, H = 900, T = 110;
  for (const name of ORDER) {
    const tr = TRICKS[name];
    ok(tr.label && tr.w > 0 && (tr.kind === 'puppet' || tr.kind === 'mask'), name + ' defined');
    const R = { R: { x: 800, y: 470 }, T, dur: typeof tr.dur === 'function' ? tr.dur(() => 0.5) : tr.dur };
    const cues = cueList(name, R);
    ok(cues.every(([t, s]) => t >= 0 && t <= R.dur && typeof s === 'string'), name + ' cues inside the trick');
    ok(cues.every((c, i) => i === 0 || c[0] >= cues[i - 1][0]), name + ' cues in order');
    if (tr.kind !== 'puppet') continue;
    for (const rx of [200, 800, 1400]) {
      const RR = { ...R, R: { x: rx, y: 470 } }, c = tr.setup ? tr.setup(RR, W, H) : {};
      let prev = null, maxStep = 0, maxAt = 0, minY = Infinity, minX = Infinity, maxX = -Infinity;
      for (let t = 0; t <= R.dur + 1e-9; t += 0.002) {
        const s = tr.spec(t, c), F = poseFigure(s, RR.R, T);
        ok(finiteFig(F), `${name} finite at ${t.toFixed(2)}`);
        if (prev) for (const k of KEYS) { const d = dist(F.P[k], prev.P[k]); if (d > maxStep) { maxStep = d; maxAt = t; } }
        for (const k of KEYS) { minY = Math.min(minY, F.P[k].y); minX = Math.min(minX, F.P[k].x); maxX = Math.max(maxX, F.P[k].x); }
        prev = F;
      }
      // a real jump in the pose doesn't shrink with the time step; fast moves (escape launch ~40 T/s) do
      ok(maxStep < 0.2 * T, `${name} has no jumps (max ${(maxStep / 0.002 / T).toFixed(0)} T/s at ${maxAt.toFixed(2)} s)`);
      if (rx === 800) console.log(`${name}: fastest body point ${(maxStep / 0.002 / T).toFixed(0)} torso-lengths/s at ${maxAt.toFixed(2)} s`);
      const rest = poseFigure(REST, RR.R, T);
      for (const at of [0, R.dur]) {
        const F = poseFigure(tr.spec(at, c), RR.R, T);
        const worst = Math.max(...KEYS.map(k => dist(F.P[k], rest.P[k])));
        ok(worst < 0.35 * T, `${name} ${at ? 'ends' : 'starts'} near standing (${(worst / T).toFixed(2)} T)`);
      }
      if (name === 'escape') ok(minY + 0.25 * T < 0 && poseFigure(tr.spec(1.5, c), RR.R, T).P.lF.y < 0, 'escape leaves the top of the wall completely');
      if (name === 'walk') { ok(minX > 0 && maxX < W, `sneak stays on the wall from x=${rx} (${minX.toFixed(0)}..${maxX.toFixed(0)})`); ok(maxX - minX > 2.2 * T, 'sneak goes somewhere'); }
    }
  }
  ok(Math.abs(TRICKS.lag.delay(2) - 1) < 1e-9 && TRICKS.lag.delay(4.5) === 0 && TRICKS.lag.delay(0) === 0, 'slow-mo delay ramps to 1 s and catches up');
  ok(Math.abs(TRICKS.mirror.sx(2.5) + 1) < 1e-9 && TRICKS.mirror.sx(0) === 1 && Math.abs(TRICKS.mirror.sx(5) - 1) < 1e-9, 'opposite flips and flips back');
  ok(TRICKS.grow.g(0) === 1 && Math.abs(TRICKS.grow.g(2.5) - 1.85) < 1e-9 && Math.abs(TRICKS.grow.g(4.8) - 1) < 1e-9, 'grow goes to 1.85x and back');
  ok(totalTime('wave', 3.4) > 3.4 && totalTime('freeze', 3) === 3, 'total time includes the blend for puppets');
}

// 4. the scheduler
{
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const d = new Director(rnd); d.reset(5);
  const picks = [], gaps = []; let since = 0;
  for (let i = 0; i < 60 * 60 * 30; i++) { since += 1 / 30; const n = d.tick(1 / 30, 'normal', false, () => true); if (n) { picks.push(n); gaps.push(since); since = 0; } }
  const counts = Object.fromEntries(ORDER.map(n => [n, picks.filter(p => p === n).length]));
  console.log(`1 hour on Normal: ${picks.length} tricks, gap ${Math.min(...gaps.slice(1)).toFixed(1)}-${Math.max(...gaps).toFixed(1)} s`, counts);
  ok(picks.length > 200 && picks.length < 480, 'normal mischief: roughly every 8-16 s');
  ok(ORDER.every(n => counts[n] > 5), 'every trick gets used');
  ok(picks.every((p, i) => !picks.slice(Math.max(0, i - 4), i).includes(p)), 'no trick repeats within 4');
  const rate = (level, bored) => { const dd = new Director(rnd); let n = 0; for (let i = 0; i < 30 * 600; i++) if (dd.tick(1 / 30, level, bored, () => true)) n++; return n; };
  const chill = rate('chill', false), chaos = rate('chaos', false), normal = rate('normal', false), bored = rate('normal', true);
  console.log(`per 10 min: chill ${chill}, normal ${normal}, chaos ${chaos}, normal+bored ${bored}`);
  ok(chill < normal && normal < chaos, 'mischief levels');
  ok(bored > normal * 1.6, 'standing still makes it act up sooner');
  const only = new Director(rnd); only.reset(0);
  ok(only.tick(0.1, 'normal', false, n => n === 'freeze') === 'freeze', 'only picks tricks that are possible');
  ok(new Director(rnd).tick(10, 'normal', false, () => false) === null, 'nothing possible, nothing happens');
  const db = new Director(rnd); let boredPuppet = 0, total = 0;
  for (let i = 0; i < 4000; i++) { db.timer = 0; db.recent = []; const n = db.tick(0.1, 'normal', true, () => true); total++; if (TRICKS[n].bored) boredPuppet++; }
  ok(boredPuppet / total > 0.55, `bored favours wave/sneak/dance/stretch (${(100 * boredPuppet / total).toFixed(0)}%)`);
  ok(MISCHIEF.chaos[1] < MISCHIEF.normal[0] + 1, 'chaos is much faster');
}

// 5. drawing and mask helpers
{
  const calls = [];
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => { for (const v of a) if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('NaN in ' + String(k)); calls.push(k); }), set: (o, k, v) => { o[k] = v; return true; } });
  for (const name of ORDER.filter(n => TRICKS[n].kind === 'puppet')) {
    const c = TRICKS[name].setup ? TRICKS[name].setup({ R: { x: 500, y: 400 }, T: 80 }, 1000, 800) : {};
    for (let t = 0; t < TRICKS[name].dur; t += 0.25) drawFigure(ctx, poseFigure(TRICKS[name].spec(t, c), { x: 500, y: 400 }, 80), 1.2);
  }
  ok(calls.filter(k => k === 'fill').length > 500, 'figure draws without NaNs');
  const A = poseFigure(spec(), { x: 0, y: 0 }, 50), B = poseFigure(spec({ x: 2 }), { x: 0, y: 0 }, 50);
  ok(Math.abs(lerpFigure(A, B, 0.5).P.M.x - 50) < 1e-9 && lerpFigure(A, B, 0) === A && lerpFigure(A, B, 1) === B, 'figure blending');
  const row = new Uint8Array(40); for (let i = 10; i < 22; i++) row[i] = 255;
  ok(runWidth(row, 15) === 12 && runWidth(row, 24) === 12 && runWidth(row, 35) === 0, 'mask row width');
  ok(figureTorsoWidth(A, 0.62) > 0.45 * 50 && figureTorsoWidth(A, 0.62) < 0.65 * 50 && figureTorsoWidth(A, 0) > 0.85 * 50 && figureTorsoWidth(A, 1) > 0.6 * 50, 'torso widths: chest > hips > waist, human proportions');
}

console.log(`\n${pass} checks passed`);
