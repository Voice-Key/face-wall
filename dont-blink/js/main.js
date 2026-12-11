// DON'T BLINK: glue for menus, eye check, lobby, first-person play, spectating and the end screen.
import * as THREE from 'three';
import { CELL, WALL_H, LIT, collide, los, toCell, center, ch, cellsOf } from './map.js';
import { World, Statue, Avatar } from './world.js';
import { Eyes } from './eyes.js';
import { Sfx } from './audio.js';
import { Sim, DIFFS, CATCH_R } from './sim.js';
import { PeerNet, LocalNet, newCode } from './net.js';

const Q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const COLORS = ['#f2c14e', '#5ccfe6', '#ff6f91', '#9be36b'];
const EYE_H = 1.62, PR = 0.32, WALK = 3.1, RUN = 5.3;
const store = { get(k, d) { try { const v = localStorage.getItem('db.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('db.' + k, JSON.stringify(v)); } catch (e) { } } };

const world = new World($('view'), { low: Q.has('lowfx') });
const eyes = new Eyes();
const sfx = new Sfx();
const cam = world.camera;

const G = {
  screen: 'menu', role: null, net: null, sim: null, myId: 'me', roster: [], diff: 'normal', code: null,
  name: store.get('name', ''), sens: store.get('sens', 0), mouse: store.get('mouse', 100), vol: store.get('vol', 80),
  eyesReady: false, pending: null, round: null, lobbyEyes: {},
};
eyes.sens = G.sens / 100; sfx.vol = G.vol / 100;

// ---------- little helpers ----------
function show(id) { for (const s of ['menu', 'setup', 'lobby', 'end', 'pause']) $(s).classList.toggle('hide', s !== id); G.screen = id; }
function toast(msg, ms = 4000) { const t = $('toast'); t.textContent = msg; t.classList.remove('hide'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hide'), ms); }
function eyeSvg(state, color = '#ebe3cf') {
  if (state === 'closed') return `<path d="M6 12 Q26 26 46 12" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/><path d="M14 18 L11 24 M26 21 L26 27 M38 18 L41 24" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>`;
  if (state === 'away') return `<path d="M6 15 Q26 1 46 15 Q26 29 6 15Z" fill="none" stroke="${color}" stroke-width="2.5" opacity=".45"/><path d="M14 4 L38 26" stroke="#ff5a4e" stroke-width="3" stroke-linecap="round"/>`;
  if (state === 'caught') return `<path d="M10 6 L42 24 M42 6 L10 24" stroke="#c2142e" stroke-width="3.5" stroke-linecap="round"/>`;
  if (state === 'escaped') return `<path d="M12 16 L22 24 L40 6" fill="none" stroke="#9fe3b8" stroke-width="3.5" stroke-linecap="round"/>`;
  return `<path d="M6 15 Q26 1 46 15 Q26 29 6 15Z" fill="none" stroke="${color}" stroke-width="2.5"/><circle cx="26" cy="15" r="6" fill="${color}"/><circle cx="26" cy="15" r="2.4" fill="#000"/>`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanName = s => (String(s || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14)) || 'Guest';
function feed(msg) {
  const d = document.createElement('div'); d.textContent = msg; $('feed').appendChild(d);
  setTimeout(() => { d.style.opacity = 0; }, 5200); setTimeout(() => d.remove(), 6400);
  while ($('feed').children.length > 5) $('feed').firstChild.remove();
}

// ---------- menu ----------
$('name').value = G.name;
if (Q.get('room')) $('code').value = Q.get('room').toUpperCase().slice(0, 5);
const unlockAudio = () => { sfx.init(); sfx.musicBox(G.screen === 'menu' || G.screen === 'lobby' || G.screen === 'setup'); };
addEventListener('pointerdown', unlockAudio, { once: true }); addEventListener('keydown', unlockAudio, { once: true });
function takeName() { G.name = cleanName($('name').value); $('name').value = G.name; store.set('name', G.name); }
function needEyes(next) { takeName(); sfx.init(); if (G.eyesReady) next(); else { G.pending = next; show('setup'); } }
$('bSolo').onclick = () => needEyes(startSolo);
$('bHost').onclick = () => needEyes(startHost);
$('bJoin').onclick = () => { const c = $('code').value.trim().toUpperCase(); if (c.length !== 5) { toast('Room codes are 5 letters.'); return; } needEyes(() => startJoin(c)); };
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('bJoin').click(); });

// ---------- eye check ----------
let previewOn = false;
function previewLoop() {
  if (!previewOn) return;
  if (!calibrating) eyes.update(performance.now());
  drawEyeMeter();
  requestAnimationFrame(previewLoop);
}
function drawEyeMeter() {
  $('mFill').style.width = (eyes.closedScore * 100).toFixed(1) + '%';
  $('mThr').style.left = (eyes.threshold() * 100).toFixed(1) + '%';
  const s = eyes.state; $('myEyeBig').innerHTML = eyeSvg(s);
  $('eyeWord').textContent = eyes.mode === 'none' ? 'Not started' : s === 'open' ? 'Eyes open: watching' : s === 'closed' ? 'Blink!' : 'Face not found / looking away';
}
$('bCam').onclick = async () => {
  $('bCam').disabled = true;
  try {
    await eyes.startCamera(m => { $('stepTxt').textContent = m; });
    $('prevPh').remove(); $('prev').appendChild(eyes.video);
    $('bCam').classList.add('hide'); $('bCal').classList.remove('hide'); $('sensBox').classList.remove('hide');
    $('stepTxt').textContent = 'Camera on. Now run the 4-second check: you will hear a beep, close your eyes, and open them at the second beep.';
    previewOn = true; previewLoop();
  } catch (e) {
    console.warn(e);
    $('bCam').disabled = false;
    $('stepTxt').textContent = e?.name === 'NotAllowedError' ? 'Camera permission was blocked. Allow it in the address bar, or play without a camera.' : 'Could not start the camera: ' + (e?.message || e);
  }
};
let calibrating = false;
$('bCal').onclick = async () => {
  calibrating = true; $('bCal').disabled = true; $('bGo').disabled = true;
  const say = t => { $('stepTxt').textContent = t; };
  say('Look at the screen with your eyes open…'); sfx.beep(660, 0.15, 0.15);
  await new Promise(r => setTimeout(r, 500));
  const open = await eyes.sample(1500, performance.now());
  say('Close your eyes now. Open them at the high beep.'); sfx.beep(330, 0.4, 0.25);
  await new Promise(r => setTimeout(r, 700));
  const shut = await eyes.sample(1500, performance.now());
  sfx.beep(990, 0.25, 0.25);
  const res = eyes.applyCalibration(open, shut);
  calibrating = false; $('bCal').disabled = false;
  if (!open.scores.length) { say('Your face wasn\'t found. Move into the light, face the camera and try again.'); return; }
  say(res.ok ? 'Done. Try blinking: the eye above should snap shut. Adjust the sensitivity if it misses blinks.' : 'Your blinks were hard to read (glasses or low light?). Try again, or raise the sensitivity until blinks register.');
  $('bGo').disabled = false; $('bCal').textContent = 'Redo the check';
};
const setSens = v => { G.sens = +v; eyes.sens = G.sens / 100; store.set('sens', G.sens); $('sens').value = $('sens2').value = v; };
$('sens').oninput = e => setSens(e.target.value); $('sens2').oninput = e => setSens(e.target.value); setSens(G.sens);
$('bNoCam').onclick = () => { eyes.stop(); eyes.mode = 'none'; eyes.startAuto(); previewOn = false; G.eyesReady = true; const n = G.pending; G.pending = null; n?.(); };
$('bGo').onclick = () => { G.eyesReady = true; previewOn = false; const n = G.pending; G.pending = null; n?.(); };

// ---------- rooms ----------
const NetKind = Q.get('net') === 'local' ? LocalNet : PeerNet;
function waitPeerLib() { return new Promise(res => { if (window.Peer || NetKind === LocalNet) return res(); let n = 0; const t = setInterval(() => { if (window.Peer || ++n > 50) { clearInterval(t); res(); } }, 100); }); }

function startSolo() {
  G.role = 'solo'; G.myId = 'me'; G.roster = [{ id: 'me', name: G.name, color: COLORS[0] }];
  hostBegin();
}
async function startHost() {
  G.role = 'host'; G.myId = 'host';
  await waitPeerLib();
  for (let tries = 0; tries < 4; tries++) {
    const net = new NetKind(), code = Q.get('code') || newCode();
    try { await net.host(code); G.net = net; G.code = code; break; }
    catch (e) { net.close(); if (!e.retry) { toast('Could not open a room: ' + (e.message || e.type || e)); show('menu'); return; } }
  }
  if (!G.net) { toast('Could not open a room. Try again.'); show('menu'); return; }
  G.roster = [{ id: 'host', name: G.name, color: COLORS[0] }];
  G.net.on('join', id => { /* waits for hello */ });
  G.net.on('msg', hostMsg);
  G.net.on('leave', id => {
    const p = G.roster.find(r => r.id === id); if (!p) return;
    if (G.sim && G.round && !G.round.over) { G.sim.leave(id); }
    G.roster = G.roster.filter(r => r.id !== id); delete G.lobbyEyes[id];
    if (G.round) removeAvatar(id);
    feed(`${p.name} left.`); sendLobby();
  });
  openLobby();
}
function hostMsg(from, m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'hello') {
    if (G.roster.some(r => r.id === from)) return;
    if (G.round && !G.round.over) { G.net.send(from, { t: 'busy' }); return; }
    if (G.roster.length >= 4) { G.net.send(from, { t: 'full' }); return; }
    const used = new Set(G.roster.map(r => r.color));
    G.roster.push({ id: from, name: cleanName(m.name), color: COLORS.find(c => !used.has(c)) || COLORS[0] });
    sfx.beep(520, 0.1, 0.08); sendLobby();
  } else if (m.t === 'st') {
    if (G.sim) G.sim.input(from, m, performance.now());
    G.lobbyEyes[from] = m.e;
  } else if (m.t === 'pick') { G.sim?.pick(from, m.id | 0); }
}
function sendLobby() {
  if (G.role !== 'host') return;
  const msg = { t: 'lobby', code: G.code, roster: G.roster, diff: G.diff, eyes: { ...G.lobbyEyes, host: eyes.state } };
  G.net.send('*', msg);
  if (G.screen === 'lobby') renderLobby(msg);
}
async function startJoin(code) {
  G.role = 'client';
  await waitPeerLib();
  const net = new NetKind();
  $('lWait').textContent = 'Connecting…';
  try { G.myId = await net.join(code); } catch (e) { net.close(); toast(e.message || 'Could not join.'); show('menu'); return; }
  G.net = net; G.code = code;
  net.on('msg', (f, m) => clientMsg(m));
  net.on('closed', () => { if (G.net !== net) return; toast('Lost connection to the host.'); leaveToMenu(); });
  net.send('host', { t: 'hello', name: G.name });
  openLobby();
}
function clientMsg(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'lobby') { G.roster = m.roster; G.diff = m.diff; G.lastLobbyEyes = m.eyes || {}; if (G.screen === 'lobby') renderLobby(m); }
  else if (m.t === 'full') { toast('That room is full (4 players).'); leaveToMenu(); }
  else if (m.t === 'busy') { toast('That room is in the middle of a game. Try again in a minute.'); leaveToMenu(); }
  else if (m.t === 'start') beginRound(m.setup);
  else if (m.t === 'snap') applySnap(m);
  else if (m.t === 'ev') for (const e of m.list) onEvent(e);
  else if (m.t === 'tolobby') { endRound(); openLobby(); }
}

function openLobby() {
  show('lobby'); $('hud').classList.add('hide'); sfx.stopAmbience(); sfx.musicBox(true); menuCam.on = true;
  $('lCode').textContent = G.code || '-----';
  $('diff').disabled = G.role !== 'host'; $('bStart').classList.toggle('hide', G.role !== 'host');
  $('lWait').textContent = G.role === 'host' ? 'Start whenever everyone is in. You can also play with just yourself.' : 'Waiting for the host to start…';
  if (G.role === 'host') sendLobby(); else renderLobby({ roster: G.roster, diff: G.diff, eyes: {} });
}
function renderLobby(m) {
  $('lCode').textContent = m.code || G.code || '-----';
  $('diff').value = m.diff || 'normal';
  const me = G.myId;
  $('plist').innerHTML = (m.roster || []).map(r => {
    const st = r.id === me ? eyes.state : (m.eyes?.[r.id] || 'open');
    return `<li><span class="dot" style="background:${esc(r.color)}"></span><span class="nm">${esc(r.name)}${r.id === me ? ' (you)' : ''}${r.id === 'host' ? ' · host' : ''}</span><svg viewBox="0 0 52 30">${eyeSvg(st)}</svg></li>`;
  }).join('');
}
$('diff').onchange = e => { G.diff = e.target.value; sendLobby(); };
$('bCopy').onclick = async () => {
  const url = location.origin + location.pathname + '?room=' + G.code + (Q.get('net') ? '&net=' + Q.get('net') : '');
  try { await navigator.clipboard.writeText(url); $('bCopy').textContent = 'Copied'; setTimeout(() => $('bCopy').textContent = 'Copy invite link', 1500); }
  catch (e) { $('lHint').textContent = url; }
};
$('bStart').onclick = () => hostBegin();
$('bLeave').onclick = () => leaveToMenu();
function leaveToMenu() {
  endRound(); G.net?.close(); G.net = null; G.sim = null; G.role = null; G.roster = []; G.lobbyEyes = {};
  document.exitPointerLock?.(); show('menu'); $('hud').classList.add('hide'); sfx.stopAmbience(); sfx.musicBox(true); menuCam.on = true;
}

// ---------- round lifecycle ----------
function hostBegin() {
  const seed = Q.get('seed') ? +Q.get('seed') : (Math.random() * 1e9) | 0;
  G.sim = new Sim({ seed, roster: G.roster, diff: G.role === 'solo' ? (Q.get('diff') || 'normal') : G.diff });
  if (Q.has('nograce')) G.sim.grace = 0.5;
  const setup = G.sim.setup();
  if (G.role === 'host') G.net.send('*', { t: 'start', setup });
  beginRound(setup);
}

function beginRound(setup) {
  endRound();
  const R = G.round = {
    setup, T: 0, phase: 'grace', gate: false, over: false, taken: setup.relics.map(() => 0),
    monsters: setup.monsters.map(([x, z, yaw, pose, v], i) => {
      const st = new Statue(v); st.group.position.set(x, 0, z); st.group.rotation.y = yaw; st.setPose(pose); world.scene.add(st.group);
      return { i, st, sx: x, sz: z, syaw: yaw, spose: pose, moving: 0, seenByMe: false };
    }),
    players: new Map(setup.players.map(p => [p.id, { ...p, yaw: Math.PI, pitch: 0, eyes: 'open', status: 'alive', fl: 1 }])),
    avatars: new Map(), me: null, hold: 0, holdId: -1, stamina: 1, flick: { next: performance.now() + 30000 + Math.random() * 30000, until: 0 },
    spectate: null, scare: null, lastSend: 0, lastSnap: 0, stepDist: 0, endInfo: null,
  };
  simLast = 0;
  const mine = setup.players.find(p => p.id === G.myId) || setup.players[0];
  R.me = { x: mine.x, z: mine.z, yaw: 0, pitch: -0.05, status: 'alive' };
  for (const p of setup.players) if (p.id !== G.myId) { const a = new Avatar(p.name, p.color); a.group.position.set(p.x, 0, p.z); world.scene.add(a.group); R.avatars.set(p.id, a); }
  world.makeRelics(setup.relics); world.gateOpen = 0; world.setGate(false, 1);
  menuCam.on = false; menuStatue.group.visible = false;
  for (const s of ['menu', 'setup', 'lobby', 'end', 'pause']) $(s).classList.add('hide'); G.screen = 'play';
  $('hud').classList.remove('hide'); $('black').classList.remove('on'); $('spec').classList.add('hide');
  $('objE').innerHTML = setup.relics.map(() => '<i></i>').join('');
  $('feed').innerHTML = '';
  sfx.init(); sfx.musicBox(false); sfx.startAmbience(); sfx.monsterVoices(R.monsters.length);
  world.flash.intensity = 95; world.hand.visible = true;
  requestLock();
  feed(G.roster.length > 1 ? 'Stick together. Someone should always be watching.' : 'Find the glass eyes. Keep your eyes on the statues.');
  renderTeam(true);
}
function endRound() {
  const R = G.round; if (!R) return;
  for (const m of R.monsters) world.scene.remove(m.st.group);
  for (const a of R.avatars.values()) a.dispose(world.scene);
  world.makeRelics([]); sfx.silenceVoices();
  world.scare.group.visible = false; document.body.classList.remove('shut');
  G.round = null;
}
function removeAvatar(id) { const R = G.round; const a = R?.avatars.get(id); if (a) { a.dispose(world.scene); R.avatars.delete(id); } R?.players.delete(id); }

// ---------- snapshots + events ----------
function applySnap(s) {
  const R = G.round; if (!R) return;
  R.T = s.T; R.lastSnap = performance.now();
  if (s.ph !== R.phase) R.phase = s.ph;
  R.gate = !!s.g;
  s.m.forEach((v, i) => { const m = R.monsters[i]; if (!m) return; m.sx = v[0]; m.sz = v[1]; m.syaw = v[2]; m.spose = v[3]; m.moving = v[4]; });
  for (const [id, x, z, yaw, pitch, e, status, fl] of s.p) {
    const p = R.players.get(id); if (!p) continue;
    if (id !== G.myId) { p.x = x; p.z = z; p.yaw = yaw; p.pitch = pitch; p.eyes = e; p.fl = fl; }
    p.status = status;
    if (id === G.myId && status !== 'alive' && R.me.status === 'alive') R.me.status = status;
  }
  s.r.forEach((t, i) => R.taken[i] = t);
}
function onEvent(e) {
  const R = G.round; if (!R) return;
  const nm = id => R.players.get(id)?.name || 'Someone';
  if (e.k === 'hunt') { feed('They are awake. Don\'t blink.'); sfx.hunt(); }
  else if (e.k === 'relic') { sfx.chime(); feed(e.by === G.myId ? `You took a glass eye. ${e.left ? e.left + ' left.' : ''}` : `${nm(e.by)} took a glass eye. ${e.left ? e.left + ' left.' : ''}`); R.taken[e.id] = 1; }
  else if (e.k === 'gate') { sfx.gate(); feed('The iron gate is open. Get to the courtyard, south of the foyer!'); }
  else if (e.k === 'caught') {
    const p = R.players.get(e.id); if (p) p.status = 'caught';
    if (e.id === G.myId) jumpScare(e.m, e.cause);
    else { sfx.scream(p?.x || 0, p?.z || 0); feed(`${nm(e.id)} was taken.`); }
  }
  else if (e.k === 'escaped') { const p = R.players.get(e.id); if (p) p.status = 'escaped'; if (e.id === G.myId) { R.me.status = 'escaped'; feed('You made it out.'); sfx.chime(); setTimeout(() => { if (G.round === R && !R.over) startSpectate(); }, 1500); } else feed(`${nm(e.id)} escaped!`); }
  else if (e.k === 'left') feed(`${nm(e.id)} ran off (disconnected).`);
  else if (e.k === 'end') { R.over = true; R.endInfo = e; setTimeout(() => { if (G.round === R) showEnd(e); }, R.scare ? 4200 : 1800); }
  renderTeam(true);
}

// ---------- the jump scare ----------
function jumpScare(mi, cause) {
  const R = G.round; R.me.status = 'caught'; R.scare = { t: 0, cause, mi };
  const m = R.monsters[mi];
  if (m) { // whip the view round to face it
    R.me.yaw = Math.atan2(-(m.sx - R.me.x), -(m.sz - R.me.z)); R.me.pitch = 0;
    m.st.group.visible = false;
  }
  document.exitPointerLock?.();
  document.body.classList.remove('shut');
  world.scare.group.visible = true; world.scare.setPose(4);
  world.scare.group.position.set(0, -1.38, -0.62); world.scare.group.rotation.set(0, Math.PI, 0);
  sfx.scare(); sfx.silenceVoices();
  $('flash').style.opacity = 0.85;
  const word = { blink: ['You blinked', 'It moved while your eyes were shut.'], away: ['You looked away', 'It moved the moment your eyes left the screen.'], behind: ['It was behind you', 'Nobody was watching it.'] }[cause] || ['Taken', ''];
  $('blackT').textContent = word[0]; $('blackS').textContent = word[1];
  setTimeout(() => { $('black').classList.add('on'); world.scare.group.visible = false; if (m) m.st.group.visible = true; }, 1300);
  setTimeout(() => {
    if (G.round !== R) return;
    if (!R.over) { $('black').classList.remove('on'); R.scare = null; startSpectate(); }
  }, 3900);
}
function startSpectate() {
  const R = G.round; if (!R) return;
  const alive = [...R.players.values()].filter(p => p.status === 'alive' && p.id !== G.myId);
  R.spectate = alive.length ? alive[0].id : null;
  world.hand.visible = false;
  $('spec').classList.toggle('hide', !R.spectate);
  updateSpecLabel();
}
function cycleSpectate() {
  const R = G.round; if (!R || R.me.status === 'alive') return;
  const alive = [...R.players.values()].filter(p => p.status === 'alive' && p.id !== G.myId);
  if (!alive.length) { R.spectate = null; return; }
  const i = alive.findIndex(p => p.id === R.spectate);
  R.spectate = alive[(i + 1) % alive.length].id; updateSpecLabel();
}
function updateSpecLabel() { const R = G.round; const p = R?.players.get(R.spectate); $('spec').innerHTML = p ? `Watching <b style="color:${esc(p.color)}">${esc(p.name)}</b>, click for the next player` : ''; $('spec').classList.toggle('hide', !p); }

// ---------- end screen ----------
function showEnd(e) {
  document.exitPointerLock?.();
  $('black').classList.remove('on'); $('hud').classList.add('hide');
  show('end'); sfx.stopAmbience(); sfx.silenceVoices();
  const solo = G.role === 'solo';
  $('endT').textContent = e.win ? (solo ? 'You escaped' : 'Someone made it out') : 'The manor keeps you';
  $('endT').style.color = e.win ? 'var(--ok)' : 'var(--blood)';
  const mm = Math.floor(e.time / 60), ss = String(e.time % 60).padStart(2, '0');
  $('endS').textContent = `${mm}:${ss} in Hollow Manor · ${e.relics} of ${e.total} glass eyes found · ${DIFFS[G.round?.setup.diff || 'normal'].name}`;
  const fate = s => s.status === 'escaped' ? 'Escaped' : s.status === 'left' ? 'Left' : s.status === 'caught' ? ({ blink: 'Taken mid-blink', away: 'Taken while looking away', behind: 'Taken from behind' }[s.cause] || 'Taken') : '';
  $('endR').innerHTML = e.stats.map(s => `<div><i style="background:${esc(s.color)}"></i><b>${esc(s.name)}${s.id === G.myId ? ' (you)' : ''}</b><span>${fate(s)} · ${s.blinks} blinks</span></div>`).join('');
  const canAgain = G.role !== 'client';
  $('bAgain').classList.toggle('hide', !canAgain);
  $('endW').textContent = canAgain ? '' : 'Waiting for the host to play again…';
}
$('bAgain').onclick = () => {
  if (G.role === 'solo') { hostBegin(); return; }
  if (G.role === 'host') { G.net.send('*', { t: 'tolobby' }); endRound(); G.sim = null; openLobby(); }
};
$('bMenu').onclick = () => leaveToMenu();

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);
  if (e.code === 'Space') { eyes.holdClose = true; if (G.screen === 'play') e.preventDefault(); }
  if (e.code === 'Tab' && G.screen === 'play') e.preventDefault();
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Space') eyes.holdClose = false; });
addEventListener('blur', () => { keys.clear(); eyes.holdClose = false; });
const locked = () => document.pointerLockElement === $('view');
function requestLock() { try { const p = $('view').requestPointerLock?.(); p?.catch?.(() => { }); } catch (e) { } }
$('view').addEventListener('click', () => { if (G.screen !== 'play') return; if (G.round?.me.status !== 'alive') cycleSpectate(); else if (!locked()) requestLock(); });
document.addEventListener('pointerlockchange', () => {
  if (G.screen === 'play' && !locked() && G.round && G.round.me.status === 'alive' && !G.round.over) { $('pause').classList.remove('hide'); }
  if (locked()) $('pause').classList.add('hide');
});
$('bResume').onclick = () => { $('pause').classList.add('hide'); requestLock(); };
$('bQuit').onclick = () => { $('pause').classList.add('hide'); leaveToMenu(); };
$('mouse').value = G.mouse; $('vol').value = G.vol;
$('mouse').oninput = e => { G.mouse = +e.target.value; store.set('mouse', G.mouse); };
$('vol').oninput = e => { G.vol = +e.target.value; store.set('vol', G.vol); sfx.setVolume(G.vol / 100); };
addEventListener('mousemove', e => {
  const R = G.round; if (!R || !locked() || R.me.status !== 'alive' || R.scare) return;
  const k = 0.0022 * G.mouse / 100;
  R.me.yaw -= e.movementX * k; R.me.pitch = Math.max(-1.35, Math.min(1.35, R.me.pitch - e.movementY * k));
});
const paused = () => !$('pause').classList.contains('hide') || document.hidden || (!G.forceFocus && !document.hasFocus());

// ---------- who can see which statue (decided on each player's own computer) ----------
const frustum = new THREE.Frustum(), projM = new THREE.Matrix4(), sphere = new THREE.Sphere(), fwd = new THREE.Vector3();
let flashOn = true;
function canSee(R, m) {
  const cx = cam.position.x, cz = cam.position.z;
  sphere.center.set(m.sx, 1.0, m.sz); sphere.radius = 0.8;
  if (!frustum.intersectsSphere(sphere)) return false;
  const dx = m.sx - cx, dz = m.sz - cz, d = Math.hypot(dx, dz);
  if (d > 32) return false;
  // is it lit? close to you, in a lamp-lit room, or in someone's flashlight beam
  let lit = d < 6.5 || LIT.some(([lx, lz, r]) => Math.hypot(m.sx - lx, m.sz - lz) < r);
  if (!lit && flashOn) { cam.getWorldDirection(fwd); const v = new THREE.Vector3(dx, 1.0 - cam.position.y, dz).normalize(); lit = fwd.dot(v) > Math.cos(0.62); }
  if (!lit) for (const p of R.players.values()) {
    if (p.id === G.myId || p.status !== 'alive' || !p.fl) continue;
    const ex = m.sx - p.x, ez = m.sz - p.z, ed = Math.hypot(ex, ez); if (ed > 24) continue;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); // camera yaw 0 looks toward -z
    if ((ex * fx + ez * fz) / (ed || 1) > Math.cos(0.5) && los(p.x, p.z, m.sx, m.sz)) { lit = true; break; }
  }
  if (!lit) return false;
  // line of sight to its middle or either edge
  const px = -dz / (d || 1) * 0.36, pz = dx / (d || 1) * 0.36;
  return los(cx, cz, m.sx, m.sz) || los(cx, cz, m.sx + px, m.sz + pz) || los(cx, cz, m.sx - px, m.sz - pz);
}
function observe(R) {
  for (const m of R.monsters) m.seenByMe = false;
  if (R.me.status !== 'alive' || eyes.state !== 'open' || paused() || R.scare) return [];
  cam.updateMatrixWorld(); projM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(projM);
  const out = [];
  for (const m of R.monsters) if (canSee(R, m)) { m.seenByMe = true; out.push(m.i); }
  return out;
}

// distance to the first wall or furniture straight ahead (for the torch's auto-dimming)
function frontDist(x, z, yaw, gate) {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  for (let d = 0.2; d < 4; d += 0.15) { const c = ch(toCell(x + dx * d), toCell(z + dz * d)); if (c === '#' || c === 'B' || c === 'P' || c === 'T' || c === 'p' || (c === 'G' && !gate)) return d; }
  return 4;
}
// ---------- menu backdrop: a statue that creeps closer every time the screen "blinks" ----------
const menuCam = { on: true, t: 0, next: 4, dist: 7.5, blink: 0 };
const menuStatue = new Statue(0.5); world.scene.add(menuStatue.group);
function menuTick(dt) {
  menuCam.t += dt;
  const bx = center(16), bz = center(18.6);
  cam.position.set(bx + Math.sin(menuCam.t * 0.05) * 0.6, 1.6, bz + 2.4); cam.rotation.set(-0.04, Math.sin(menuCam.t * 0.07) * 0.06, 0);
  menuStatue.group.visible = true;
  menuStatue.group.position.set(bx - 0.5, 0, bz + 2.4 - menuCam.dist); menuStatue.group.rotation.y = 0.15;
  if (menuCam.t > menuCam.next) { // screen blink: it moves
    menuCam.blink = 0.22; menuCam.next = menuCam.t + 3.5 + Math.random() * 3;
    menuCam.dist -= 0.9; if (menuCam.dist < 1.6) menuCam.dist = 8;
    menuStatue.setPose([0, 3, 1, 5, 2, 1][(Math.random() * 6) | 0]);
  }
  if (menuCam.blink > 0) { menuCam.blink -= dt; document.body.classList.add('shut'); } else document.body.classList.remove('shut');
  world.flash.intensity = 70; world.hand.visible = false;
}

// ---------- the game frame ----------
let last = performance.now();
const tmpV = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const R = G.round;
  if (!R) {
    if (G.screen === 'lobby' && eyes.mode !== 'none') { eyes.update(performance.now()); if ((frame.lt = (frame.lt || 0) + dt) > 0.25) { frame.lt = 0; if (G.role === 'host') sendLobby(); else if (G.net) { G.net.send('host', { t: 'st', e: eyes.state }); renderLobby({ roster: G.roster, diff: G.diff, eyes: G.lastLobbyEyes || {} }); } } }
    if (menuCam.on) menuTick(dt);
    world.tick(dt, now / 1000); world.render(); return;
  }
  playTick(R, dt, now);
  world.tick(dt, now / 1000); world.render();
}

