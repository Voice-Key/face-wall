// The referee. Runs only on the host: monsters, relics, the gate, catches, escapes and the end of the round.
// Players own their own movement; each sends where they are, whether their eyes are open, and which monsters they can see.
import { CELL, W, cellsOf, toCell, center, ch, distField, nextWaypoint, clearPath, collide, rng, solidCell } from './map.js';
const mCell = m => toCell(m.z) * W + toCell(m.x);

export const DIFFS = {
  easy: { name: 'Easy', speed: 3.3, extra: -1, grace: 12 },
  normal: { name: 'Normal', speed: 4.3, extra: 0, grace: 10 },
  nightmare: { name: 'Nightmare', speed: 5.6, extra: 1, grace: 8 },
};
export const CATCH_R = 0.95, MON_R = 0.42;
const AGGRO = [1, 2, 4, 5], CALM = [0, 3, 1, 5];

export class Sim {
  constructor({ seed, roster, diff }) {
    this.seed = seed; this.diff = DIFFS[diff] ? diff : 'normal'; const D = DIFFS[this.diff];
    const R = rng(seed);
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = R() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; };
    const spawns = cellsOf('S');
    this.players = new Map(roster.map((p, i) => [p.id, {
      ...p, x: center(spawns[i % 4][0]), z: center(spawns[i % 4][1]), yaw: Math.PI, pitch: 0,
      eyes: 'open', obs: new Set(), status: 'alive', last: performance.now(), blinks: 0, cause: null, fl: 1,
    }]));
    const n = roster.length;
    // monsters: 2 + players (+ difficulty), from the spawn points farthest from the foyer
    const mcount = Math.max(2, Math.min(7, 2 + n + D.extra));
    const ms = shuffle(cellsOf('M')).slice(0, mcount);
    this.monsters = ms.map(([cx, cz], i) => ({ id: i, x: center(cx), z: center(cz), yaw: R() * 6.28, pose: CALM[i % CALM.length],
      moving: 0, seen: true, travel: 0, cool: 0, var: R() }));
    const rcount = n === 1 ? 4 : n === 2 ? 5 : 6;
    this.relics = shuffle(cellsOf('R')).slice(0, rcount).map(([cx, cz], i) => ({ id: i, cx, cz, x: center(cx), z: center(cz), taken: null }));
    this.gate = false; this.t = 0; this.grace = D.grace; this.phase = 'grace'; this.speed = D.speed;
    this.events = []; this.fields = new Map(); this.fieldT = 0;
  }

  setup() { // what clients need to build the round
    return { seed: this.seed, diff: this.diff, grace: this.grace,
      relics: this.relics.map(r => [r.cx, r.cz]),
      monsters: this.monsters.map(m => [m.x, m.z, m.yaw, m.pose, m.var]),
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, x: p.x, z: p.z })) };
  }

  input(id, s, now) {
    const p = this.players.get(id); if (!p || p.status === 'left') return;
    if (typeof s.x === 'number' && isFinite(s.x) && isFinite(s.z)) { p.x = s.x; p.z = s.z; }
    p.yaw = +s.yaw || 0; p.pitch = +s.pitch || 0; p.fl = s.fl ? 1 : 0;
    if (s.e !== p.eyes && s.e === 'closed') p.blinks++;
    p.eyes = s.e === 'closed' || s.e === 'away' ? s.e : 'open';
    p.obs = new Set(Array.isArray(s.o) ? s.o.slice(0, 12) : []);
    p.last = now;
  }

  pick(id, relicId) {
    const p = this.players.get(id), r = this.relics[relicId];
    if (!p || !r || r.taken || p.status !== 'alive' || this.phase === 'end') return;
    if (Math.hypot(p.x - r.x, p.z - r.z) > 2.4) return;
    r.taken = id; this.events.push({ k: 'relic', id: relicId, by: id, left: this.relics.filter(q => !q.taken).length });
    if (this.relics.every(q => q.taken) && !this.gate) { this.gate = true; this.events.push({ k: 'gate' }); }
  }

  leave(id) {
    const p = this.players.get(id); if (!p || p.status === 'left') return;
    const was = p.status; p.status = 'left';
    if (was === 'alive') this.events.push({ k: 'left', id });
  }

  watched(m, now) {
    for (const p of this.players.values())
      if (p.status === 'alive' && now - p.last < 600 && p.eyes === 'open' && p.obs.has(m.id)) return true;
    return false;
  }

  field(p) { // distance field toward a player, cached per cell
    let cx = toCell(p.x), cz = toCell(p.z);
    if (solidCell(ch(cx, cz), false)) { // squeezed against furniture: use the nearest open neighbour
      let best = null, bd = 1e9;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        if (solidCell(ch(cx + dx, cz + dz), false)) continue;
        const d = Math.hypot(center(cx + dx) - p.x, center(cz + dz) - p.z); if (d < bd) { bd = d; best = [cx + dx, cz + dz]; }
      }
      if (best) [cx, cz] = best;
    }
    const key = cx + ',' + cz;
    let f = this.fields.get(key);
    if (!f) { f = distField(cx, cz); this.fields.set(key, f); if (this.fields.size > 64) this.fields.delete(this.fields.keys().next().value); }
    return f;
  }

  update(dt, now) {
    if (this.phase === 'end') return;
    this.t += dt;
    if (this.phase === 'grace' && this.t >= this.grace) { this.phase = 'hunt'; this.events.push({ k: 'hunt' }); }
    const alive = [...this.players.values()].filter(p => p.status === 'alive');

    for (const m of this.monsters) {
      m.moving = 0;
      if (m.cool > 0) { m.cool -= dt; continue; }
      if (this.phase !== 'hunt' || !alive.length) continue;
      if (this.watched(m, now)) { m.seen = true; continue; }
      // Unwatched: hunt the closest reachable player (by walking distance)
      let best = null, bd = 1e9;
      for (const p of alive) {
        const f = this.field(p), d = f[mCell(m)];
        const dd = d < 0 ? 1e9 : d + Math.hypot(p.x - m.x, p.z - m.z) * 0.01;
        if (dd < bd) { bd = dd; best = p; }
      }
      if (!best || bd >= 1e9) continue;
      const direct = Math.hypot(best.x - m.x, best.z - m.z);
      let wx, wz;
      if (direct < CELL * 3 && clearPath(m.x, m.z, best.x, best.z, MON_R)) { wx = best.x; wz = best.z; }
      else { const w = nextWaypoint(this.field(best), m.x, m.z, MON_R); if (!w) continue; [wx, wz] = w; }
      const dx = wx - m.x, dz = wz - m.z, d = Math.hypot(dx, dz);
      if (d < 1e-3) continue;
      // Far-off monsters close the distance faster, so nobody is safe for long
      const spd = this.speed * (1 + Math.max(0, Math.min(0.7, (direct - 12) / 18)));
      const step = Math.min(d, spd * dt);
      let nx = m.x + dx / d * step, nz = m.z + dz / d * step;
      // keep apart from other monsters (frozen ones don't budge)
      for (const o of this.monsters) {
        if (o === m) continue;
        const ox = nx - o.x, oz = nz - o.z, od = Math.hypot(ox, oz);
        if (od < 1.0 && od > 1e-4) { nx = o.x + ox / od * 1.0; nz = o.z + oz / od * 1.0; }
      }
      [nx, nz] = collide(nx, nz, MON_R, false);
      // never step inside a player: stop at arm's length (the catch happens there)
      for (const p of alive) {
        const px = nx - p.x, pz = nz - p.z, pd = Math.hypot(px, pz);
        if (pd < 0.82 && pd > 1e-4) { nx = p.x + px / pd * 0.82; nz = p.z + pz / pd * 0.82; }
      }
      const moved = Math.hypot(nx - m.x, nz - m.z);
      m.x = nx; m.z = nz; m.moving = moved > 1e-4 ? 1 : 0;
      m.yaw = Math.atan2(best.x - m.x, best.z - m.z);
      m.travel += moved;
      // A new pose each time it is caught moving, so every glance back looks worse
      if (m.seen && m.travel > 0.2) { m.seen = false; m.travel = 0; m.pose = this.newPose(m, direct); }
      else if (m.travel > 2.4) { m.travel = 0; m.pose = this.newPose(m, direct); }
      // Catch
      for (const p of alive) {
        if (p.status !== 'alive') continue;
        if (Math.hypot(p.x - m.x, p.z - m.z) < CATCH_R) {
          p.status = 'caught';
          p.cause = p.eyes === 'closed' ? 'blink' : p.eyes === 'away' ? 'away' : 'behind';
          m.pose = 4; m.cool = 2.5;
          this.events.push({ k: 'caught', id: p.id, m: m.id, cause: p.cause });
        }
      }
    }

    // Escapes
    if (this.gate) for (const p of alive) {
      if (p.status === 'alive' && ch(toCell(p.x), toCell(p.z)) === 'X') { p.status = 'escaped'; this.events.push({ k: 'escaped', id: p.id }); }
    }
    // End of round
    const left = [...this.players.values()].filter(p => p.status === 'alive');
    if (!left.length) {
      this.phase = 'end';
      const all = [...this.players.values()].filter(p => p.status !== 'left' || p.cause);
      this.events.push({ k: 'end', win: [...this.players.values()].some(p => p.status === 'escaped'), time: Math.round(this.t),
        relics: this.relics.filter(r => r.taken).length, total: this.relics.length,
        stats: all.map(p => ({ id: p.id, name: p.name, color: p.color, status: p.status, cause: p.cause, blinks: p.blinks })) });
    }
  }

  newPose(m, dist) {
    const set = dist < 6 ? AGGRO : CALM;
    let p; do { p = set[Math.random() * set.length | 0]; } while (p === m.pose);
    return p;
  }

  snapshot() {
    const r2 = v => Math.round(v * 100) / 100;
    return { t: 'snap', T: r2(this.t), ph: this.phase, g: this.gate ? 1 : 0,
      m: this.monsters.map(m => [r2(m.x), r2(m.z), r2(m.yaw), m.pose, m.moving]),
      p: [...this.players.values()].map(p => [p.id, r2(p.x), r2(p.z), r2(p.yaw), r2(p.pitch), p.eyes, p.status, p.fl]),
      r: this.relics.map(r => r.taken ? 1 : 0) };
  }
  drain() { const e = this.events; this.events = []; return e; }
}
