// node cupped/test/color.test.mjs : coloured / shiny dice, and tap-to-pick colour finding
import { Background, foreground, blobs, dieCandidates, readPips, findByColor, dieModel } from '../js/see.js';
import { makeImg, table, drawDie, drawCup, finish, reseed, half } from './render.mjs';
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
let s0 = 9; const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
const DICE = { red: [[200, 28, 36], [245, 245, 240]], blue: [[28, 70, 205], [245, 245, 240]], green: [[38, 160, 72], [245, 245, 240]], yellow: [[238, 205, 40], [25, 25, 25]], black: [[26, 26, 30], [240, 240, 235]], purple: [[122, 40, 172], [245, 245, 240]], orange: [[242, 120, 30], [250, 250, 245]] };

console.log('Coloured and shiny dice');
{
  let right = 0, total = 0, glareRight = 0, glareTotal = 0, cleanRight = 0, cleanTotal = 0, sureWrong = 0, sureWrongG = 0; const miss = {};
  for (const [name, [body, pip]] of Object.entries(DICE)) for (const tk of ['wood', 'grey', 'beige', 'black', 'felt']) for (let n = 1; n <= 6; n++) for (let k = 0; k < 2; k++) {
    reseed(100 + total); const img = makeImg(112, 112); table(img, tk);
    const glare = k === 1 ? [(rnd() - 0.5) * 1.2, (rnd() - 0.5) * 1.2, 0.18 + rnd() * 0.15, 0.85] : null;
    drawDie(img, { x: 56 + (rnd() - 0.5) * 10, y: 56 + (rnd() - 0.5) * 10, size: 40 + rnd() * 30, rot: rnd() * 1.5, n, body, pip, light: 0.75 + rnd() * 0.4, glare });
    finish(img, { sigma: 3, blur: rnd() < 0.5 });
    const r = readPips(img); total++; const good = r.ok && r.n === n; if (good) right++; else miss[`${name}/${tk} ${n}→${r.ok ? r.n : 'x'}${glare ? ' glare' : ''}`] = 1;
    if (glare) { glareTotal++; if (good) glareRight++; if (r.ok && !good && !r.unsure) sureWrongG++; } else { cleanTotal++; if (good) cleanRight++; if (r.ok && !good && !r.unsure) sureWrong++; }
  }
  ok(cleanRight / cleanTotal >= 0.95, `7 die colours × 5 tables × all faces, matte: ${cleanRight}/${cleanTotal} read right (${(cleanRight / cleanTotal * 100).toFixed(1)}%), confidently wrong ${sureWrong}`);
  ok(sureWrongG / glareTotal < 0.2, `harsh glare spot on every die: right ${glareRight}/${glareTotal}; wrong but NOT flagged unsure only ${sureWrongG}/${glareTotal} (the rest get a "Is it a …?" check)`);
  if (right < total) console.log('     misses:', Object.keys(miss).slice(0, 10).join(', '));
}

console.log('Tap to pick, then find it by colour');
const FW = 640, FH = 360, DIE = 26;
function crop(full, cx, cy, halfW, out = 112) {
  const o = makeImg(out, out), s = 2 * halfW * 2 / out;
  for (let y = 0; y < out; y++) for (let x = 0; x < out; x++) {
    const sx = Math.min(FW - 1, Math.max(0, Math.round((cx - halfW) * 2 + x * s))), sy = Math.min(FH - 1, Math.max(0, Math.round((cy - halfW) * 2 + y * s)));
    for (let j = 0; j < 4; j++) o.data[(y * out + x) * 4 + j] = full.data[(sy * FW + sx) * 4 + j];
  }
  return o;
}
for (const [name, [body, pip]] of Object.entries(DICE)) {
  for (const tk of ['wood', 'grey']) {
    reseed(777); const scene = (die, extra) => { const img = makeImg(FW, FH); table(img, tk); if (extra) drawCup(img, extra); drawDie(img, { size: DIE, body, pip, ...die }); finish(img, { sigma: 5 }); return img; };
    // the die was on the table during the scan, so the table model can't see it at all
    const bg = new Background(); for (let i = 0; i < 6; i++) bg.add(half(scene({ x: 300, y: 200, n: 4, rot: 0.2 })));
    const f1 = scene({ x: 300, y: 200, n: 4, rot: 0.2 }), fg = foreground(half(f1), bg);
    const unseen = dieCandidates(blobs(fg.mask, fg.w, fg.h, 6).list).length === 0;
    // player taps a bit off the die (fingers are imprecise): crop around the tap, read, learn colour
    const tap = [150 + 6, 100 - 5], cr = crop(f1, tap[0], tap[1], 22), r = readPips(cr);
    const model = r.ok ? dieModel(cr, r) : null;
    // next frame: die moved somewhere else, a cup of a different colour nearby
    const f2 = scene({ x: 420, y: 140, n: 2, rot: 0.6 }, { x: 200, y: 250, r: 70, color: [200, 30, 40] });
    const found = model ? findByColor(half(f2), model, [150, 100], r.die.size * 44 / 112) : [];
    const hit = found.find(b => Math.hypot(b.cx - 210, b.cy - 70) < 4);
    let read = null; if (hit) { const c2 = crop(f2, hit.cx, hit.cy, Math.max(hit.bw, hit.bh) * 1.05 + 2); read = readPips(c2); }
    ok(unseen && r.ok && r.n === 4 && hit && read && read.ok && read.n === 2, `${name} die on ${tk}: invisible to the table model ${unseen ? '✓' : '✗'}, tap read ${r.ok ? r.n : 'x'}, found again by colour after moving ${hit ? '✓' : '✗'} and read ${read && read.ok ? read.n : 'x'}`);
  }
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
