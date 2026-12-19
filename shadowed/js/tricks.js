// Everything the shadow can do on its own, and the scheduler that decides when it misbehaves.
// Two kinds of trick:
//   mask   - your real outline from the camera, bent in time or space (freeze, slow-mo, opposite, grow)
//   puppet - the outline swaps to a body the shadow moves itself (wave, sneak off, dance, escape...)
// Puppet specs take scripted time t (seconds, 0..dur) and return a pose for figure.js. Cue times use the same clock.
import { spec, mixSpec, smooth, ramp, lerp, clamp, seg } from './figure.js?v=1';

const TAU = Math.PI * 2;

// side-on walking legs for a body facing fd (+1 right, -1 left): thigh swings, the knee folds as the leg comes forward
function legs(s, fd, ph, sw, kn) {
  const a = sw * Math.sin(ph), k1 = kn * Math.max(0, Math.cos(ph)), k2 = kn * Math.max(0, -Math.cos(ph));
  s.ll = [fd * a, fd * (a - k1)];
  s.rl = [-fd * a, fd * (-a - k2)];
}
// arms swing against the legs, forearms bent forward
function arms(s, fd, ph, sw, bend) {
  const a = sw * Math.sin(ph);
  s.la = [-fd * a, -fd * a + fd * bend];
  s.ra = [fd * a, fd * a + fd * bend];
}
function squat(s, k) {
  s.y = 0.24 * k;
  s.ll = [lerp(-0.05, -0.6, k), lerp(-0.03, 0.4, k)];
  s.rl = [lerp(0.05, 0.6, k), lerp(0.03, -0.4, k)];
}

