// node cupped/test/stress.test.mjs : the hard real-world cases from a top-down phone
import { Background, foreground, blobs, dieCandidates, readPips, findCup, trackCup, blockMeans, motion } from '../js/see.js';
import { makeImg, table, drawDie, drawCup, drawShadow, drawHandTop, finish, reseed, half, TABLES } from './render.mjs';

let fails = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
const FW = 640, FH = 360, DIE = 26, CUPR = 76; // full-res frame; the game works on half of it
// crop like See.crop: full-res square around a work-coords point, resized to 112
function crop(full, cx, cy, halfW, out = 112) {
  const o = makeImg(out, out), s = 2 * halfW * 2 / out;
  for (let y = 0; y < out; y++) for (let x = 0; x < out; x++) {
    const sx = Math.min(FW - 1, Math.max(0, Math.round((cx - halfW) * 2 + x * s))), sy = Math.min(FH - 1, Math.max(0, Math.round((cy - halfW) * 2 + y * s)));
    for (let j = 0; j < 4; j++) o.data[(y * out + x) * 4 + j] = full.data[(sy * FW + sx) * 4 + j];
  }
  return o;
}
function scene({ tk = 'wood', noise = 8, jitter = 0.8, bump = [0, 0], die = null, cup = null, hand = null, extra = null, gain = 1 }) {
  const jx = (Math.random() - 0.5) * 2 * jitter + bump[0], jy = (Math.random() - 0.5) * 2 * jitter + bump[1];
  const img = makeImg(FW, FH); table(img, tk, jx, jy);
  if (extra) for (const e of extra) drawDie(img, { ...e, x: e.x + jx, y: e.y + jy, size: DIE });
  if (die) drawDie(img, { ...die, x: die.x + jx, y: die.y + jy, size: DIE });
  if (cup) { drawShadow(img, { x: cup.x + jx + 8, y: cup.y + jy + 6, r: CUPR, k: 0.65 }); drawCup(img, { x: cup.x + jx, y: cup.y + jy, r: CUPR, color: cup.color }); }
  if (hand) drawHandTop(img, { x: hand.x + jx, y: hand.y + jy, r: CUPR, skin: hand.skin });
  finish(img, { sigma: noise, gain });
  return img;
}
function scan(opts) { const bg = new Background(); for (let i = 0; i < 8; i++) bg.add(half(scene(opts))); return bg; }

console.log('Scanning with a noisy, slightly wobbly camera');
{
  reseed(3); let worstStill = 0, leastMoved = 99;
  for (let k = 0; k < 6; k++) {
    const a = half(scene({ noise: 9 })), b = half(scene({ noise: 9 })), c = half(scene({ noise: 9, bump: [10 + k * 2, -6] }));
    worstStill = Math.max(worstStill, motion(blockMeans(a), blockMeans(b))); leastMoved = Math.min(leastMoved, motion(blockMeans(a), blockMeans(c)));
  }
  ok(worstStill < 1.2 && leastMoved > 1.2, `with heavy camera grain a resting phone stays under the 1.2 "still" line (worst ${worstStill.toFixed(2)}); a hand-held wobble of 10+ px goes over it (least ${leastMoved.toFixed(2)})`);
}
for (const tk of ['wood', 'beige', 'grey']) {
  reseed(10); const bg = scan({ tk, noise: 8 });
  const f = foreground(half(scene({ tk, noise: 8, gain: 0.93 })), bg), B = blobs(f.mask, f.w, f.h, 6);
  const fp = f.mask.reduce((s, v) => s + v, 0) / f.mask.length;
  ok(fp < 0.003 && dieCandidates(B.list).length === 0, `${tk}: empty table with grain σ8, 1-px wobble and exposure drift: ${(fp * 100).toFixed(2)}% false pixels, no die-like blobs`);
  const g = foreground(half(scene({ tk, noise: 8, bump: [4, -3] })), bg), fp2 = g.mask.reduce((s, v) => s + v, 0) / g.mask.length;
  ok(fp2 < 0.01, `${tk}: phone bumped 2 px (work res): shift found (${g.shift.dx},${g.shift.dy}), ${(fp2 * 100).toFixed(2)}% false pixels`);
}

