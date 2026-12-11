// Hollow Manor: the grid map, collision, line of sight and monster pathfinding.
// One cell = CELL metres. x = column (east), z = row (south). Same map on every client.
export const CELL = 2.5, WALL_H = 4;

// # wall  . floor  B bookshelf (tall)  T table/pew/desk (low)  P pillar  p plinth with bust (low)
// R relic spot  M monster spawn  S player spawn  G iron gate  X courtyard (exit)
export const GRID = [
  '#################################',
  '#M......R.#.R.........#........R#',
  '#.........#.....M...............#',
  '#..BBBBB..#...........#..p...p..#',
  '#....R................#.........#',
  '#.........#..TTTTTTT..#....R....#',
  '#..BBBBB..#.....................#',
  '#.........#...........#..p...p..#',
  '#....R..............R.#.......M.#',
  '#.........#...........#.........#',
  '###.###########...##########.####',
  '#..............................M#',
  '#R......P...P.......P...P......R#',
  '#....M..........................#',
  '######.########...############.##',
  '#.........#...........#.........#',
  '#.R....BB.#...........#.R.TTT...#',
  '#.........#..P.....P..#.........#',
  '#...TT..................TTT.TTT.#',
  '#.........#....S.S....#.........#',
  '#.........#....S.S....#.TTT.TTT.#',
  '#.BBB.....#...........#.........#',
  '#.......R.######G######.TTT.TTT.#',
  '#M........####XXXXX####.M......R#',
  '#################################',
];
export const W = GRID[0].length, H = GRID.length;

// Rooms: name, cell rect [x0,z0,x1,z1], wallpaper tint, and whether a lamp lights it.
export const ROOMS = [
  { id: 'library', name: 'Library', r: [1, 1, 9, 9], tint: 0x5d6b4a },
  { id: 'dining', name: 'Dining hall', r: [11, 1, 21, 9], tint: 0x7a3b3b, lamp: [16, 5.5, 2.6, 0xffb36b, 1.4] },
  { id: 'gallery', name: 'Gallery', r: [23, 1, 31, 9], tint: 0x4b4f6e },
  { id: 'hall', name: 'Great hall', r: [1, 11, 31, 13], tint: 0x6b5a45 },
  { id: 'study', name: 'Study', r: [1, 15, 9, 23], tint: 0x3f5a5a },
  { id: 'foyer', name: 'Foyer', r: [11, 15, 21, 21], tint: 0x7a6a4a, lamp: [16, 18, 2.6, 0xffc27a, 1.7] },
  { id: 'chapel', name: 'Chapel', r: [23, 15, 31, 23], tint: 0x55465f, lamp: [27, 16.6, 1.2, 0xff9a4a, 1.3] },
  { id: 'yard', name: 'Courtyard', r: [14, 23, 18, 23], tint: 0x334, lamp: [16, 23.5, 3.5, 0x8fb3ff, 0.9] },
];
// Places a monster counts as "lit" without a flashlight (world metres): [x, z, radius]
export const LIT = ROOMS.filter(r => r.lamp).map(r => [r.lamp[0] * CELL, r.lamp[1] * CELL, r.id === 'yard' ? 7 : 9]);

export const ch = (cx, cz) => (cx < 0 || cz < 0 || cx >= W || cz >= H) ? '#' : GRID[cz][cx];
export const toCell = v => Math.floor(v / CELL);
export const center = c => (c + 0.5) * CELL;
export const roomAt = (x, z) => { const cx = toCell(x), cz = toCell(z); return ROOMS.find(r => cx >= r.r[0] && cx <= r.r[2] && cz >= r.r[1] && cz <= r.r[3]); };

// Movement solids. The gate only blocks while closed.
export function solidCell(c, gateOpen) { return c === '#' || c === 'B' || c === 'T' || c === 'P' || c === 'p' || (c === 'G' && !gateOpen); }
// Sight blockers (tables, pews, plinths and the barred gate can be seen past)
export function sightCell(c) { return c === '#' || c === 'B' || c === 'P'; }

export function cellsOf(chr) {
  const out = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (GRID[z][x] === chr) out.push([x, z]);
  return out;
}

