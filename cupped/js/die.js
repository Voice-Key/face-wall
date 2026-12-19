// Die orientation maths. No DOM.
//
// Directions are screen directions as the player sees them: N = toward the top of the
// screen, E = toward the right of the screen, up = toward the camera (top face).
// An orientation is { t, n, e }: the numbers on the top, north and east faces.
// Opposite faces add up to 7, so bottom = 7 - t, south = 7 - n, west = 7 - e.
//
// Dice come in two mirror-image layouts. `chir` (+1 or -1) says which one: +1 means
// faces 1, 2, 3 go counter-clockwise around their shared corner (most Western dice).

export const DIRS = ['N', 'E', 'S', 'W'];
export const DIRV = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };

// Tip over one bottom edge toward `dir`: the top face ends up facing that way.
export function roll(o, dir) {
  const { t, n, e } = o;
  switch (dir) {
    case 'N': return { t: 7 - n, n: t, e };
    case 'S': return { t: n, n: 7 - t, e };
    case 'E': return { t: 7 - e, n, e: t };
    case 'W': return { t: e, n, e: 7 - t };
  }
  throw new Error('bad dir ' + dir);
}
// Spin a quarter turn on the table (seen from above). Top stays on top.
export const spinCCW = o => ({ t: o.t, n: o.e, e: 7 - o.n });
export const spinCW = o => ({ t: o.t, n: 7 - o.e, e: o.n });

// face number -> unit normal in (east, north, up) coordinates
function normal(o, k) {
  if (k === o.t) return [0, 0, 1]; if (k === 7 - o.t) return [0, 0, -1];
  if (k === o.n) return [0, 1, 0]; if (k === 7 - o.n) return [0, -1, 0];
  if (k === o.e) return [1, 0, 0]; return [-1, 0, 0];
}
// +1 if 1-2-3 run counter-clockwise around their corner, -1 if clockwise
export function handedness(o) {
  const a = normal(o, 1), b = normal(o, 2), c = normal(o, 3);
  return Math.sign(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]));
}
// the east face for a given top and north face on a die of this handedness
export function eastFor(t, n, chir) {
  for (const e of [1, 2, 3, 4, 5, 6]) {
    if (e === t || e === 7 - t || e === n || e === 7 - n) continue;
    if (handedness({ t, n, e }) === chir) return e;
  }
  throw new Error(`no east face for t=${t} n=${n}`);
}

// All 24 orientations of a die with this handedness, and fast lookup tables.
export function makeStates(chir) {
  const list = [];
  for (let t = 1; t <= 6; t++) for (let n = 1; n <= 6; n++) {
    if (n === t || n === 7 - t) continue;
    list.push({ t, n, e: eastFor(t, n, chir) });
  }
  const key = o => o.t * 100 + o.n * 10 + o.e;
  const idx = new Map(list.map((o, i) => [key(o), i]));
  const find = o => { const i = idx.get(key(o)); if (i == null) throw new Error('not a state of this die: ' + JSON.stringify(o)); return i; };
  const rollT = DIRS.map(d => list.map(o => find(roll(o, d))));   // rollT[dirIndex][state] -> state
  const ccwT = list.map(o => find(spinCCW(o)));
  const cwT = list.map(o => find(spinCW(o)));
  const top = list.map(o => o.t);
  return { chir, list, find, rollT, ccwT, cwT, top, n: list.length };
}

// Where the pips go on each face, in face coordinates (-1..1, y down)
export const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};
