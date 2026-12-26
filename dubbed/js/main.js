import { DubPlayer, openMic, rollTake, polish, toBuffer, decodeOld, unlock, seek, PRE, POST } from './sync.js?v=1';
import { Band, TAPE } from './band.js?v=2';
import * as store from './store.js?v=1';

const $ = id => document.getElementById(id), video = $('video'), body = document.body;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k of kids) n.append(k); return n; };
const uid = () => Math.random().toString(36).slice(2, 9), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mmss = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const MAX_LEN = 180, SAVE_MAX = 140e6;

let P = null;            // the project: { name, dur, ar, cast:[{id,name,color}], lines:[{id,who,start,end,text}], keepOld }
let takes = {};          // line id -> { pcm, sr, at }
let old = null;          // the clip's own sound, decoded (null if this browser can't)
let nudge = 0; try { nudge = clamp(+localStorage.getItem('dubbed-nudge') || 0, -0.4, 0.4); } catch (e) { }
const player = new DubPlayer(video), band = new Band($('band'));
const who = id => P.cast.find(c => c.id === id) || P.cast[0], tapeOf = c => TAPE[c.color % TAPE.length];
const sorted = () => [...P.lines].sort((a, b) => a.start - b.start);
const buf = id => { const t = takes[id]; return t && (t.buffer ||= toBuffer(t.pcm, t.sr)); };
const takeList = () => P.lines.filter(l => takes[l.id]).map(l => ({ id: l.id, at: takes[l.id].at, buffer: buf(l.id) }));
const gate = l => [l.start - 0.08, l.end + 0.1];

// ---------- saving ----------
let saveT = 0; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.put('project', JSON.parse(JSON.stringify(P))).catch(() => { }), 250); };
const saveTake = id => store.put('take-' + id, takes[id] ? { pcm: takes[id].pcm, sr: takes[id].sr, at: takes[id].at } : null).catch(() => { });

// ---------- screens ----------
let screen = 'home'; const enter = {}, leave = {};
const TITLES = { cast: "Who's in it?", mark: 'Hold while they talk', lines: 'What do they say?', booth: 'Recording booth', roll: 'Recording booth', play: 'Playback' };
const BACK = { cast: 'home', mark: 'cast', lines: 'mark', booth: 'home', roll: 'booth', play: 'booth' };
function go(name) {
  leave[screen]?.(); player.stop(); video.pause(); video.playbackRate = 1; screen = name; $('app').dataset.s = name;
  $('home').hidden = name !== 'home'; $('app').hidden = name === 'home';
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== name; });
  $('monitor').classList.toggle('big', name === 'play'); $('sign').hidden = !(name === 'booth' || name === 'roll');
  $('vtag').hidden = $('count').hidden = $('streamer').hidden = true; body.classList.remove('air');
  if (name !== 'home') { $('title').textContent = TITLES[name]; $('title').focus({ preventScroll: true }); }
  enter[name]?.();
}
$('back').onclick = () => go(BACK[screen]);
const busy = t => { $('busy').hidden = !t; $('busy').textContent = t || ''; };

