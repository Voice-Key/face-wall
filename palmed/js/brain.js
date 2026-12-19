// PALMED brain: pure logic, no DOM. Runs in the browser and in Node tests.
//
// Detections come from MediaPipe Hand Landmarker: 21 landmarks per hand in raw camera
// coordinates (0..1, not mirrored), metric "world" landmarks, and a Left/Right label.
//
// The tracker keeps two hand identities, A and B, for the whole game. Each frame it
// matches detections to A and B using where each hand should be (position + velocity)
// and which hand it looks like (MediaPipe's Left/Right label). Because one of your hands
// is always the left one and the other the right one, a single number `beta` holds the
// belief "A is the left hand". Position wins when hands are apart, the label wins when
// they overlap or come back after hiding.

export const TUNE = {
  LOST: 0.3,          // s without a detection before a hand counts as gone
  W_LABEL: 1.2,       // weight of the Left/Right label in matching
  CONTACT: 1.25,      // hands closer than this many hand sizes are "touching"
  OCCLUDE: 1.7,       // a hand that vanishes this close to the other one went behind it
  OPEN: 0.85,         // openness above this = open hand (real photos: flat hands 1.08-1.24, holding an item 1.0-1.06)
  FIST: 0.65,         // openness below this = closed fist (real fists 0.28-0.49)
  ITEM_HI: 2.6,       // palm score above this = something on the palm (real: items 4.1-5.4)
  ITEM_LO: 1.7,       // palm score below this = bare palm (real: bare 0.7-1.6)
  ITEM_RATIO: 1.6,    // item palm must beat the other palm by this factor
  LOCK_HOLD: 0.7,     // s the item must be seen on one palm to lock on
  FREEZE_SPEED: 0.75, // hand sizes per second counted as "still"
  FREEZE_HOLD: 1.3,   // s both hands must be still to trigger the reveal
  L_WEIGHT: 0.4,      // how much brightness differences count in the palm check
};

