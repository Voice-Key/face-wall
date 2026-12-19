// node cupped/test/dice3d.test.mjs
import { postW, simDie, runJob, initParticles, predict, learn, cloudMean, MID, RANGES, topFace } from '../js/dice3d.js';
import { eastFor } from '../js/die.js';
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
const start = { t: 5, n: 3, e: eastFor(5, 3, 1) }, R = 2.9;
// cup path helper in table frame for simDie: segments [dur, x, y, sharp]
function path(segs, fps = 30) {
  const t = [0], x = [0], y = [0]; let T = 0, X = 0, Y = 0;
  for (const [d, nx, ny, sharp] of segs) { const n = Math.max(1, Math.round(d * fps)); for (let i = 1; i <= n; i++) { const k = i / n, e = sharp ? k : k * k * (3 - 2 * k); t.push(T + d * k); x.push(X + (nx - X) * e); y.push(Y + (ny - Y) * e); } T += d; X = nx; Y = ny; }
  return { t: Float64Array.from(t), x: Float64Array.from(x), y: Float64Array.from(y) };
}
const P = { ...MID };
console.log('Basic physics');
{
  const r = simDie(path([[2, 0, 0]]), { R, p: P, start, yaw: 0, off: [0, 0] });
  ok(r.top === 5 && Math.hypot(r.end[0], r.end[1]) < 0.01 && Math.abs(r.end[2] - 0.5) < 0.01, `die left alone stays put and flat (top ${r.top}, z ${r.end[2].toFixed(3)})`);
  const slow = path([[1.5, 6, 0], [1.5, 6, 5], [1.5, 0, 5], [1.5, 0, 0]]);
  let same = 0; for (const muG of [0.25, 0.4, 0.6]) for (const round of [0.03, 0.08, 0.13]) if (simDie(slow, { R, p: { ...P, muG, round }, start, yaw: 0, off: [0, 0] }).top === 5) same++;
  ok(same === 9, `gentle slides never flip it (${same}/9 across frictions and corner roundness)`);
  // pushed hard by the wall then a dead stop: should usually roll
  let changed = 0, opposite = 0, n = 0; const tops = {};
  for (const sp of [0.18, 0.14, 0.11]) for (const muG of [0.3, 0.5]) for (const rest of [0.2, 0.45]) {
    const slam = path([[0.3, 0, 0], [sp, -8, 0, true], [1.2, -8, 0]]);
    const r2 = simDie(slam, { R, p: { ...P, muG, rest }, start, yaw: 0, off: [0, 0] }); n++; tops[r2.top] = (tops[r2.top] || 0) + 1;
    if (r2.top !== 5) changed++; if (r2.top === 2) opposite++;
  }
  ok(changed >= n / 2, `fast shove (44-73 die widths/s) then stop: the die rolls in ${changed}/${n} cases (tops ${JSON.stringify(tops)})`);
}
console.log('Monte Carlo');
{
  const traj = []; let tt = 0; for (let i = 0; i <= 45; i++) traj.push({ t: i / 30, x: 0, y: 0 });
  for (let i = 1; i <= 6; i++) traj.push({ t: 1.5 + i / 30, x: -i * 1.4, y: 0 }); for (let i = 1; i <= 30; i++) traj.push({ t: 1.7 + i / 30, x: -8.4, y: 0 });
  const cloud = initParticles(24, 3), t0 = performance.now();
  const job = { traj, R, g: 613, starts: [{ o: start, w: 1 }], yaw: 0, off: [0, 0], particles: cloud.ps, runs: 4, seed: 9 };
  const res = runJob(job), ms = performance.now() - t0, probs = predict(res.counts, cloud.w, 4);
  ok(ms < 4000, `96 simulations of a 2.7 s shuffle in ${ms.toFixed(0)} ms (${(ms / 96).toFixed(1)} ms each)`);
  ok(probs[1] < 0.15, `after one hard shove the opposite face (2) stays unlikely: odds ${probs.map(p => Math.round(p * 100)).join('/')}`);
  // violent shaking: should spread out
  const shake = []; for (let i = 0; i <= 150; i++) shake.push({ t: i / 30, x: Math.sin(i * 1.7) * 2.2, y: Math.cos(i * 2.3) * 1.6 });
  const r2 = runJob({ ...job, traj: shake }), p2 = predict(r2.counts, cloud.w, 4);
  ok(Math.max(...p2) < 0.45, `5 s of violent shaking: best guess ${Math.round(Math.max(...p2) * 100)}% (honestly unsure), hits/run ${r2.hits.toFixed(1)}`);
  const gentle = []; for (let i = 0; i <= 150; i++) gentle.push({ t: i / 30, x: Math.sin(i / 30 * 1.2) * 3, y: (1 - Math.cos(i / 30 * 1.2)) * 1.5 });
  const r3 = runJob({ ...job, traj: gentle }), p3 = predict(r3.counts, cloud.w, 4);
  ok(p3[4] > 0.9, `5 s of gentle sliding: still a 5 at ${Math.round(p3[4] * 100)}%`);
  // training with a see-through cup: a clear look at the die halfway through the shaking pins it down
  const half = shake.slice(0, 76).concat(gentle.slice(0, 75).map((q, i) => ({ t: 2.5 + (i + 1) / 30, x: shake[75].x + q.x * 0.3, y: shake[75].y + q.y * 0.3 })));
  const r0 = runJob({ ...job, traj: half }), p0 = predict(r0.counts, cloud.w, 4), seenTop = p0.indexOf(Math.max(...p0.slice(0, 4), ...p0.slice(5))) + 1;
  const rs = runJob({ ...job, traj: half, obsT: [3.0], obs: [seenTop] }), ps = predict(rs.counts, postW(cloud.w, rs.obsLik, rs.hasObs), 4);
  ok(ps[seenTop - 1] > 0.8 && ps[seenTop - 1] > p0[seenTop - 1] + 0.3, `seeing a ${seenTop} on top after the shaking, then gentle sliding: ${Math.round(p0[seenTop - 1] * 100)}% → ${Math.round(ps[seenTop - 1] * 100)}%`);
}
console.log('Learning');
{
  // hidden truth: a particular table/die. Rounds of medium shoves; check the cloud moves toward the truth.
  const truth = { muG: 0.6, muW: 0.2, rest: 0.25, round: 0.12, taper: 0.1, yScale: 1, speed: 1 };
  let cloud = initParticles(32, 11); let s0 = 5; const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
  let rightLate = 0, nLate = 0, llE = 0, llL = 0;
  for (let rd = 0; rd < 24; rd++) {
    const traj = []; let t = 0, x = 0, y = 0; traj.push({ t, x, y });
    for (let j = 0; j < 3; j++) { const nx = (rnd() - 0.5) * 9, ny = (rnd() - 0.5) * 7, steps = 4 + Math.floor(rnd() * 8); for (let i = 1; i <= steps; i++) traj.push({ t: t + i / 30, x: x + (nx - x) * i / steps, y: y + (ny - y) * i / steps }); t += steps / 30; x = nx; y = ny; for (let i = 1; i <= 12; i++) traj.push({ t: t + i / 30, x, y }); t += 12 / 30; }
    const path_ = { t: Float64Array.from(traj, q => q.t), x: Float64Array.from(traj, q => q.x), y: Float64Array.from(traj, q => -q.y) };
    const real = simDie(path_, { R, p: truth, start, yaw: 0, off: [0, 0] }).top;
    const res = runJob({ traj, R, g: 613, starts: [{ o: start, w: 1 }], yaw: 0, off: [0, 0], particles: cloud.ps, runs: 3, seed: rd + 1 });
    const pr = predict(res.counts, cloud.w, 3);
    if (rd < 8) llE += Math.log(pr[real - 1]); if (rd >= 16) { llL += Math.log(pr[real - 1]); nLate++; if (pr.indexOf(Math.max(...pr)) === real - 1) rightLate++; }
    cloud = learn(cloud, res.counts, 3, real, null, rd + 1);
  }
  const m = cloudMean(cloud);
  console.log(`     learned: muG ${m.muG.toFixed(2)} (truth 0.60), round ${m.round.toFixed(3)} (truth 0.12), rest ${m.rest.toFixed(2)} (truth 0.25)`);
  ok(llL / 8 > llE / 8, `predictions fit better after learning (avg log-lik ${(llL / 8).toFixed(2)} late vs ${(llE / 8).toFixed(2)} early); rounds 17-24 right ${rightLate}/${nLate}`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