// Push a circle (x,z,r) out of solids. Returns the corrected position.
export function collide(x, z, r, gateOpen) {
  for (let pass = 0; pass < 2; pass++) {
    const c0 = toCell(x - r), c1 = toCell(x + r), r0 = toCell(z - r), r1 = toCell(z + r);
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
      const c = ch(cx, cz);
      if (!solidCell(c, gateOpen)) continue;
      if (c === 'P') { // round pillar
        const px = center(cx), pz = center(cz), dx = x - px, dz = z - pz, d = Math.hypot(dx, dz), m = 0.62 + r;
        if (d < m && d > 1e-6) { x = px + dx / d * m; z = pz + dz / d * m; }
        continue;
      }
      const inset = c === 'p' ? 0.75 : c === 'G' ? 0.9 : 0; // plinths are smaller than a cell; the gate is a thin row of bars
      const bx0 = cx * CELL + (c === 'G' ? 0 : inset), bx1 = (cx + 1) * CELL - (c === 'G' ? 0 : inset);
      const bz0 = cz * CELL + inset, bz1 = (cz + 1) * CELL - inset;
      const qx = Math.max(bx0, Math.min(x, bx1)), qz = Math.max(bz0, Math.min(z, bz1));
      let dx = x - qx, dz = z - qz; const d = Math.hypot(dx, dz);
      if (d < r) {
        if (d > 1e-6) { x = qx + dx / d * r; z = qz + dz / d * r; }
        else { // centre inside the box: push out the shortest way
          const opts = [[x - bx0, -1, 0], [bx1 - x, 1, 0], [z - bz0, 0, -1], [bz1 - z, 0, 1]].sort((a, b) => a[0] - b[0]);
          x += opts[0][1] * (opts[0][0] + r); z += opts[0][2] * (opts[0][0] + r);
        }
      }
    }
  }
  return [x, z];
}

// Clear line of sight between two floor points (heights ignored: tall things block, low things don't).
export function los(ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.18);
  for (let i = 1; i < n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, cx = toCell(x), cz = toCell(z), c = ch(cx, cz);
    if (!sightCell(c)) continue;
    if (c === 'P') { if (Math.hypot(x - center(cx), z - center(cz)) < 0.6) return false; continue; }
    return false;
  }
  return true;
}

// Could a circle of radius r slide straight from a to b?
export function clearPath(ax, az, bx, bz, r) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.25));
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const [cx2, cz2] = collide(x, z, r, false);
    if (Math.abs(cx2 - x) > 0.02 || Math.abs(cz2 - z) > 0.02) return false;
  }
  return true;
}

// Breadth-first distance field (in cells) from a cell, over cells monsters can walk.
export function distField(sx, sz) {
  const D = new Int16Array(W * H).fill(-1), q = new Int16Array(W * H * 2);
  if (solidCell(ch(sx, sz), false)) return D;
  let h = 0, t = 0; D[sz * W + sx] = 0; q[t++] = sx; q[t++] = sz;
  while (h < t) {
    const x = q[h++], z = q[h++], d = D[z * W + x];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= W || nz >= H || D[nz * W + nx] >= 0 || solidCell(ch(nx, nz), false)) continue;
      D[nz * W + nx] = d + 1; q[t++] = nx; q[t++] = nz;
    }
  }
  return D;
}

// Next waypoint (world metres) for a walker at (x,z) heading down a distance field. Looks a few cells ahead and
// takes the farthest cell it can reach in a straight line, so paths cut corners smoothly instead of zig-zagging.
export function nextWaypoint(D, x, z, r) {
  let cx = toCell(x), cz = toCell(z);
  if (D[cz * W + cx] < 0) return null;
  const path = [];
  for (let i = 0; i < 6; i++) {
    const d = D[cz * W + cx]; if (d <= 0) break;
    let best = null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const v = D[(cz + dz) * W + cx + dx];
      if (v >= 0 && v < d && (!best || v < best[2])) best = [cx + dx, cz + dz, v];
    }
    if (!best) break;
    cx = best[0]; cz = best[1]; path.push([center(cx), center(cz)]);
  }
  for (let i = path.length - 1; i >= 0; i--) if (clearPath(x, z, path[i][0], path[i][1], r)) return path[i];
  return path[0] || null;
}

// Tiny seeded random number generator (mulberry32) so decor and rounds match on every client.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