export const sig = x => 1 / (1 + Math.exp(-x));
export const logit = p => { p = Math.min(0.999, Math.max(0.001, p)); return Math.log(p / (1 - p)); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const avgPt = (lm, ids) => { const p = { x: 0, y: 0, z: 0 }; for (const i of ids) { p.x += lm[i].x; p.y += lm[i].y; p.z += lm[i].z || 0; } p.x /= ids.length; p.y /= ids.length; p.z /= ids.length; return p; };
const PALM = [0, 5, 9, 13, 17];

// How open the hand is: fingertip distance from the palm centre, in palm lengths.
// On real photos: flat open hands 1.08-1.24, peace sign 0.77, fists 0.28-0.49. Uses world landmarks
// (metric, hand-centred) so it doesn't change with distance or rotation.
export function openness(w) {
  const c = avgPt(w, PALM), len = d3(w[0], w[9]) || 1e-6;
  let s = 0; for (const t of [8, 12, 16, 20]) s += d3(w[t], c) / len;
  return s / 4;
}

// Turn one MediaPipe hand into the numbers the tracker needs.
// aspect = video width / height, so distances use square units.
export function makeDet(lm, wlm, hand, aspect) {
  const sq = p => ({ x: p.x * aspect, y: p.y });
  const c = sq(avgPt(lm, PALM));
  let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
  for (const p of lm) { const q = sq(p); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  const size = Math.max(d2(sq(lm[0]), sq(lm[9])), 0.45 * Math.hypot(x1 - x0, y1 - y0), 0.02);
  const name = hand?.categoryName || hand?.label || 'Left', sc = clamp(hand?.score ?? 0.5, 0.5, 0.99);
  return { lm, wlm, c, size, box: { x0, y0, x1, y1 }, pLeft: name === 'Left' ? sc : 1 - sc, open: wlm ? openness(wlm) : 1.5 };
}

// Drop a duplicate detection of the same hand (rare, but it would fake a second hand).
export function dedupe(dets) {
  if (dets.length < 2) return dets;
  const [a, b] = dets;
  return d2(a.c, b.c) < 0.35 * Math.max(a.size, b.size) ? [a] : dets;
}

function newTrack(id) {
  return { id, pos: null, vel: { x: 0, y: 0 }, size: 0.15, speed: 0, still: 9, hist: [], open: 1.5, palm: null, visible: false, lastSeen: -9, seenAt: -9, det: null, everSeen: false };
}

export class HandTracker {
  constructor() { this.reset(); }
  reset() {
    this.A = newTrack('A'); this.B = newTrack('B');
    this.beta = 0;                // log-odds that A is the left hand
    this.contact = null;          // current touching/overlap episode
    this.hidden = null;           // both hands out of view since…
    this.side = 0;                // which side A is on (for "crossed" events)
    this.conflict = 0;            // labels disagreeing with who-is-who, accumulated
    this.t = 0;
  }
  // The two physical hands were mixed up: trade everything but the names.
  swapIdentity() {
    const keys = Object.keys(this.A).filter(k => k !== 'id');
    for (const k of keys) { const v = this.A[k]; this.A[k] = this.B[k]; this.B[k] = v; }
    this.side = -this.side;
    if (this.contact) { const c = this.contact, o = c.openA; c.openA = c.openB; c.openB = o; }
  }
  get tracks() { return [this.A, this.B]; }
  other(tr) { return tr === this.A ? this.B : this.A; }
  pLeft(tr) { const p = sig(this.beta); return tr === this.A ? p : 1 - p; }
  get bothVisible() { return this.A.visible && this.B.visible; }
  get labelSure() { return Math.abs(this.beta) > 2.5; }

  cost(tr, det, t) {
    const pl = this.pLeft(tr), agree = pl * det.pLeft + (1 - pl) * (1 - det.pLeft);
    const labelCost = -Math.log(Math.max(agree, 0.02));
    let posCost = 0.6;
    if (tr.pos) {
      const gap = t - tr.lastSeen, h = Math.min(gap, 0.15);
      const pred = { x: tr.pos.x + tr.vel.x * h, y: tr.pos.y + tr.vel.y * h };
      const d = d2(det.c, pred) / Math.max(det.size, tr.size);
      posCost = gap < 0.35 ? Math.min(d * d, 12) : Math.min(d, 3) * 0.3;
    }
    return posCost + TUNE.W_LABEL * labelCost;
  }

  // dets: output of makeDet (0-2 of them). t in seconds. Returns a list of events.
  update(dets, t) {
    const ev = [], dt = Math.max(1e-3, Math.min(0.2, t - this.t || 0.033)); this.t = t;
    dets = dedupe(dets).slice(0, 2);
    const A = this.A, B = this.B;
    let asg = []; // [track, det]
    if (dets.length === 2) {
      const c1 = this.cost(A, dets[0], t) + this.cost(B, dets[1], t);
      const c2 = this.cost(A, dets[1], t) + this.cost(B, dets[0], t);
      asg = c1 <= c2 ? [[A, dets[0]], [B, dets[1]]] : [[A, dets[1]], [B, dets[0]]];
    } else if (dets.length === 1) {
      asg = [[this.cost(A, dets[0], t) <= this.cost(B, dets[0], t) ? A : B, dets[0]]];
    }
    const close = this.bothVisible && this.A.pos && this.B.pos && d2(A.pos, B.pos) < TUNE.CONTACT * 1.3 * (A.size + B.size) / 2;
    let frameE = 0;
    for (const [tr, det] of asg) {
      if (!tr.visible && tr.everSeen) ev.push({ type: 'found', id: tr.id, after: t - tr.lastSeen });
      if (tr.pos && t - tr.lastSeen < 0.35) {
        const nv = { x: (det.c.x - tr.pos.x) / dt, y: (det.c.y - tr.pos.y) / dt };
        tr.vel = { x: tr.vel.x * 0.5 + nv.x * 0.5, y: tr.vel.y * 0.5 + nv.y * 0.5 };
      } else tr.vel = { x: 0, y: 0 };
      tr.pos = { x: det.c.x, y: det.c.y };
      tr.size = tr.everSeen ? tr.size * 0.8 + det.size * 0.2 : det.size;
      tr.speed = tr.speed * 0.7 + 0.3 * Math.hypot(tr.vel.x, tr.vel.y) / tr.size;
      tr.open = tr.everSeen && tr.visible ? tr.open * 0.6 + det.open * 0.4 : det.open;
      // net movement over the last half second (jitter cancels out, real motion doesn't)
      if (!tr.visible) tr.hist = [];
      tr.hist.push({ t, x: det.c.x, y: det.c.y }); while (tr.hist.length > 2 && t - tr.hist[0].t > 0.5) tr.hist.shift();
      const h0 = tr.hist[0], span = t - h0.t;
      tr.still = span > 0.25 ? Math.hypot(det.c.x - h0.x, det.c.y - h0.y) / span / tr.size : 9;
      tr.det = det; tr.lastSeen = t; if (!tr.visible) tr.seenAt = t; tr.visible = true; tr.everSeen = true;
      frameE += logit(clamp(det.pLeft, 0.03, 0.97)) * (tr === A ? 1 : -1);
    }
    // Learn which hand is which (trust labels less while hands overlap). Once that is
    // well known, labels that keep contradicting it while the hands are apart mean the
    // tracker mixed the hands up during an overlap: swap them back instead of re-learning.
    if (asg.length) {
      const sure = Math.abs(this.beta) > 3, against = sure && Math.sign(frameE) === -Math.sign(this.beta) && Math.abs(frameE) > 1;
      if (close) this.beta = clamp(this.beta + frameE * 0.04, -10, 10);
      else if (against) {
        this.conflict += Math.abs(frameE);
        if (this.conflict > 55) { this.swapIdentity(); this.conflict = 0; ev.push({ type: 'relabel' }); }
      } else { this.conflict *= 0.85; this.beta = clamp(this.beta + frameE * 0.22, -10, 10); }
    }
    const got = new Set(asg.map(a => a[0]));
    for (const tr of this.tracks) {
      if (got.has(tr)) continue;
      tr.det = null;
      if (tr.visible && t - tr.lastSeen > TUNE.LOST) {
        tr.visible = false; tr.speed = 0; tr.still = 9; tr.palm = null;
        const o = this.other(tr), near = o.visible && o.pos && tr.pos && d2(tr.pos, o.pos) < TUNE.OCCLUDE * (tr.size + o.size) / 2;
        tr.lostNear = near;
        ev.push({ type: 'lost', id: tr.id, near });
      }
    }
    this.contacts(t, ev);
    // sides swapped?
    if (this.bothVisible) {
      const s = Math.sign(A.pos.x - B.pos.x), gap = Math.abs(A.pos.x - B.pos.x) / ((A.size + B.size) / 2);
      if (gap > 0.6) { if (this.side && s !== this.side) ev.push({ type: 'crossed' }); this.side = s; }
    }
    return ev;
  }

  contacts(t, ev) {
    const A = this.A, B = this.B;
    // both gone
    if (!A.visible && !B.visible && A.everSeen && B.everSeen) {
      if (!this.hidden) { this.hidden = { t0: t, fromContact: !!this.contact }; this.contact = null; ev.push({ type: 'bothGone' }); }
      return;
    }
    if (this.hidden) {
      const dur = t - this.hidden.t0; this.hidden = null;
      ev.push({ type: 'bothBack', dur });
    }
    let touching = false, occluded = false;
    if (A.visible && B.visible) touching = d2(A.pos, B.pos) < TUNE.CONTACT * (A.size + B.size) / 2;
    else {
      const gone = A.visible ? B : A, seen = A.visible ? A : B;
      if (gone.everSeen && gone.lostNear && t - gone.lastSeen < 2.5) { touching = true; occluded = true; }
    }
    if (touching && !this.contact) { this.contact = { t0: t, openA: A.visible ? A.open : 0, openB: B.visible ? B.open : 0, occluded }; ev.push({ type: 'touchStart' }); }
    if (this.contact) {
      if (touching) {
        const c = this.contact; c.occluded ||= occluded;
        if (A.visible) c.openA = Math.max(c.openA, A.open);
        if (B.visible) c.openB = Math.max(c.openB, B.open);
      } else {
        const c = this.contact; this.contact = null;
        ev.push({ type: 'touchEnd', dur: t - c.t0, openA: c.openA, openB: c.openB, occluded: c.occluded });
      }
    }
  }

  // nearest visible hand to a point (square units)
  nearest(p) {
    let best = null, bd = 1e9;
    for (const tr of this.tracks) if (tr.visible) { const d = d2(tr.pos, p); if (d < bd) { bd = d; best = tr; } }
    return best;
  }
}

// Belief that the item is in hand A, as log-odds.
export class ItemBelief {
  constructor() { this.lo = 0; this.log = []; }
  set(onA) { this.lo = onA ? 4.6 : -4.6; this.log = [`locked on ${onA ? 'A' : 'B'}`]; }
  get pA() { return sig(this.lo); }
  get guess() { return this.lo >= 0 ? 'A' : 'B'; }
  get confidence() { return Math.max(this.pA, 1 - this.pA); }
  // a handoff could have happened with probability s
  mix(s, why) { const p = this.pA, q = p * (1 - s) + (1 - p) * s; this.lo = logit(q); this.log.push(`${why}: swap ${(s * 100) | 0}% → A ${(q * 100) | 0}%`); }
  // evidence for the item being in hand `id`, as a log likelihood ratio
  evidence(id, llr, why) { this.lo = clamp(this.lo + (id === 'A' ? llr : -llr), -7, 7); this.log.push(`${why}: ${id} ${llr > 0 ? '+' : ''}${llr.toFixed(2)} → A ${(this.pA * 100) | 0}%`); }
}

// Chance that a touch hid a handoff. Passing something means at least one hand opens.
// Tight fists brushing past each other can't pass much (real test: crossings with
// fists at openness 0.25-0.33); a hand opening during the touch makes it likely.
export function swapChance(e) {
  let s = e.dur < 0.25 ? 0.04 : e.dur < 0.7 ? 0.07 : 0.12;
  const opened = Math.max(e.openA, e.openB);
  s += 0.26 * clamp((opened - TUNE.FIST * 0.75) / (TUNE.OPEN - TUNE.FIST * 0.75), 0, 1);
  if (e.occluded) s += 0.06;
  return Math.min(0.45, s);
}

// ---------- colour ----------
function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
export function toLab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
// lightness counts less: palms are often a bit darker or brighter than fingers
const labDist = (p, q) => Math.hypot((p[0] - q[0]) * TUNE.L_WEIGHT, p[1] - q[1], p[2] - q[2]);
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Where to look: points spread over the palm, and points on the fingers as the
// skin reference. Coordinates are raw landmark coords (0..1).
export function palmPoints(lm) {
  const poly = [0, 1, 5, 9, 13, 17].map(i => lm[i]);
  const C = { x: poly.reduce((s, p) => s + p.x, 0) / 6, y: poly.reduce((s, p) => s + p.y, 0) / 6 };
  const at = (P, t) => ({ x: C.x + (P.x - C.x) * t, y: C.y + (P.y - C.y) * t });
  const pts = [C];
  poly.forEach((P, i) => {
    for (const t of [0.3, 0.55, 0.75]) pts.push(at(P, t));
    const Q = poly[(i + 1) % 6], M = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
    for (const t of [0.4, 0.7]) pts.push(at(M, t));
  });
  return pts;
}
export function skinPoints(lm) {
  const L = (a, b, t) => ({ x: lm[a].x + (lm[b].x - lm[a].x) * t, y: lm[a].y + (lm[b].y - lm[a].y) * t });
  return [[6, 7], [10, 11], [14, 15], [18, 19], [7, 8], [11, 12], [15, 16], [19, 20]].map(([a, b]) => L(a, b, 0.5));
}

// How different the palm looks from the hand's own fingers. On real photos a bare
// palm or back of hand scores 0.7-1.6 and a coloured item 4.1-5.4. Grey/silver items
// on pale skin don't stand out (scored ~1.3), so the game asks for something colourful. sample(x, y) returns [L, a, b] at raw coords.
export function palmItemScore(lm, sample) {
  const skin = skinPoints(lm).map(p => sample(p.x, p.y)).filter(Boolean);
  const palm = palmPoints(lm).map(p => sample(p.x, p.y)).filter(Boolean);
  if (skin.length < 5 || palm.length < 12) return null;
  const ref = [0, 1, 2].map(k => median(skin.map(s => s[k])));
  const noise = median(skin.map(s => labDist(s, ref)));
  const d = palm.map(s => labDist(s, ref)).sort((a, b) => b - a);
  const top = d.slice(0, Math.max(4, Math.round(d.length * 0.4)));
  const S = top.reduce((a, b) => a + b, 0) / top.length;
  return { score: S / (noise + 6), S, noise };
}

// Pick the hand holding the item from two palm scores, or null if unclear.
export function whichPalm(sA, sB) {
  if (sA == null || sB == null) return null;
  if (sA > TUNE.ITEM_HI && sA > TUNE.ITEM_RATIO * sB) return 'A';
  if (sB > TUNE.ITEM_HI && sB > TUNE.ITEM_RATIO * sA) return 'B';
  return null;
}

// Fist-tightness clue: a fist wrapped round something can't close as far.
// c0 = openA - openB measured right after locking, while both fists were closed.
export function curlClue(c0, onA, c1) {
  const m0 = c0 * (onA ? 1 : -1), g = Math.abs(c0);
  if (m0 < 0.06) return null;            // the item doesn't change the fist shape enough
  return clamp(c1 / g, -1.5, 1.5) * 0.9; // llr for A
}