export const TRICKS = {
  wave: {
    kind: 'puppet', label: 'Wave', w: 1.2, bored: true, dur: 3.4, cues: [[0.35, 'wave'], [1.6, 'wave']],
    spec(t) {
      const up = seg(t, 0, 0.5) * (1 - seg(t, 2.9, 3.4));
      const ph = Math.max(0, t - 0.5) * TAU * 2.1, wv = Math.sin(ph) * up;
      return spec({
        ra: [lerp(0.1, 2.25, up) + 0.07 * wv, lerp(0.05, 2.95, up) + 0.5 * wv],
        la: [-0.1 - 0.06 * up, -0.05 - 0.12 * up],
        lean: -0.06 * up, tilt: 0.1 * wv, y: -0.015 * up * Math.abs(Math.sin(ph)),
      });
    },
  },

  walk: {
    kind: 'puppet', label: 'Sneak off', w: 1.4, bored: true, dur: 5.8,
    setup(R, W) {
      const roomR = W - R.R.x - 0.5 * R.T, roomL = R.R.x - 0.5 * R.T;
      return { d: roomR >= roomL ? 1 : -1, dist: clamp(Math.max(roomR, roomL) / R.T - 0.5, 1.2, 2.6) };
    },
    cues(R) {
      const c = [[3.15, 'giggle'], [3.8, 'dash']];
      for (let i = 0; i < 6; i++) c.push([0.35 + i / 2.2, 'tip']); // tiptoes: two steps per cycle at 1.1 Hz
      for (let i = 0; i < 4; i++) c.push([3.8 + 0.15 + i / 3.4, 'step']);
      return c.sort((a, b) => a[0] - b[0]);
    },
    spec(t, c) {
      const d = c.d || 1, dist = c.dist || 2.4, s = spec();
      // side-on, except a quick turn through facing-front when it looks back at you (so its feet don't pop)
      s.pf = seg(t, 0, 0.35) * (1 - seg(t, 5.2, 5.55)) * (1 - (seg(t, 2.9, 3.05) - seg(t, 3.05, 3.2)));
      if (t < 2.85) { // sneak out on tiptoes, hands up like a cartoon burglar
        const ph = Math.max(0, t - 0.35) * TAU * 1.1, on = t > 0.35 && t < 2.75 ? smooth((t - 0.35) / 0.2) * smooth((2.75 - t) / 0.2) : 0;
        s.f = d; s.x = d * dist * smooth((t - 0.35) / 2.4);
        legs(s, d, ph, 0.16 * on, 0.95 * on);
        s.lean = d * 0.14 * s.pf;
        s.la = [lerp(-0.1, d * 0.55, s.pf), lerp(-0.05, d * 2.3, s.pf)];
        s.ra = [lerp(0.1, d * 0.35, s.pf), lerp(0.05, d * 2.0, s.pf)];
        s.y = -0.04 * s.pf - 0.03 * on * Math.abs(Math.sin(ph));
      } else if (t < 3.8) { // stop, look back at you, giggle behind a hand, then get ready to run
        s.x = d * dist; s.f = t < 3.05 ? d : -d;
        // (the giggling forearm goes over the top to the mouth, not down through the body)
        const g = seg(t, 3.05, 3.25), r = seg(t, 3.55, 3.8), shake = Math.sin(t * TAU * 8) * g * (1 - r);
        s.la = [lerp(lerp(d * 0.55, -d * 0.55, g), 0, r), lerp(lerp(d * 2.3, d * (Math.PI * 2 - 2.75), g), 0, r)];
        s.ra = [lerp(lerp(d * 0.35, d * 0.1, g), 0, r), lerp(lerp(d * 2.0, d * 0.05, g), 0, r)];
        s.ll = [0, 0]; s.rl = [0, 0];
        s.lean = lerp(d * 0.14, -d * 0.06, g) * (1 - r); s.y = (-0.04 * (1 - g) + 0.012 * shake) * (1 - r); s.tilt = 0.08 * shake;
      } else { // run back
        const k = ramp((t - 3.8) / 1.4), ph = (t - 3.8) * TAU * 1.7, on = smooth((5.2 - t) / 0.2) * smooth((t - 3.8) / 0.15);
        s.f = -d; s.x = d * dist * (1 - smooth(k));
        legs(s, -d, ph, 0.24 * on, 1.15 * on);
        arms(s, -d, ph, 0.7 * on, 1.3 * on);
        s.lean = -d * 0.2 * on; s.y = -0.035 * on * Math.abs(Math.cos(ph));
      }
      return s;
    },
  },

  dance: {
    kind: 'puppet', label: 'Dance', w: 1.1, bored: true, dur: 5.6, cues: [[0, 'dance']],
    spec(t) {
      const s = spec(), ph = t * TAU * 1.1, bt = t * 2.2; // 132 bpm
      const amp = seg(t, 0, 0.3) * (1 - seg(t, 5.2, 5.6));
      const dip = 1 - Math.abs(Math.sin(Math.PI * bt)); // 1 on each beat
      s.y = 0.06 * dip * amp;
      const kb = 0.18 * dip * amp;
      s.ll = [-0.08 - kb, -0.03 + kb]; s.rl = [0.08 + kb, 0.03 - kb];
      s.x = 0.1 * Math.sin(ph) * amp;
      const p = 0.5 - 0.5 * Math.cos(Math.PI * bt); // disco point: up on one beat, down across on the next
      const A = { ra: [lerp(-0.5, 2.5, p), lerp(-0.45, 2.65, p)], la: [-0.75, 0.55], lean: -0.1 * (p - 0.5) };
      const B = { la: [-2.75 + 0.3 * Math.sin(ph), -3.0 + 0.35 * Math.sin(ph)], ra: [2.75 + 0.3 * Math.sin(ph), 3.0 + 0.35 * Math.sin(ph)], lean: 0.14 * Math.sin(ph) };
      const k = seg(t, 2.65, 2.95), arm = mixSpec({ la: A.la, ra: A.ra, lean: A.lean }, B, k);
      const out = mixSpec(s, { ...s, ...arm }, amp);
      return out;
    },
  },

  stretch: {
    kind: 'puppet', label: 'Stretch', w: 0.9, bored: true, dur: 3.8, cues: [[0.25, 'yawn']],
    spec(t) {
      const up = seg(t, 0, 1.1) * (1 - seg(t, 2.9, 3.7));
      const L = seg(t, 1.1, 1.6) - seg(t, 1.75, 2.15), R = seg(t, 2.0, 2.4) - seg(t, 2.55, 2.95);
      return spec({
        la: [lerp(-0.1, -2.95, up), lerp(-0.05, -3.1, up)], ra: [lerp(0.1, 2.95, up), lerp(0.05, 3.1, up)],
        lean: up * 0.28 * (R - L), y: -0.05 * up,
      });
    },
  },

  escape: {
    kind: 'puppet', label: 'Escape', w: 1.2, dur: 4.6, cues: [[0.5, 'boing'], [2.3, 'fall'], [2.72, 'thud'], [3.65, 'tada']],
    setup(R) { return { off: -(R.R.y / R.T + 3.2) }; },
    spec(t, c) {
      const s = spec(), off = c.off ?? -8;
      const crouch = spec(); squat(crouch, 1); crouch.la = [-0.45, -0.3]; crouch.ra = [0.45, 0.3];
      const rocket = spec({ la: [-2.9, -3.05], ra: [2.9, 3.05], ll: [-0.02, -0.02], rl: [0.02, 0.02] });
      const drop = spec({ la: [-2.4, -2.2], ra: [2.4, 2.2], ll: [-0.1, -0.05], rl: [0.1, 0.05] });
      const land = spec({ la: [-1.35, -1.1], ra: [1.35, 1.1] }); squat(land, 1);
      if (t < 0.5) {
        const k = seg(t, 0, 0.45); squat(s, k);
        s.la = [lerp(-0.1, -0.45, k), lerp(-0.05, -0.3, k)]; s.ra = [lerp(0.1, 0.45, k), lerp(0.05, 0.3, k)];
      } else if (t < 2.3) { // launch straight up (arms shoot up as it leaves) and off the top of the wall
        const k = ramp((t - 0.5) / 0.4);
        Object.assign(s, mixSpec(crouch, rocket, seg(t, 0.5, 0.64)));
        s.y = lerp(0.24, off, 1 - (1 - k) * (1 - k));
      } else if (t < 2.72) { // fall back in, getting ready to land
        const k = ramp((t - 2.3) / 0.42);
        Object.assign(s, mixSpec(mixSpec(rocket, drop, seg(t, 2.3, 2.4)), land, seg(t, 2.56, 2.72)));
        s.y = lerp(off, 0.24, k * k);
      } else if (t < 3.1) { // land in a crouch, arms out for balance
        squat(s, 1 - 0.3 * seg(t, 2.9, 3.1));
        s.la = [-1.35, -1.1]; s.ra = [1.35, 1.1];
      } else { // stand up, ta-da
        const st = seg(t, 3.1, 3.55); squat(s, 0.7 * (1 - st));
        const v = seg(t, 3.55, 3.8) * (1 - seg(t, 4.2, 4.55));
        s.la = [lerp(lerp(-1.35, -0.1, st), -2.4, v), lerp(lerp(-1.1, -0.05, st), -2.5, v)];
        s.ra = [lerp(lerp(1.35, 0.1, st), 2.4, v), lerp(lerp(1.1, 0.05, st), 2.5, v)];
      }
      return s;
    },
  },

  bow: {
    kind: 'puppet', label: 'Bow', w: 0.8, dur: 3.6, cues: [[1.15, 'tada']],
    setup(R, W) { return { pd: R.R.x < W / 2 ? 1 : -1 }; },
    spec(t, c) {
      const d = c.pd || 1, s = spec();
      const turn = seg(t, 0, 0.4) * (1 - seg(t, 3.0, 3.5)), b = seg(t, 0.4, 1.3) * (1 - seg(t, 2.1, 2.9));
      s.pf = 0.75 * turn; s.f = d;
      s.lean = d * 1.05 * b; s.x = -d * 0.12 * b; s.tilt = d * 0.25 * b;
      const front = [d * lerp(0.1, 0.4, b), d * lerp(0.05, -1.4, b)];
      const back = [-d * lerp(0.1, 1.5, b), -d * lerp(0.05, 1.75, b)];
      if (d > 0) { s.ra = front; s.la = back; } else { s.la = front; s.ra = back; }
      return s;
    },
  },

  laugh: {
    kind: 'puppet', label: 'Laugh at you', w: 1.0, dur: 3.6, cues: [[0.45, 'giggle'], [1.6, 'giggle']],
    setup(R, W) { return { pd: R.R.x < W / 2 ? 1 : -1 }; },
    spec(t, c) {
      const d = c.pd || 1, s = spec();
      const point = seg(t, 0, 0.35) * (1 - seg(t, 1.25, 1.55));
      const hold = seg(t, 1.35, 1.7) * (1 - seg(t, 3.1, 3.55));
      const shake = Math.sin(t * TAU * 7) * seg(t, 0.4, 0.6) * (1 - seg(t, 3.0, 3.4));
      const pointing = [d * lerp(0.1, 1.5, point), d * lerp(0.05, 1.58, point)];
      if (d > 0) s.ra = pointing; else s.la = pointing;
      const belly = { la: [-0.35, 1.35], ra: [0.35, -1.35], ll: [-0.16, 0.05], rl: [0.16, -0.05] };
      const out = mixSpec(s, { ...s, ...belly }, hold);
      out.y = 0.014 * shake + 0.07 * hold; out.lean = 0.05 * shake; out.tilt = 0.14 * shake + d * 0.1 * point;
      return out;
    },
  },

  freeze: {
    kind: 'mask', label: 'Freeze', w: 1.1, dur: rand => 2.6 + 1.2 * rand(),
    cues(R) { return [[0, 'freeze'], [R.dur - 0.14, 'snap']]; },
  },

  lag: {
    kind: 'mask', label: 'Slow-mo', w: 0.9, dur: 4.5, needHist: 1.1, cues: [[0, 'slow'], [3.4, 'fast']],
    delay(t) { return t < 0.9 ? smooth(t / 0.9) : t < 3.4 ? 1 : Math.max(0, 1 - (t - 3.4)); },
  },

  mirror: {
    kind: 'mask', label: 'Opposite', w: 0.9, dur: 5.0, cues: [[0, 'mirror'], [4.65, 'mirror']],
    sx(t) { return Math.cos(Math.PI * seg(t, 0, 0.35) * (1 - seg(t, 4.65, 5.0))); },
  },

  grow: {
    kind: 'mask', label: 'Grow huge', w: 0.9, dur: 5.0, cues: [[0, 'grow'], [3.6, 'shrink']],
    g(t) { return t < 3.6 ? 1 + 0.85 * seg(t, 0, 1.6) : 1 + 0.85 * (1 - smooth((t - 3.6) / 1.2)); },
  },
};