function playTick(R, dt, now) {
  const me = R.me, alive = me.status === 'alive';
  const est = eyes.update(performance.now());
  // ---- move ----
  if (alive && !R.scare && !R.over) {
    let mx = 0, mz = 0;
    if (!paused()) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1; if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    }
    const len = Math.hypot(mx, mz);
    const run = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && len > 0 && R.stamina > 0.02;
    R.stamina = Math.max(0, Math.min(1, R.stamina + (run ? -dt / 4.5 : dt / 7)));
    if (len) {
      mx /= len; mz /= len;
      const sp = (run ? RUN : WALK) * dt, s = Math.sin(me.yaw), c = Math.cos(me.yaw);
      let nx = me.x + (mx * c + mz * s) * sp, nz = me.z + (-mx * s + mz * c) * sp;
      for (const p of R.players.values()) { // don't walk through teammates
        if (p.id === G.myId || p.status !== 'alive') continue;
        const ox = nx - p.x, oz = nz - p.z, od = Math.hypot(ox, oz);
        if (od < PR * 2 && od > 1e-4) { nx = p.x + ox / od * PR * 2; nz = p.z + oz / od * PR * 2; }
      }
      for (const m of R.monsters) { // or statues
        const ox = nx - m.sx, oz = nz - m.sz, od = Math.hypot(ox, oz);
        if (od < 0.78 && od > 1e-4) { nx = m.sx + ox / od * 0.78; nz = m.sz + oz / od * 0.78; }
      }
      [nx, nz] = collide(nx, nz, PR, R.gate);
      R.stepDist += Math.hypot(nx - me.x, nz - me.z);
      me.x = nx; me.z = nz;
      if (R.stepDist > (run ? 1.7 : 1.3)) { R.stepDist = 0; sfx.step(run); }
    }
    cam.position.set(me.x, EYE_H + Math.sin(R.stepDist / 1.3 * Math.PI * 2) * 0.03 * (len ? 1 : 0), me.z);
    cam.rotation.set(me.pitch, me.yaw, 0);
    // ---- take a glass eye ----
    let near = -1, nd = 1e9;
    for (const r of world.relics) { if (R.taken[r.id]) continue; const d = Math.hypot(r.x - me.x, r.z - me.z); if (d < 1.9 && d < nd) { nd = d; near = r.id; } }
    if (near >= 0 && keys.has('KeyE') && !paused()) {
      if (R.holdId !== near) { R.holdId = near; R.hold = 0; }
      R.hold += dt;
      if (R.hold >= 1.0) { R.hold = 0; R.holdId = -1; keys.delete('KeyE'); if (G.role === 'client') G.net.send('host', { t: 'pick', id: near }); else G.sim.pick(G.myId, near); }
    } else { R.hold = 0; R.holdId = -1; }
    $('prompt').classList.toggle('hide', near < 0);
    $('promptB').style.width = (R.hold * 100) + '%';
  } else if (R.scare) {
    R.scare.t += dt;
    const k = Math.max(0, 1 - R.scare.t / 1.3);
    cam.rotation.set(me.pitch + (Math.random() - .5) * 0.08 * k, me.yaw + (Math.random() - .5) * 0.08 * k, (Math.random() - .5) * 0.05 * k);
    world.scare.group.position.z = -0.62 + Math.min(0.2, R.scare.t * 0.6);
    $('flash').style.opacity = Math.max(0, 0.85 - R.scare.t * 1.4);
    $('prompt').classList.add('hide');
  } else {
    // spectating a teammate (or drifting where you fell)
    const p = R.players.get(R.spectate);
    if (!p || p.status !== 'alive') { if (R.spectate && !R.over) startSpectate(); }
    if (p && p.status === 'alive') {
      cam.position.x += (p.x - cam.position.x) * Math.min(1, dt * 10); cam.position.z += (p.z - cam.position.z) * Math.min(1, dt * 10); cam.position.y = EYE_H;
      let dy = p.yaw - cam.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      cam.rotation.set(cam.rotation.x + (p.pitch - cam.rotation.x) * Math.min(1, dt * 8), cam.rotation.y + dy * Math.min(1, dt * 8), 0);
    }
    $('prompt').classList.add('hide');
  }

  // ---- flashlight flicker (now and then the light dies for a moment) ----
  if (R.phase === 'hunt' && alive && now > R.flick.next) { R.flick.until = now + 1300; R.flick.next = now + 30000 + Math.random() * 35000; sfx.flicker(); }
  flashOn = !(now < R.flick.until && Math.random() < 0.55);
  // eyes adjust: the torch dims when you're right up against something, so close walls don't blow out to white
  const near = frontDist(cam.position.x, cam.position.z, cam.rotation.y, R.gate);
  const adapt = Math.max(0.3, Math.min(1, Math.pow(near / 3, 1.1)));
  R.adapt = R.adapt === undefined ? adapt : R.adapt + (adapt - R.adapt) * Math.min(1, dt * 6);
  world.flash.intensity = R.scare ? 160 : (alive || R.spectate) ? (flashOn ? 95 * R.adapt : 0) : 0;
  world.spill.intensity = world.flash.intensity * 0.15;
  world.lens.material.color.setHex(flashOn ? 0xfff6e0 : 0x222222);
  world.flash.castShadow = !world.low && (alive || !!R.spectate);
  // ---- eyelids: show your blink (instant feedback; with no camera it is your auto-blink) ----
  document.body.classList.toggle('shut', alive && !R.scare && est === 'closed');

  // ---- what I can see → referee ----
  const obs = observe(R);
  const myState = { t: 'st', x: me.x, z: me.z, yaw: me.yaw, pitch: me.pitch, e: paused() ? 'away' : est, o: obs, fl: flashOn ? 1 : 0 };
  if (G.role === 'client') { if (now - R.lastSend > 50) { R.lastSend = now; G.net.send('host', myState); } }
  else {
    G.sim.input(G.myId, myState, now);
    simRun(now);
    const evs = G.sim.drain();
    const snap = G.sim.snapshot();
    applySnap(snap);
    for (const e of evs) onEvent(e);
    if (G.role === 'host') {
      if (evs.length) G.net.send('*', { t: 'ev', list: evs });
      if (now - R.lastSnap2 > 66 || !R.lastSnap2) { R.lastSnap2 = now; G.net.send('*', snap); }
    }
  }
  if (!G.round) return; // a solo end can tear down the round inside onEvent

  // ---- statues: you never see one move. Only update what you draw while you can't see it ----
  let danger = 0;
  for (const m of R.monsters) {
    const g = m.st.group;
    if (!m.seenByMe) { g.position.set(m.sx, 0, m.sz); g.rotation.y = m.syaw; m.st.setPose(m.spose); }
    const d = Math.hypot(m.sx - cam.position.x, m.sz - cam.position.z);
    if (!m.seenByMe && R.phase === 'hunt') danger = Math.max(danger, 1 - (d - 1.5) / 11);
    sfx.voice(m.i, m.sx, m.sz, m.moving && !m.seenByMe ? 1 : 0);
  }
  danger = Math.max(0, Math.min(1, danger));
  if (alive) { sfx.heartbeat(danger, now); sfx.setTension(danger); } else sfx.setTension(0);
  $('danger').style.opacity = alive ? (danger * 0.9).toFixed(2) : 0;
  sfx.creak(now);
  cam.getWorldDirection(tmpV); sfx.listener(cam.position.x, cam.position.y, cam.position.z, tmpV.x, tmpV.z);

  // ---- teammates ----
  for (const [id, a] of R.avatars) {
    const p = R.players.get(id); if (!p) continue;
    const vis = p.status === 'alive' && !(R.me.status !== 'alive' && R.spectate === id);
    a.group.visible = vis;
    if (vis) { a.update(dt, p.x, p.z, p.yaw + Math.PI, p.pitch, p.fl); a.setEyes(p.eyes); }
    else { a.light.intensity = 0; }
  }
  world.updateRelics(dt, R.taken, cam.position, now / 1000);
  world.setGate(R.gate, dt);

  // ---- HUD ----
  const got = R.taken.filter(Boolean).length, total = R.taken.length;
  [...$('objE').children].forEach((el, i) => el.classList.toggle('got', !!R.taken[i]));
  $('objT').textContent = R.gate ? 'Escape!' : 'Find the glass eyes';
  $('objS').textContent = R.gate ? 'The gate south of the foyer is open. Reach the courtyard.' : `${got} of ${total} found. Hold E next to one to take it.`;
  $('grace').textContent = R.phase === 'grace' ? `They wake in ${Math.max(1, Math.ceil(R.setup.grace - R.T))}` : '';
  const shown = paused() ? 'away' : est;
  $('myEye').innerHTML = eyeSvg(alive ? shown : me.status);
  $('myEyeT').textContent = !alive ? (me.status === 'escaped' ? 'Escaped' : 'Taken') : shown === 'open' ? (obs.length ? `Watching ${obs.length === 1 ? 'a statue' : obs.length + ' statues'}` : 'Open') : shown === 'closed' ? 'Blinking' : 'Not looking';
  $('stamI').style.width = (R.stamina * 100) + '%';
  $('away').classList.toggle('hide', !(alive && eyes.mode === 'camera' && est === 'away' && !paused()));
  if ((renderTeam.t = (renderTeam.t || 0) + dt) > 0.12) { renderTeam.t = 0; renderTeam(); }
}