// ---------- home: load a clip ----------
let url = null;
function showVideo(blob) {
  return new Promise((res, rej) => {
    if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(blob);
    const t = setTimeout(() => done(new Error('slow')), 20000);
    const done = e => { clearTimeout(t); video.onloadeddata = video.onloadedmetadata = video.onerror = null; e ? rej(e) : res(); };
    video.onloadedmetadata = () => { video.currentTime = 0.001; if (video.readyState >= 2) done(); else setTimeout(() => done(), 1500); };
    video.onloadeddata = () => done(); video.onerror = () => done(new Error('cannot play')); video.muted = true; video.src = url; video.load();
  });
}
async function openClip(blob, project, keepTakes) {
  old = null; await showVideo(blob);
  const dur = video.duration; if (!(dur > 0.5) || !isFinite(dur)) throw new Error('cannot play');
  if (dur > MAX_LEN) throw Object.assign(new Error('long'), { dur });
  P = project; P.dur = dur; P.ar = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9; $('monitor').style.setProperty('--ar', P.ar);
  if (!keepTakes) takes = {};
  const ab = await blob.arrayBuffer(); old = await decodeOld(ab); peaks = null;
  return ab;
}
async function fresh(blob, project, next) {
  busy('Loading the video'); $('homeWarn').textContent = '';
  try {
    const ab = await openClip(blob, project);
    store.wipe().then(() => ab.byteLength <= SAVE_MAX ? store.put('clip', { ab, type: blob.type }) : null).then(save).catch(() => { });
    go(next);
  } catch (e) {
    $('homeWarn').textContent = e.message === 'long' ? `That video is ${Math.floor(e.dur / 60)}:${String(Math.floor(e.dur % 60)).padStart(2, '0')} long. Trim it to under 3 minutes in Photos, then pick it again.` : "This phone can't play that video. Try a different one, or an MP4.";
  } finally { busy(); }
}
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; unlock(); fresh(f, { name: f.name.replace(/\.[^.]+$/, ''), cast: [{ id: uid(), name: '', color: 0 }, { id: uid(), name: '', color: 1 }], lines: [], keepOld: true }, 'cast'); };
$('pickKey').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
$('practice').onclick = async () => {
  unlock(); busy('Loading the clip');
  try { const [v, j] = await Promise.all([fetch('clip/practice.mp4').then(r => { if (!r.ok) throw 0; return r.blob(); }), fetch('clip/practice.json').then(r => r.json())]); await fresh(v, { ...j, keepOld: true }, 'booth'); }
  catch (e) { busy(); $('homeWarn').textContent = "The practice clip didn't load. Check your internet and try again."; }
};
enter.home = async () => {
  const r = $('resume'); r.hidden = true;
  try {
    const p = await store.get('project'); if (!p || !(await store.get('clip'))) return;
    r.replaceChildren('Keep going', el('small', { textContent: p.name || 'Your last clip' })); r.hidden = false; $('pickKey').classList.add('dark');
    r.onclick = async () => {
      unlock(); busy('Loading the video');
      try {
        const c = await store.get('clip'); takes = {};
        for (const l of p.lines) { const t = await store.get('take-' + l.id); if (t) takes[l.id] = t; }
        await openClip(new Blob([c.ab], { type: c.type || 'video/mp4' }), p, true); go(p.lines.length ? 'booth' : 'cast');
      } catch (e) { $('homeWarn').textContent = "Your last clip didn't open. Pick the video again."; } finally { busy(); }
    };
  } catch (e) { }
};