export const ORDER = ['wave', 'walk', 'dance', 'stretch', 'escape', 'bow', 'laugh', 'freeze', 'lag', 'mirror', 'grow'];
export const MISCHIEF = { chill: [16, 28], normal: [8, 16], chaos: [3, 7] };

// seconds from the start of a trick to the moment it is completely over (puppets blend in and back out)
export const PUPPET_IN = 0.2, PUPPET_BLEND = 0.4, PUPPET_BACK = 0.5, PUPPET_OUT = 0.2;
export function totalTime(name, dur) {
  return TRICKS[name].kind === 'puppet' ? PUPPET_IN + dur + PUPPET_BACK + PUPPET_OUT : dur;
}
export function cueList(name, R) {
  const c = TRICKS[name].cues;
  return typeof c === 'function' ? c(R) : (c || []);
}

export class Director {
  constructor(rand = Math.random) { this.rand = rand; this.timer = 5; this.recent = []; }
  reset(first = 5) { this.timer = first; }
  next(level) { const [a, b] = MISCHIEF[level] || MISCHIEF.normal; this.timer = a + (b - a) * this.rand(); }
  // dt in seconds. ok(name) says whether a trick is possible right now. Returns a trick name or null.
  tick(dt, level, bored, ok) {
    this.timer -= dt * (bored ? 2.2 : 1);
    if (this.timer > 0) return null;
    const pool = ORDER.filter(n => !this.recent.includes(n) && ok(n));
    if (!pool.length) { this.timer = 0.5; return null; }
    const wt = n => TRICKS[n].w * (bored && TRICKS[n].bored ? 2 : 1);
    let r = this.rand() * pool.reduce((s, n) => s + wt(n), 0), pick = pool[pool.length - 1];
    for (const n of pool) { r -= wt(n); if (r <= 0) { pick = n; break; } }
    this.recent.push(pick); if (this.recent.length > 4) this.recent.shift();
    this.next(level);
    return pick;
  }
}