function renderTeam(force) {
  const R = G.round; if (!R) return;
  const html = [...R.players.values()].map(p => {
    const me = p.id === G.myId, st = me ? (R.me.status === 'alive' ? (paused() ? 'away' : eyes.state) : R.me.status) : (p.status === 'alive' ? p.eyes : p.status);
    const status = (me ? R.me.status : p.status);
    const label = status === 'alive' ? (st === 'open' ? 'watching' : st === 'closed' ? 'blinking' : 'looking away') : status === 'caught' ? 'taken' : status === 'escaped' ? 'escaped' : 'gone';
    return `<div class="p ${status === 'alive' ? '' : 'out'}" style="--c:${esc(p.color)}"><div class="n">${esc(p.name)}${me ? ' (you)' : ''}<div class="s">${label}</div></div><svg viewBox="0 0 52 30">${eyeSvg(st)}</svg></div>`;
  }).join('');
  if (force || html !== renderTeam.last) { $('team').innerHTML = html; renderTeam.last = html; }
}

// The referee runs on real time in small steps, so a slow computer gets slow frames, not slow-motion monsters.
let simLast = 0;
function simRun(now) {
  let left = simLast ? Math.min(1, (now - simLast) / 1000) : 1 / 60; simLast = now;
  while (left > 1e-4) { const st = Math.min(0.04, left); G.sim.update(st, now); left -= st; }
}
// keep the referee running if the host's tab is hidden (browsers slow timers down, so catch up on real time)
setInterval(() => {
  if (!(document.hidden && G.sim && G.round && G.role === 'host')) return;
  const now = performance.now(); simRun(now);
  const ev = G.sim.drain(); for (const e of ev) onEvent(e);
  if (ev.length) G.net.send('*', { t: 'ev', list: ev }); G.net.send('*', G.sim.snapshot());
}, 250);

// ---------- boot ----------
show('menu');
$('load').remove();
requestAnimationFrame(frame);

// test hooks (used by the automated playtest)
window.DB = { G, eyes, world, sfx, startSolo: () => { takeName(); G.eyesReady = true; startSolo(); },
  noCam: () => { eyes.startAuto(); G.eyesReady = true; }, forceEyes: s => { eyes.mode = 'test'; eyes.state = s; },
  canSee: i => canSee(G.round, G.round.monsters[i]), teleport: (x, z, yaw = 0, pitch = 0) => { Object.assign(G.round.me, { x, z, yaw, pitch }); } };
if (Q.get('auto') === 'solo') { eyes.startAuto(); G.eyesReady = true; G.name = cleanName(Q.get('name') || 'Tester'); startSolo(); }
if (Q.get('auto') === 'host') { eyes.startAuto(); G.eyesReady = true; G.name = cleanName(Q.get('name') || 'Host'); startHost(); }
if (Q.get('auto') === 'join') { eyes.startAuto(); G.eyesReady = true; G.name = cleanName(Q.get('name') || 'Friend'); startJoin(Q.get('room')); }
