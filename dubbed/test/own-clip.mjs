// Second check: picking your own video, marking, typing, a blocked mic, bad files and Chrome's built-in fake mic.
import { createRequire } from 'module'; const puppeteer = createRequire(process.env.PPTR || import.meta.url)('puppeteer-core');
const OUT = process.env.OUT || '/tmp', DIR = process.env.CLIPS, URL_ = 'http://localhost:8130/dubbed/?test', sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.WAV ? [`--use-file-for-fake-audio-capture=${process.env.WAV}`] : [])] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.setViewport({ width: 390, height: 750, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const shot = n => p.screenshot({ path: `${OUT}/${n}.png` }), vis = s => p.waitForFunction(s => !document.getElementById(s).hidden, { timeout: 15000 }, s);
const warn = id => p.evaluate(id => document.getElementById(id).textContent, id);
await p.goto(URL_); await sleep(800); const up = await p.$('#file');
await up.uploadFile(`${DIR}/bad.mp4`); await sleep(1500); console.log('bad file  ->', await warn('homeWarn')); await shot('b0-bad');
await up.uploadFile(`${DIR}/long.mp4`); await sleep(2500); console.log('long file ->', await warn('homeWarn'));
await up.uploadFile(`${DIR}/portrait.mp4`); await vis('cast'); await sleep(500);
await p.type('.who:nth-child(1) input', 'Angry Guy'); await p.type('.who:nth-child(2) input', 'Calm Guy'); await shot('b1-cast');
await p.click('#castNext'); await vis('mark'); await sleep(400);
// scripted holds: press and release each pad at known video times
const want = [[0, 1.0, 2.2], [1, 2.8, 4.0], [0, 4.6, 5.6]];
await p.click('#mPlay'); for (const [i, a, z] of want) {
  const r = await p.evaluate(i => { const q = document.querySelectorAll('.pad')[i].getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }, i); const at = t => p.waitForFunction(t => document.getElementById('video').currentTime >= t, { polling: 'raf', timeout: 15000 }, t);
  await p.mouse.move(...r); await at(a); await p.mouse.down(); if (i) { await sleep(500); await shot('b2-mark'); } await at(z); await p.mouse.up();
}
await sleep(300); console.log('marked    ->', JSON.stringify(await p.evaluate(() => __d.P.lines.map(l => [__d.P.cast.findIndex(c => c.id === l.who), l.start, l.end]))), 'wanted', JSON.stringify(want));
await shot('b3-marked'); await p.click('#markNext'); await vis('lines'); await sleep(300);
await p.type('.card:nth-child(1) textarea', 'You ate my last mozzarella stick and you looked me in the eye while you did it.'); await p.type('.card:nth-child(2) textarea', 'I was hungry.'); await p.evaluate(() => [...document.querySelectorAll('.card:nth-child(2) .mini')].find(b => b.textContent === 'Fix timing').click()); await sleep(200); await shot('b4-lines');
await p.click('#linesNext'); await vis('booth'); await sleep(300); await shot('b5-booth'); await p.click('.strip'); await sleep(500); await shot('b6-roll');
const press = t => p.evaluate(t => [...document.querySelectorAll('#rollFoot button')].find(b => b.textContent === t)?.click(), t);
// a blocked microphone
await p.evaluate(() => { window.gum = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; }); await press('Record'); await sleep(500); console.log('mic blocked ->', await warn('rollWarn')); await shot('b7-blocked');
// cancel in the middle, then a real recording through Chrome's own fake mic
await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.gum; }); await press('Record'); await sleep(1500); await press('Cancel'); await sleep(400); console.log('cancelled ->', await p.evaluate(() => __d.R.state)); await press('Record');
await p.waitForFunction(() => document.body.classList.contains('air'), { timeout: 9000 }); await sleep(700); await shot('b8-air');
await p.waitForFunction(() => [...document.querySelectorAll('#rollFoot button')].some(b => b.textContent === 'Keep it') || document.getElementById('rollWarn').textContent, { timeout: 15000 }); console.log('real mic path ->', await warn('rollWarn') || 'recorded'); await sleep(400); await press('Keep it'); await sleep(500);
await p.click('#back'); await vis('booth'); await p.click('#watch'); await vis('play'); await sleep(1500); await shot('b9-play');
for (const [w, h] of [[390, 664], [844, 390], [1280, 800]]) { await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await sleep(300); await shot(`s-${w}`); console.log(w, 'sideways overflow:', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)); }
await p.click('#back'); await p.click('#back'); await vis('home'); for (const [w, h] of [[390, 664], [844, 390], [1280, 800]]) { await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await sleep(300); await shot(`h-${w}`); }
console.log('errors:', errs.length ? errs : 'none'); await b.close();