// ---------- cast ----------
function drawCast() {
  $('castList').replaceChildren(...P.cast.map((c, i) => {
    const inp = el('input', { value: c.name, placeholder: `Character ${i + 1}`, maxLength: 18, autocomplete: 'off', enterKeyHint: 'done' }); inp.setAttribute('aria-label', `Name of character ${i + 1}`);
    inp.oninput = () => { c.name = inp.value; save(); }; inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
    const row = el('div', { className: 'who' }, inp); row.style.setProperty('--t', tapeOf(c));
    if (P.cast.length > 1) { const x = el('button', { innerHTML: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg>' }); x.setAttribute('aria-label', `Remove character ${i + 1}`); x.onclick = () => { P.cast.splice(i, 1); P.lines = P.lines.filter(l => l.who !== c.id); save(); drawCast(); }; row.append(x); }
    return row;
  }));
  $('addWho').hidden = P.cast.length >= 6;
}
enter.cast = () => { drawCast(); $('castPlay').textContent = 'Play the clip'; };
$('addWho').onclick = () => { const used = P.cast.map(c => c.color); P.cast.push({ id: uid(), name: '', color: [0, 1, 2, 3, 4, 5].find(i => !used.includes(i)) ?? 0 }); save(); drawCast(); $('castList').lastChild.querySelector('input').focus(); };
$('castPlay').onclick = () => { if (!video.paused) { video.pause(); $('castPlay').textContent = 'Play the clip'; return; } video.muted = false; if (video.ended || video.currentTime > P.dur - 0.1) video.currentTime = 0; video.play(); $('castPlay').textContent = 'Pause'; };
video.addEventListener('ended', () => { $('castPlay').textContent = 'Play the clip'; });
$('castNext').onclick = () => { P.cast.forEach((c, i) => { c.name = c.name.trim() || `Character ${i + 1}`; }); save(); go('mark'); };

// ---------- mark who talks when ----------
let peaks = null, held = new Map(), undo = [], slow = false, raf = 0;
const lanes = $('lanes'), LAG = 0.14;    // people press a beat after they hear it
function wave(n) {
  if (peaks?.length === n) return peaks; if (!old) return null; peaks = new Float32Array(n);
  const d = old.getChannelData(0), s = d.length / n; let m = 0; for (let i = 0; i < n; i++) { let p = 0; for (let j = Math.floor(i * s), e = Math.floor((i + 1) * s); j < e; j += 8) p = Math.max(p, Math.abs(d[j])); peaks[i] = p; m = Math.max(m, p); }
  for (let i = 0; i < n; i++) peaks[i] /= m || 1; return peaks;
}
function drawLanes() {
  const dpr = Math.min(3, devicePixelRatio || 1), w = lanes.clientWidth, h = lanes.clientHeight; if (!w) return;
  if (lanes.width !== Math.round(w * dpr)) { lanes.width = Math.round(w * dpr); lanes.height = Math.round(h * dpr); }
  const x = lanes.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const X = t => t / P.dur * w, wv = wave(Math.floor(w / 3)); x.fillStyle = '#55615b'; if (wv) wv.forEach((p, i) => { const q = Math.max(1, p * (h - 14) / 2); x.fillRect(i * 3, h / 2 - q, 2, q * 2); });
  const n = P.cast.length, lh = (h - 8) / n;
  P.cast.forEach((c, i) => {
    x.fillStyle = tapeOf(c); for (const l of P.lines) if (l.who === c.id) x.fillRect(X(l.start), 4 + i * lh + 1, Math.max(3, X(l.end) - X(l.start)), lh - 2);
    if (held.has(c.id)) { const s = held.get(c.id); x.fillRect(X(s), 4 + i * lh + 1, Math.max(3, X(video.currentTime) - X(s)), lh - 2); }
  });
  x.fillStyle = '#fff8e4'; x.fillRect(X(video.currentTime) - 1.5, 0, 3, h);
}
function lift(id) {
  if (!held.has(id)) return; const s = held.get(id); held.delete(id); const r = video.playbackRate || 1;
  const a = clamp(s, 0, P.dur), b = clamp(video.ended ? P.dur : video.currentTime - 0.08 * r, 0, P.dur); $('pads').querySelector(`[data-id="${id}"]`)?.classList.remove('on');
  if (b - a < 0.22) return; undo.push(JSON.stringify(P.lines)); let text = '';
  P.lines = P.lines.flatMap(l => {          // marking over an old block replaces it
    if (l.who !== id || l.end <= a || l.start >= b) return [l]; const over = Math.min(b, l.end) - Math.max(a, l.start);
    if (over > 0.35 * (l.end - l.start)) { text ||= l.text; return []; } return [l.start < a ? { ...l, end: a - 0.02 } : { ...l, start: b + 0.02 }];
  });
  P.lines.push({ id: uid(), who: id, start: +a.toFixed(3), end: +b.toFixed(3), text }); save(); markState();
}
function markState() { $('markNext').disabled = !P.lines.length; $('mUndo').disabled = !undo.length; const n = P.lines.length; $('markNext').textContent = n ? `Next: type ${n === 1 ? 'the line' : `the ${n} lines`}` : 'Next'; }
enter.mark = () => {
  held.clear(); undo = []; slow = false; $('mSlow').setAttribute('aria-pressed', 'false'); $('mSlow').textContent = 'Slow'; video.currentTime = 0; const a = P.cast[0].name;
  $('markSay').textContent = `Press Play. Each time ${a} talks, hold ${a}'s button. Let go when they stop.`;
  const pads = $('pads'); pads.className = 'pads n' + P.cast.length;
  pads.replaceChildren(...P.cast.map((c, i) => {
    const t = el('span', { className: 'tape' }, el('span', { textContent: c.name })), b = el('button', { className: 'pad' }, t, el('span', { textContent: 'Hold' })); b.dataset.id = c.id; b.style.setProperty('--t', tapeOf(c));
    const down = e => { e.preventDefault(); if (video.paused) { $('markSay').textContent = 'Press Play first, then hold the button while they talk.'; return; } try { b.setPointerCapture?.(e.pointerId); } catch (_) { } held.set(c.id, video.currentTime - LAG * video.playbackRate); b.classList.add('on'); };
    b.onpointerdown = down; b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => lift(c.id); b.oncontextmenu = e => e.preventDefault();
    return b;
  }));
  markState(); const loop = () => { if (screen !== 'mark') return; drawLanes(); $('mPlay').textContent = video.paused ? 'Play' : 'Pause'; raf = requestAnimationFrame(loop); }; loop();
};
leave.mark = () => { [...held.keys()].forEach(lift); cancelAnimationFrame(raf); };
$('mPlay').onclick = () => { if (!video.paused) return video.pause(); video.muted = false; video.playbackRate = slow ? 0.5 : 1; if (video.ended || video.currentTime > P.dur - 0.1) video.currentTime = 0; video.play(); };
$('mSlow').onclick = () => { slow = !slow; video.playbackRate = slow ? 0.5 : 1; $('mSlow').textContent = slow ? 'Normal' : 'Slow'; $('mSlow').setAttribute('aria-pressed', slow); };
$('mUndo').onclick = () => { if (undo.length) { P.lines = JSON.parse(undo.pop()); save(); markState(); } };
video.addEventListener('ended', () => { if (screen === 'mark') [...held.keys()].forEach(lift); }); video.addEventListener('pause', () => { if (screen === 'mark') [...held.keys()].forEach(lift); });
{ let drag = false; const at = e => { const r = lanes.getBoundingClientRect(); video.currentTime = clamp((e.clientX - r.left) / r.width, 0, 1) * P.dur; }; lanes.onpointerdown = e => { drag = true; try { lanes.setPointerCapture(e.pointerId); } catch (_) { } at(e); }; lanes.onpointermove = e => drag && at(e); lanes.onpointerup = lanes.onpointercancel = () => { drag = false; }; }
addEventListener('keydown', e => { if (screen !== 'mark' || e.repeat) return; const c = P.cast[+e.key - 1]; if (c && !video.paused) { held.set(c.id, video.currentTime - LAG * video.playbackRate); $('pads').querySelector(`[data-id="${c.id}"]`)?.classList.add('on'); } });
addEventListener('keyup', e => { if (screen === 'mark') { const c = P.cast[+e.key - 1]; if (c) lift(c.id); } });
$('markNext').onclick = () => go('lines');

// ---------- type the lines ----------
let hearStop = 0;
async function hear(l) { cancelAnimationFrame(hearStop); player.stop(); video.muted = false; video.playbackRate = 1; const p = video.play(); video.currentTime = Math.max(0, l.start - 0.1); try { await p; } catch (e) { return; } const f = () => { if (video.paused) return; if (!video.seeking && video.currentTime >= l.end + 0.1) return video.pause(); hearStop = requestAnimationFrame(f); }; f(); }
function drawLines() {
  $('lineList').replaceChildren(...sorted().map((l, i) => {
    const card = el('article', { className: 'card' }), t = el('textarea', { value: l.text, placeholder: 'What do they say?', rows: 1, maxLength: 220 }), when = el('em');
    const paint = () => { card.style.setProperty('--t', tapeOf(who(l.who))); when.textContent = `${mmss(l.start)} to ${mmss(l.end)}`; }; paint();
    const tight = el('p', { className: 'tight', hidden: true }), check = () => { const s = l.end - l.start; tight.hidden = l.text.trim().length / s < 24; tight.textContent = `That's a lot of words for ${s.toFixed(1)} seconds.`; }; check();
    const fit = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }; t.setAttribute('aria-label', `Words for line ${i + 1}`);
    t.oninput = () => { l.text = t.value.replace(/\n/g, ' '); fit(); check(); save(); }; setTimeout(fit);
    const sel = el('select', {}, ...P.cast.map(c => el('option', { value: c.id, textContent: c.name, selected: c.id === l.who }))); sel.setAttribute('aria-label', 'Who says it'); sel.onchange = () => { l.who = sel.value; paint(); save(); };
    const trim = el('div', { className: 'trim', hidden: true }); const mv = (k, d) => { const v = clamp(l[k] + d, 0, P.dur); if (k === 'start' ? l.end - v < 0.25 : v - l.start < 0.25) return; l[k] = +v.toFixed(3); if (takes[l.id]) { delete takes[l.id]; saveTake(l.id); } paint(); save(); hear(l); };
    for (const [k, n] of [['start', 'Starts'], ['end', 'Ends']]) trim.append(el('span', { textContent: n }), el('button', { className: 'mini soft', textContent: 'Earlier', onclick: () => mv(k, -0.1) }), el('button', { className: 'mini soft', textContent: 'Later', onclick: () => mv(k, 0.1) }));
    const del = el('button', { className: 'mini soft', textContent: 'Delete', onclick: () => { P.lines = P.lines.filter(q => q !== l); delete takes[l.id]; saveTake(l.id); save(); drawLines(); } });
    card.append(el('header', {}, sel, when), t, tight, el('footer', {}, el('button', { className: 'mini', textContent: 'Hear it', onclick: () => hear(l) }), el('button', { className: 'mini soft', textContent: 'Fix timing', onclick: () => { trim.hidden = !trim.hidden; } }), del), trim); return card;
  }));
  $('linesNext').disabled = !P.lines.length;
}
enter.lines = drawLines; $('linesNext').onclick = () => go('booth');

// ---------- booth: pick a voice ----------
enter.booth = () => {
  const left = P.lines.filter(l => !takes[l.id]).length;
  $('boothSay').textContent = left === 0 ? 'Every line is recorded. Go watch it.' : left === P.lines.length ? 'Pick a voice. You record one line at a time, and you can redo any of them.' : `${left} ${left === 1 ? 'line' : 'lines'} left to record.`;
  $('strips').replaceChildren(...P.cast.filter(c => P.lines.some(l => l.who === c.id)).map(c => {
    const L = sorted().filter(l => l.who === c.id), n = L.filter(l => takes[l.id]).length, t = el('span', { className: 'tape' }, el('span', { textContent: c.name }));
    const b = el('button', { className: 'strip' }, t, el('span', { className: 'done' }, n === L.length ? 'All done' : `${n} of ${L.length} done`, el('span', { className: 'leds' }, ...L.map(l => el('i', { className: takes[l.id] ? 'on' : '' }))))); b.style.setProperty('--t', tapeOf(c));
    b.onclick = () => { R.list = L; R.i = Math.max(0, L.findIndex(l => !takes[l.id])); go('roll'); }; return b;
  }));
  $('watch').disabled = left === P.lines.length; $('watch').textContent = left && left < P.lines.length ? 'Watch what you have' : 'Watch it';
  if (P.lines.length) seek(video, sorted()[0].start);
};
$('watch').onclick = () => { unlock(); go('play'); startPlay(0); }; $('editClip').onclick = () => go('cast');

// ---------- booth: record a line ----------
const R = { list: [], i: 0, state: 'idle', tok: 0 }; let vuNow = 0, vuTo = 0, vuRaf = 0;
{ // the needle meter
  const A = db => (-46 + (db + 20) / 23 * 92) * Math.PI / 180, pt = (db, r) => [100 + Math.sin(A(db)) * r, 122 - Math.cos(A(db)) * r].map(v => v.toFixed(1)).join(' '); let s = '<rect width="200" height="118" rx="8" fill="#f1e2b8"/><path d="M' + pt(-20, 82) + ' A82 82 0 0 1 ' + pt(0, 82) + '" fill="none" stroke="#221d18" stroke-width="2.5"/><path d="M' + pt(0, 80) + ' A80 80 0 0 1 ' + pt(3, 80) + '" fill="none" stroke="#c42015" stroke-width="7"/>';
  for (const d of [-20, -10, -7, -5, -3, 0, 3]) s += `<path d="M${pt(d, 82)} L${pt(d, 91)}" stroke="${d >= 0 ? '#c42015' : '#221d18'}" stroke-width="2.2"/><text x="${pt(d, 99).split(' ')[0]}" y="${pt(d, 99).split(' ')[1]}" font-family="National Park" font-weight="600" font-size="12" text-anchor="middle" fill="${d >= 0 ? '#a81a10' : '#221d18'}">${Math.abs(d)}</text>`;
  $('vu').innerHTML = s + '<g id="needle"><path d="M100 122 L100 36" stroke="#221d18" stroke-width="2.4"/></g><path d="M62 118a38 30 0 0 1 76 0z" fill="#2a302d"/>'; }
const vuLoop = () => { if (screen !== 'roll') return; vuNow += (vuTo - vuNow) * (vuTo > vuNow ? 0.22 : 0.1); const db = clamp(20 * Math.log10(Math.max(1e-5, vuNow / 0.1)), -22, 4); $('needle').setAttribute('transform', `rotate(${(-46 + (db + 20) / 23 * 92).toFixed(1)} 100 122)`); vuRaf = requestAnimationFrame(vuLoop); };
const foot = (...b) => $('rollFoot').replaceChildren(...b), key = (t, cls, f) => el('button', { className: 'key ' + cls, textContent: t, onclick: f });
const bandAt = t => band.draw(t, P.lines, R.list[R.i], l => tapeOf(who(l.who)));
async function idle() {
  const l = R.list[R.i], c = who(l.who), has = !!takes[l.id]; R.state = 'idle'; const tok = ++R.tok; vuTo = 0; body.classList.remove('air'); $('count').hidden = $('streamer').hidden = $('vtag').hidden = true; $('back').disabled = false;
  $('rollWho').style.setProperty('--t', tapeOf(c)); $('rollWho').firstChild.textContent = c.name; $('rollNo').textContent = `Line ${R.i + 1} of ${R.list.length}`; $('prevLine').disabled = R.i === 0; $('nextLine').disabled = R.i === R.list.length - 1; $('prevLine').hidden = $('nextLine').hidden = false;
  $('read').textContent = l.text.trim() || 'Say anything you want here.'; $('read').classList.toggle('long', l.text.length > 56);
  $('rollSay').textContent = has ? 'You already recorded this one. You can do it again.' : 'You get three beeps. Then say each word as it crosses the red line.';
  foot(key('Hear the original', 'dark', () => { unlock(); original(l); }), key(has ? 'Record again' : 'Record', 'rec', record)); bandAt(l.start - 0.12); await seek(video, l.start); if (tok === R.tok) bandAt(l.start - 0.12);
}
function original(l) { $('vtag').textContent = 'The original'; $('vtag').hidden = false; const done = () => { $('vtag').hidden = true; if (R.state === 'idle') { bandAt(l.start - 0.12); seek(video, l.start); } }; player.play({ from: Math.max(0, l.start - 0.5), to: l.end + 0.25, old, onTick: bandAt, onEnd: done }); }
async function record() {
  const l = R.list[R.i], tok = ++R.tok; unlock(); player.stop(); R.state = 'rec'; $('rollWarn').textContent = ''; $('vtag').hidden = true; $('prevLine').hidden = $('nextLine').hidden = true;
  $('rollSay').textContent = 'If your phone asks for the microphone, tap Allow.'; foot(key('Cancel', 'dark', () => idle())); let mic = null;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NoMic' });
    mic = await openMic(); if (tok !== R.tok) return mic.close();
    $('rollSay').textContent = 'Get ready.'; const st = $('streamer'), ct = $('count'), W = $('monitor').clientWidth;
    const raw = await rollTake({ video, line: l, mic, cancelled: () => tok !== R.tok, onFrame: ({ t, left, level }) => {
      vuTo = level; bandAt(t); const pre = left > 0 && left <= 3; st.hidden = ct.hidden = !pre; if (pre) { st.style.transform = `translateX(${((1 - left / 3) * W).toFixed(1)}px)`; const n = String(Math.ceil(left)); if (ct.textContent !== n) ct.textContent = n; }
      const live = left <= 0.02 && t < l.end + POST; if (live !== body.classList.contains('air')) { body.classList.toggle('air', live); $('rollSay').textContent = live ? 'You\'re on. Go!' : 'Got it.'; }
    } });
    mic.close(); mic = null; body.classList.remove('air'); vuTo = 0; if (!raw || tok !== R.tok) return;
    const c = polish(raw.pcm, raw.sr); if (c.silent) throw Object.assign(new Error(), { name: 'Silent' });
    review(l, { pcm: c.pcm, sr: raw.sr, at: raw.at }, tok);
  } catch (e) {
    mic?.close(); if (tok !== R.tok) return; await idle();
    $('rollWarn').textContent = e.name === 'NotAllowedError' ? 'The microphone is blocked. In Safari, tap the button next to the web address, open Website Settings, and set Microphone to Allow. Then try again.' : e.name === 'NotFoundError' || e.name === 'NoMic' ? "This browser can't use a microphone. Open this page in Safari or Chrome." : e.name === 'Silent' || e.name === 'NoSound' ? "I couldn't hear anything. Make sure nothing is covering the mic, then try again." : 'That recording didn\'t work. Try it again.';
  }
}
function review(l, take, tok) {
  R.state = 'review'; const b = toBuffer(take.pcm, take.sr);
  const hearIt = () => { $('rollSay').textContent = 'Here\'s how it sounds.'; player.play({ from: Math.max(0, l.start - 0.9), to: l.end + POST + 0.1, takes: [...takeList().filter(t => t.id !== l.id), { id: l.id, at: take.at, buffer: b }], gates: [...P.lines.filter(q => takes[q.id]), l].map(gate), old, silentOld: !P.keepOld, nudge, onTick: bandAt, onEnd: () => { if (tok === R.tok) $('rollSay').textContent = 'Keep it, or do it again?'; } }); };
  foot(key('Do it again', 'dark', record), key('Hear it', 'dark', () => { unlock(); hearIt(); }), key('Keep it', '', () => { player.stop(); takes[l.id] = { ...take, buffer: b }; saveTake(l.id); const nx = R.list.findIndex((q, i) => i > R.i && !takes[q.id]); const any = nx >= 0 ? nx : R.list.findIndex(q => !takes[q.id]); if (any < 0) go('booth'); else { R.i = any; idle(); } })); hearIt();
}
enter.roll = () => { $('rollWarn').textContent = ''; document.fonts.load('700 30px "Shantell Sans"').finally(() => { if (screen === 'roll' && R.state === 'idle') bandAt(R.list[R.i].start - 0.12); }); idle(); vuLoop(); };
leave.roll = () => { R.tok++; cancelAnimationFrame(vuRaf); body.classList.remove('air'); };
$('prevLine').onclick = () => { player.stop(); $('rollWarn').textContent = ''; R.i--; idle(); }; $('nextLine').onclick = () => { player.stop(); $('rollWarn').textContent = ''; R.i++; idle(); };

// ---------- playback ----------
let pos = 0;
const nudgeText = () => { $('nOut').textContent = Math.abs(nudge) < 0.005 ? 'Normal' : `${Math.abs(nudge).toFixed(2)}s ${nudge < 0 ? 'early' : 'late'}`; };
enter.play = () => { pos = 0; $('scrub').max = P.dur; $('scrub').value = 0; $('keepOld').checked = P.keepOld !== false; nudgeText(); $('pPlay').textContent = 'Play'; const n = P.lines.filter(l => !takes[l.id]).length; $('playWarn').textContent = n ? `${n} ${n === 1 ? "line isn't" : "lines aren't"} recorded yet, so you'll hear the original there.` : ''; };
function startPlay(from) { $('pPlay').textContent = 'Stop'; const done = P.lines.filter(l => takes[l.id]); player.play({ from, takes: takeList(), gates: P.keepOld !== false ? done.map(gate) : fullGates(), old, nudge, onTick: t => { pos = t; if (!scrubbing) $('scrub').value = t; }, onEnd: e => { pos = 0; $('pPlay').textContent = e ? 'Play' : 'Play again'; } }); }
// with the old sound off, only lines nobody has recorded yet still play their original voice
function fullGates() { const open = sorted().filter(l => !takes[l.id]), g = []; let a = -1; for (const l of open) { if (l.start - 0.05 > a) g.push([a, l.start - 0.05]); a = Math.max(a, l.end + 0.05); } g.push([a, P.dur + 5]); return g; }
let scrubbing = false; const again = () => { if (player.playing) startPlay(clamp(pos, 0, P.dur)); };
$('pPlay').onclick = () => { unlock(); if (player.playing) { player.stop(); $('pPlay').textContent = 'Play'; } else startPlay(pos > P.dur - 0.3 ? 0 : pos); };
$('scrub').oninput = e => { scrubbing = true; pos = +e.target.value; if (player.playing) { player.stop(); $('pPlay').textContent = 'Play'; } video.currentTime = pos; }; $('scrub').onchange = () => { scrubbing = false; };
$('keepOld').onchange = e => { P.keepOld = e.target.checked; save(); unlock(); again(); };
const setNudge = d => { nudge = clamp(Math.round((nudge + d) * 100) / 100, -0.4, 0.4); try { localStorage.setItem('dubbed-nudge', nudge); } catch (e) { } nudgeText(); unlock(); again(); };
$('nEarly').onclick = () => setNudge(-0.04); $('nLate').onclick = () => setNudge(0.04);
$('redoSome').onclick = () => go('booth'); $('newClip').onclick = () => go('home');
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (screen === 'roll' && R.state === 'rec') idle(); player.stop(); video.pause(); if (screen === 'play') $('pPlay').textContent = 'Play'; } });
addEventListener('resize', () => { if (screen === 'roll' && R.state === 'idle') bandAt(R.list[R.i].start - 0.12); });
if (new URLSearchParams(location.search).has('test')) window.__d = { get P() { return P; }, get takes() { return takes; }, get old() { return old; }, player, R, go, video };
enter.home();