console.log('Finding the real die, not ghosts');
{
  reseed(20);
  // a die was already on the table during the scan (at 200,120); the player moves it to 330,190
  const bg = scan({ tk: 'wood', die: { x: 200, y: 120, n: 3 } });
  const full = scene({ tk: 'wood', die: { x: 330, y: 190, n: 5, rot: 0.1 } }), f = foreground(half(full), bg), B = blobs(f.mask, f.w, f.h, 6);
  const cands = dieCandidates(B.list, { maxArea: f.w * f.h * 0.03 });
  const reads = cands.slice(0, 4).map(c => ({ c, r: readPips(crop(full, c.cx, c.cy, Math.max(c.bw, c.bh) * 1.05 + 2)) }));
  const good = reads.filter(x => x.r.ok);
  ok(cands.length >= 2, `the empty spot the die left behind shows up too (${cands.length} candidates)`);
  ok(good.length === 1 && Math.hypot(good[0].c.cx - 165, good[0].c.cy - 95) < 3 && good[0].r.n === 5, `only the real die reads as a die (pips: ${reads.map(x => x.r.ok ? x.r.n : '–').join(', ')})`);
}

console.log('Cup with a hand on top that matches the table colour');
const skins = { wood: [158, 104, 64], beige: [200, 176, 146] };
for (const tk of ['wood', 'beige']) for (const cupCol of [[205, 32, 44], [240, 240, 236]]) {
  reseed(30); const bg = scan({ tk, noise: 7 });
  const name = `${tk} table, ${cupCol[0] > 230 ? 'white' : 'red'} cup`;
  const C0 = [320, 180];
  const f0 = foreground(half(scene({ tk, noise: 7, cup: { ...{ x: C0[0], y: C0[1] }, color: cupCol }, hand: { x: C0[0], y: C0[1], skin: skins[tk] } })), bg);
  const c = findCup(f0.mask, f0.w, f0.h, [160, 90], 13);
  ok(c && c.ok && Math.hypot(c.x - 160, c.y - 90) < 3 && Math.abs(c.r - 38) < 4, `${name}: found from straight above (centre err ${c ? Math.hypot(c.x - 160, c.y - 90).toFixed(1) : '–'} px, r ${c ? c.r.toFixed(1) : '–'} vs 38, rim seen ${c ? Math.round(c.cov * 100) : 0}%)`);
  let pos = [160, 90], v = [0, 0], worst = 0, sum = 0, lost = 0;
  for (let i = 1; i <= 75; i++) {
    const t = i / 30, x = 320 + Math.sin(t * 3.0) * 150, y = 180 + Math.sin(t * 4.1) * 55;
    const f = foreground(half(scene({ tk, noise: 7, jitter: 1, cup: { x, y, color: cupCol }, hand: { x, y, skin: skins[tk] }, gain: 1 + Math.sin(t) * 0.07 })), bg);
    const r = trackCup(f.mask, f.w, f.h, [pos[0] + v[0], pos[1] + v[1]], c ? c.r : 38);
    if (r.cov < 0.25) lost++;
    v = [r.x - pos[0], r.y - pos[1]]; pos = [r.x, r.y];
    const e = Math.hypot(r.x - x / 2, r.y - y / 2); worst = Math.max(worst, e); sum += e;
  }
  ok(worst < 4 && lost === 0, `${name}: tracked while sliding fast with a wobbly camera: mean ${(sum / 75).toFixed(1)} px, worst ${worst.toFixed(1)} px (${(worst / 13).toFixed(2)} die widths), lost ${lost}`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
