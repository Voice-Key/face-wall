// Test district for milestones 1–2: one breakable glass office tower, a parking deck and a shop
// with grabbable props, plus a static miniature city around them.
import * as THREE from 'three';

const V = THREE.Vector3;
const rand = (a, b) => a + Math.random() * (b - a);
function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------- textures ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function glassFace(g, w, h, cracked, lobby) {
  const sky = g.createLinearGradient(0, 0, w * 0.4, h);
  sky.addColorStop(0, lobby ? '#3f5a6e' : '#bfe4fb'); sky.addColorStop(0.55, lobby ? '#26394a' : '#6fa9d6'); sky.addColorStop(1, lobby ? '#1c2a36' : '#3e78ad');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  // sun glint streaks
  g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.moveTo(w * 0.1, 0); g.lineTo(w * 0.32, 0); g.lineTo(w * 0.05, h); g.lineTo(-w * 0.15, h); g.fill();
  g.fillStyle = '#d8d4cc'; g.fillRect(0, h * 0.86, w, h * 0.14); // floor slab band
  g.fillStyle = '#e9e6df'; g.fillRect(0, 0, w * 0.04, h); g.fillRect(w * 0.48, 0, w * 0.04, h); g.fillRect(w * 0.96, 0, w * 0.04, h); // mullions
  if (cracked) {
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2;
    for (let k = 0; k < 2; k++) {
      const cx = w * (0.25 + k * 0.5), cy = h * rand(0.3, 0.6);
      for (let i = 0; i < 9; i++) {
        g.beginPath(); g.moveTo(cx, cy); let x = cx, y = cy; const a = Math.random() * Math.PI * 2;
        for (let j = 0; j < 4; j++) { x += Math.cos(a + rand(-.4, .4)) * w * 0.07; y += Math.sin(a + rand(-.4, .4)) * h * 0.07; g.lineTo(x, y); }
        g.stroke();
      }
      g.fillStyle = 'rgba(20,30,40,.35)'; g.beginPath(); g.arc(cx, cy, w * 0.05, 0, 7); g.fill();
    }
  }
}
function windowsTex(base, win, frame, rows = 1, cols = 2) {
  return canvasTex(128, 144, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const x = 10 + c * (w - 20) / cols, y = 18 + r * (h - 36) / rows, ww = (w - 20) / cols - 12, hh = (h - 36) / rows - 14;
      g.fillStyle = frame; g.fillRect(x - 3, y - 3, ww + 6, hh + 6);
      const gr = g.createLinearGradient(x, y, x + ww, y + hh); gr.addColorStop(0, win); gr.addColorStop(1, '#1d3550');
      g.fillStyle = gr; g.fillRect(x, y, ww, hh);
      if (Math.random() < 0.3) { g.fillStyle = 'rgba(255,236,170,.55)'; g.fillRect(x, y + hh * 0.5, ww, hh * 0.5); }
    }
  });
}

function boxUV(w, h, d, tw = 4, th = 4.5) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv; // faces: +x,-x,+y,-y,+z,-z (4 verts each)
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i; uv.setXY(k, uv.getX(k) * sizes[f][0] / tw, uv.getY(k) * sizes[f][1] / th);
  }
  return geo;
}

// Merge many transformed box geometries (selected face groups only) into one geometry per material.
class Merger {
  constructor() { this.buckets = new Map(); }
  add(key, geo, matrix, groups) {
    if (!this.buckets.has(key)) this.buckets.set(key, []);
    this.buckets.get(key).push({ geo, matrix, groups });
  }
  build(materials, scene, shadows = true) {
    for (const [key, list] of this.buckets) {
      const pos = [], nor = [], uv = [], idx = []; let base = 0;
      const p = new V(), n = new V(), nm = new THREE.Matrix3();
      for (const { geo, matrix, groups } of list) {
        nm.getNormalMatrix(matrix);
        const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, I = geo.index;
        const gs = groups ? geo.groups.filter((g, i) => groups.includes(i)) : [{ start: 0, count: I ? I.count : P.count }];
        const remap = new Map();
        for (const g of gs) for (let k = g.start; k < g.start + g.count; k++) {
          const vi = I ? I.getX(k) : k;
          if (!remap.has(vi)) {
            remap.set(vi, base++);
            p.fromBufferAttribute(P, vi).applyMatrix4(matrix); pos.push(p.x, p.y, p.z);
            n.fromBufferAttribute(N, vi).applyMatrix3(nm).normalize(); nor.push(n.x, n.y, n.z);
            uv.push(U ? U.getX(vi) : 0, U ? U.getY(vi) : 0);
          }
          idx.push(remap.get(vi));
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, materials[key]); m.castShadow = shadows; m.receiveShadow = true; scene.add(m);
    }
  }
}

// ---------- the destructible tower ----------
class Building {
  constructor(city, o) {
    Object.assign(this, o); // x,z,cols,rows,levels,cw,cd,lh
    this.city = city;
    this.W = this.cols * this.cw; this.D = this.rows * this.cd; this.H = this.levels * this.lh;
    this.group = new THREE.Group(); this.group.position.set(this.x, 0, this.z);
    city.scene.add(this.group);
    const M = city.mats;
    this.geo = new THREE.BoxGeometry(this.cw * 0.985, this.lh * 0.985, this.cd * 0.985);
    this.chunks = [];
    for (let L = 0; L < this.levels; L++) for (let c = 0; c < this.cols; c++) for (let r = 0; r < this.rows; r++) {
      const outer = c === 0 || c === this.cols - 1 || r === 0 || r === this.rows - 1;
      const mesh = new THREE.Mesh(this.geo, M.concrete);
      mesh.castShadow = true; mesh.receiveShadow = true;
      const ch = { L, c, r, outer, mesh, home: new V((c - (this.cols - 1) / 2) * this.cw, L * this.lh + this.lh / 2, (r - (this.rows - 1) / 2) * this.cd) };
      this.chunks.push(ch); this.group.add(mesh);
    }
    // rooftop decor rides on the top chunks
    const top = this.chunks.filter(ch => ch.L === this.levels - 1);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 8, 6), M.metal); ant.position.set(0, this.lh / 2 + 4, 0);
    top.find(ch => ch.c === 1 && ch.r === 1)?.mesh.add(ant);
    const pent = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.4, 3.6), M.concrete); pent.position.set(0, this.lh / 2 + 1.2, 0);
    top.find(ch => ch.c === 3 && ch.r === 1)?.mesh.add(pent);
    this.falling = [];
    this.reset();
  }

  // one geometry per face pattern, faces regrouped as [glass, concrete, roof] => at most 3 draw calls a chunk
  geoFor(ch) {
    const kinds = ['c', 'c', ch.L === this.levels - 1 ? 'r' : 'c', 'c', 'c', 'c'];
    if (ch.c === this.cols - 1) kinds[0] = 'g'; if (ch.c === 0) kinds[1] = 'g';
    if (ch.r === this.rows - 1) kinds[4] = 'g'; if (ch.r === 0) kinds[5] = 'g';
    const key = kinds.join('');
    this.geoCache ??= {};
    if (!this.geoCache[key]) {
      const g = this.geo.clone(), src = this.geo.index.array, idx = []; g.clearGroups();
      ['g', 'c', 'r'].forEach((k, mi) => {
        const start = idx.length;
        kinds.forEach((kk, f) => { if (kk === k) for (let i = 0; i < 6; i++) idx.push(src[f * 6 + i]); });
        if (idx.length > start) g.addGroup(start, idx.length - start, mi);
      });
      g.setIndex(idx); this.geoCache[key] = g;
    }
    return this.geoCache[key];
  }
  matsFor(ch, cracked) {
    const M = this.city.mats;
    const side = ch.L === 0 ? (cracked ? M.lobbyCracked : M.lobby) : (cracked ? M.glassCracked : M.glass);
    return [side, M.concrete, M.roof];
  }

  reset() {
    for (const f of this.falling) this.city.scene.remove(f.group);
    this.falling = [];
    for (const ch of this.chunks) {
      Object.assign(ch, { alive: true, attached: true, hp: ch.outer && ch.L > 0 ? 1 : 2, cracked: false });
      this.group.add(ch.mesh); ch.mesh.position.copy(ch.home); ch.mesh.quaternion.identity(); ch.mesh.visible = true;
      ch.mesh.geometry = this.geoFor(ch); ch.mesh.material = this.matsFor(ch, false);
    }
    this.levelScored = new Array(this.levels).fill(false);
    this.collapsed = 0;
  }

  worldCenter(ch, out = new V()) { return ch.attached ? out.copy(ch.home).add(this.group.position) : ch.mesh.getWorldPosition(out); }

  sweep(a, b, r) {
    let best = null; const dir = b.clone().sub(a), len = dir.length();
    if (len < 1e-6) dir.set(0, 0, -1); else dir.divideScalar(len);
    const hx = this.cw / 2 + r, hy = this.lh / 2 + r, hz = this.cd / 2 + r, c = new V();
    for (const ch of this.chunks) {
      if (!ch.alive || !ch.attached) continue;
      this.worldCenter(ch, c);
      // slab test of segment against expanded box
      let t0 = 0, t1 = Math.max(len, 1e-6), ok = true;
      for (const [ax, h] of [['x', hx], ['y', hy], ['z', hz]]) {
        const o = a[ax] - c[ax], d = dir[ax];
        if (Math.abs(d) < 1e-8) { if (Math.abs(o) > h) { ok = false; break; } continue; }
        let ta = (-h - o) / d, tb = (h - o) / d; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) { ok = false; break; }
      }
      if (ok && (!best || t0 < best.t)) {
        const p = a.clone().addScaledVector(dir, t0); // contact on the expanded box -> clamp onto the real surface
        p.x = Math.max(c.x - this.cw / 2, Math.min(c.x + this.cw / 2, p.x));
        p.y = Math.max(c.y - this.lh / 2, Math.min(c.y + this.lh / 2, p.y));
        p.z = Math.max(c.z - this.cd / 2, Math.min(c.z + this.cd / 2, p.z));
        best = { kind: 'chunk', chunk: ch, b: this, t: t0, point: p };
      }
    }
    return best;
  }

  crack(ch) {
    if (ch.cracked || !ch.outer) return;
    ch.cracked = true; ch.mesh.material = this.matsFor(ch, true);
  }

  // power: 0 rattle, 1 break, 2 heavy
  damage(point, power, dir, cause) {
    const rad = power === 2 ? 5.2 : power === 1 ? 3.4 : 4;
    const c = new V(); let broke = 0, glass = false;
    const hits = [];
    for (const ch of this.chunks) {
      if (!ch.alive || !ch.attached) continue;
      const d = this.worldCenter(ch, c).distanceTo(point) - 2.2;
      if (d < rad) hits.push([ch, d]);
    }
    hits.sort((p, q) => p[1] - q[1]);
    hits.forEach(([ch, d], i) => {
      if (power === 0) { if (ch.outer && !ch.cracked) { this.crack(ch); glass = true; } return; }
      let dmg = (i === 0 || d < rad * 0.4) ? 2 : 1; if (power === 2 && d < rad * 0.6) dmg += 1;
      ch.hp -= dmg;
      if (ch.hp <= 0) { this.breakChunk(ch, dir, power); broke++; if (ch.outer) glass = true; }
      else if (ch.outer) { if (!ch.cracked) glass = true; this.crack(ch); }
    });
    if (broke) { this.scoreLevels(point, cause); this.checkSupport(dir, cause); }
    return { broke, glass };
  }

  breakChunk(ch, dir, power) {
    ch.alive = false; ch.mesh.visible = false;
    const c = this.worldCenter(ch, new V()), fx = this.city.fx;
    const n = power === 2 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const p = c.clone().add(new V(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-1.5, 1.5)));
      const v = dir.clone().multiplyScalar(rand(8, 16) * (power || 0.5)).add(new V(rand(-6, 6), rand(2, 10), rand(-6, 6)));
      fx.debrisPiece(p, v, rand(1, 2.2), Math.random() < 0.25 ? 'dark' : 'concrete');
    }
    if (ch.outer) fx.shardsAt(c, dir, 6);
    fx.dustAt(c, 1, 2);
  }

  scoreLevels(point, cause) {
    const per = this.cols * this.rows;
    for (let L = 0; L < this.levels; L++) {
      if (this.levelScored[L]) continue;
      const gone = this.chunks.filter(ch => ch.L === L && !ch.alive).length;
      if (gone / per >= 0.4) {
        this.levelScored[L] = true;
        this.city.score(400, new V(this.x, (L + 0.5) * this.lh, this.z + this.D / 2), 'SECTION', cause);
      }
    }
  }

  checkSupport(dir, cause) {
    const per = this.cols * this.rows;
    for (let L = 0; L < this.levels - 1; L++) {
      const atL = this.chunks.filter(ch => ch.L === L && ch.attached);
      const above = this.chunks.filter(ch => ch.L > L && ch.attached && ch.alive);
      if (!above.length) continue;
      const alive = atL.filter(ch => ch.alive).length;
      // a whole edge line gone (front, back or a side) is enough to topple the floors above toward it
      const gone = f => atL.filter(f).every(ch => !ch.alive);
      const edge = gone(ch => ch.r === this.rows - 1) || gone(ch => ch.r === 0) || gone(ch => ch.c === 0) || gone(ch => ch.c === this.cols - 1);
      if (alive / per < 0.5 || edge) { this.collapseAbove(L, dir, cause); return; }
    }
  }

  collapseAbove(L, hitDir, cause) {
    const missing = this.chunks.filter(ch => ch.L === L && !ch.alive);
    const cen = new V(); missing.forEach(ch => cen.add(ch.home)); cen.divideScalar(Math.max(1, missing.length)); cen.y = 0;
    let d = cen.clone();
    if (d.length() < 0.8) d = hitDir.clone().setY(0).negate(); // pushed from the front: fall away from the fist
    if (d.lengthSq() < 1e-4) d.set(0, 0, 1);
    d.normalize();
    // pivot at the footprint edge on the weakened side, at the top of the broken level
    const s = Math.min(this.W / 2 / Math.max(1e-3, Math.abs(d.x)), this.D / 2 / Math.max(1e-3, Math.abs(d.z)));
    const pivotLocal = new V(d.x * s, (L + 1) * this.lh, d.z * s);
    const group = new THREE.Group(); group.position.copy(pivotLocal).add(this.group.position);
    this.city.scene.add(group);
    const chunks = this.chunks.filter(ch => ch.L > L && ch.attached && ch.alive);
    for (const ch of chunks) { group.attach(ch.mesh); ch.attached = false; }
    for (const ch of this.chunks) if (ch.L > L && ch.attached) ch.attached = false; // dead ones above go too
    const axis = new V(0, 1, 0).cross(d).normalize();
    const levels = [...new Set(chunks.map(ch => ch.L))];
    this.falling.push({ group, axis, angle: 0, w: 0, sink: 0, chunks, d, levels, cause, t: 0 });
    this.city.sound.collapse(this.city.pan(group.position));
    this.city.onCollapseStart?.();
  }

  update(dt) {
    for (const f of [...this.falling]) {
      f.t += dt;
      f.w += (0.7 + 5.2 * Math.sin(f.angle + 0.06)) * dt;
      f.angle += f.w * dt;
      f.sink = Math.min(3, f.sink + dt * 2.5);
      f.group.quaternion.setFromAxisAngle(f.axis, f.angle);
      f.group.position.y -= dt * 2.5 * (f.sink < 3 ? 1 : 0);
      let low = Infinity; const p = new V();
      for (const ch of f.chunks) { ch.mesh.getWorldPosition(p); low = Math.min(low, p.y); this.city.knockProps(p, 4, f); }
      if (f.angle > 1.2 || low < 2.4 || f.t > 4) this.shatter(f);
    }
  }

  shatter(f) {
    const fx = this.city.fx, p = new V(), pivot = f.group.position.clone();
    f.chunks.forEach((ch, i) => {
      ch.mesh.getWorldPosition(p);
      const rel = p.clone().sub(pivot);
      const v = new V().crossVectors(f.axis, rel).multiplyScalar(f.w).add(new V(rand(-4, 4), rand(0, 5), rand(-4, 4)));
      fx.debrisPiece(p.clone(), v, rand(1.6, 2.8), Math.random() < 0.3 ? 'dark' : 'concrete');
      if (i % 2 === 0) fx.debrisPiece(p.clone().add(new V(rand(-1, 1), 0, rand(-1, 1))), v.clone().multiplyScalar(0.8), rand(1, 1.8), ch.outer ? 'glass' : 'concrete');
      if (ch.outer && i % 3 === 0) fx.shardsAt(p, v.clone().normalize(), 3);
      if (i % 3 === 0) fx.dustAt(new V(p.x, 1.5, p.z), 2, 5, v.clone().setY(0).multiplyScalar(0.3), 1.6);
      ch.alive = false; ch.mesh.visible = false;
    });
    this.city.scene.remove(f.group);
    this.falling.splice(this.falling.indexOf(f), 1);
    const mid = pivot.clone().addScaledVector(f.d, 8); mid.y = 6;
    fx.dustAt(mid, 14, 16, null, 2.2);
    this.collapsed++;
    for (const L of f.levels) if (!this.levelScored[L]) { this.levelScored[L] = true; this.city.score(400, new V(this.x, (L + .5) * this.lh, this.z), 'SECTION', f.cause); }
    this.city.score(1000, mid.clone().setY(18), 'COLLAPSE!', f.cause);
    this.city.sound.thud(this.city.pan(mid), 2.2);
    this.city.jolt(1.6);
  }

  roofChunkAt(x, z) {
    const lx = x - this.x, lz = z - this.z;
    const c = Math.round(lx / this.cw + (this.cols - 1) / 2), r = Math.round(lz / this.cd + (this.rows - 1) / 2);
    return this.chunks.find(ch => ch.L === this.levels - 1 && ch.c === c && ch.r === r);
  }
}

// ---------- grabbable / smashable props ----------
class Prop {
  constructor(city, kind, group, pos, half, radius, points, support) {
    Object.assign(this, { city, kind, group, half, radius, points, support });
    this.home = pos.clone(); this.homeRot = group.rotation.y;
    this.vel = new V(); this.spin = new V(); this.mats = [];
    group.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); this.mats.push(o.material); o.castShadow = true; o.receiveShadow = true; } });
    city.scene.add(group);
    this.reset();
  }
  get pos() { return this.group.position; }
  reset() {
    this.group.position.copy(this.home); this.group.rotation.set(0, this.homeRot, 0); this.group.scale.set(1, 1, 1);
    this.state = 'rest'; this.wrecked = false; this.scored = false; this.vel.set(0, 0, 0); this.spin.set(0, 0, 0);
    this.heldBy = null; this.mats.forEach(m => { m.emissive?.setHex(0); if (m.userData.c0 != null) m.color.setHex(m.userData.c0); });
    this.cause = null;
  }
  highlight(on) { this.mats.forEach(m => m.emissive?.setHex(on ? 0x664400 : 0)); }
  wreck(label) {
    if (this.wrecked) return;
    this.wrecked = true; this.group.scale.set(1.08, 0.55, 1.08);
    this.mats.forEach(m => { if (m.userData.c0 == null) m.userData.c0 = m.color.getHex(); m.color.multiplyScalar(0.55); });
    this.city.fx.dustAt(this.pos.clone(), 2, 2);
    this.city.sound.metal(this.city.pan(this.pos));
    if (!this.scored) { this.scored = true; this.city.score(this.points, this.pos.clone().setY(this.pos.y + 3), label || (this.kind === 'car' ? 'CRUNCH' : 'SMASH'), this.cause); }
  }
  launch(vel, cause) { this.state = 'flying'; this.vel.copy(vel); this.spin.set(rand(-4, 4), rand(-4, 4), rand(-4, 4)); this.cause = cause; }

  update(dt) {
    const city = this.city;
    if (this.state === 'held') return;
    if (this.state === 'rest') {
      if (this.support === 'tower') { const ch = city.tower.roofChunkAt(this.pos.x, this.pos.z); if (!ch || !ch.alive || !ch.attached) this.launch(new V(0, 0, 0), this.cause); }
      return;
    }
    const prev = this.pos.clone();
    this.vel.y -= 46 * dt;
    this.pos.addScaledVector(this.vel, dt);
    this.group.rotation.x += this.spin.x * dt; this.group.rotation.y += this.spin.y * dt; this.group.rotation.z += this.spin.z * dt;
    const sp = this.vel.length();
    // thrown into the tower
    if (sp > 8) {
      const hit = city.tower.sweep(prev, this.pos, this.radius * 0.7);
      if (hit) {
        const power = sp > 45 ? 2 : sp > 20 ? 1 : 0;
        city.applyDamage(hit, power, this.vel.clone().normalize(), this.cause || 'throw');
        this.pos.copy(hit.point); this.vel.multiplyScalar(-0.2);
        if (power >= 1) this.wreck();
      }
    }
    // land on statics / ground
    let top = 0;
    for (const c of city.statics) if (this.pos.x > c.min.x - 0.5 && this.pos.x < c.max.x + 0.5 && this.pos.z > c.min.z - 0.5 && this.pos.z < c.max.z + 0.5 && prev.y - this.half >= c.max.y - 0.6) top = Math.max(top, c.max.y);
    if (this.pos.y - this.half < top) {
      const impact = Math.abs(this.vel.y);
      this.pos.y = top + this.half;
      if (impact > 20 || sp > 26) { this.wreck(); city.sound.thud(city.pan(this.pos), 0.6); }
      this.vel.y = impact > 6 ? impact * 0.25 : 0; this.vel.x *= 0.5; this.vel.z *= 0.5; this.spin.multiplyScalar(0.5);
      if (this.vel.length() < 1.5) { this.vel.set(0, 0, 0); this.state = 'rest'; this.support = top > 0 ? 'static' : 'ground'; this.group.rotation.x = this.group.rotation.z = 0; }
    }
  }
}

function carMesh(color) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c2a36, roughness: 0.2 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.3, 2.4), paint); body.position.y = -0.2;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.1, 2.2), dark); cab.position.set(-0.3, 1.0, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 2.25), paint); roof.position.set(-0.3, 1.6, 0);
  g.add(body, cab, roof);
  const wg = new THREE.CylinderGeometry(0.62, 0.62, 0.5, 12); wg.rotateX(Math.PI / 2);
  for (const [x, z] of [[1.9, 1.15], [-1.9, 1.15], [1.9, -1.15], [-1.9, -1.15]]) { const w = new THREE.Mesh(wg, tire); w.position.set(x, -0.75, z); g.add(w); }
  return g;
}
function tankMesh() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x9a6a3e, roughness: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.6, metalness: 0.4 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 3.4, 16), wood); body.position.y = 0.6;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.2, 16), metal); cap.position.y = 2.9;
  g.add(body, cap);
  for (const [x, z] of [[1.3, 1.3], [-1.3, 1.3], [1.3, -1.3], [-1.3, -1.3]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2, 0.3), metal); l.position.set(x, -2, z); g.add(l); }
  return g;
}
function acMesh() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.6, metalness: 0.3 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 2.6), m); g.add(b);
  const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 14), new THREE.MeshStandardMaterial({ color: 0x333 })); fan.position.y = 0.95; g.add(fan);
  return g;
}

// ---------- the city ----------
export class City {
  constructor(scene, fx, sound, onScore) {
    Object.assign(this, { scene, fx, sound, onScore });
    this.statics = []; this.walls = []; // walls: every building footprint, for walking collision
    this.mats = {
      concrete: new THREE.MeshStandardMaterial({ color: 0xcfc8bb, roughness: 0.9 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x9b9a95, roughness: 0.95 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.5, metalness: 0.5 }),
      glass: new THREE.MeshStandardMaterial({ map: canvasTex(128, 144, (g, w, h) => glassFace(g, w, h, false, false), false), roughness: 0.18, metalness: 0.15 }),
      glassCracked: new THREE.MeshStandardMaterial({ map: canvasTex(128, 144, (g, w, h) => glassFace(g, w, h, true, false), false), roughness: 0.4, metalness: 0.1 }),
      lobby: new THREE.MeshStandardMaterial({ map: canvasTex(128, 144, (g, w, h) => glassFace(g, w, h, false, true), false), roughness: 0.2 }),
      lobbyCracked: new THREE.MeshStandardMaterial({ map: canvasTex(128, 144, (g, w, h) => glassFace(g, w, h, true, true), false), roughness: 0.4 }),
    };
    this.buildEnvironment();
    this.tower = new Building(this, { x: 0, z: -40, cols: 5, rows: 3, levels: 7, cw: 4, cd: 4, lh: 4.5 });
    this.buildLandmarks();
    this.camPos = new V(0, 30, 0);
    this.jolt = () => {};
  }

  pan(p) { return Math.max(-1, Math.min(1, (p.x - this.camPos.x) / 40)); }
  score(points, pos, label, cause) { this.onScore?.(points, pos, label, cause); }

  addStatic(mesh, w, h, d, collide = true) {
    mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh);
    if (collide) {
      const p = mesh.position, c = { min: new V(p.x - w / 2, p.y - h / 2, p.z - d / 2), max: new V(p.x + w / 2, p.y + h / 2, p.z + d / 2) };
      this.statics.push(c); this.fx.colliders.push(c);
    }
  }

  buildEnvironment() {
    const scene = this.scene;
    scene.background = canvasTex(4, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#5aa6e8'); gr.addColorStop(0.55, '#9fd0f2'); gr.addColorStop(0.8, '#ffe3bd'); gr.addColorStop(1, '#ffd3a1');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }, false);
    scene.fog = new THREE.Fog(0xcfe0ee, 160, 560);
    scene.add(new THREE.HemisphereLight(0xe6f3ff, 0x8a7a66, 1.0));
    const sun = new THREE.DirectionalLight(0xfff0d4, 2.4);
    sun.position.set(70, 130, 30); sun.target.position.set(0, 0, -35);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 320 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
    scene.add(sun, sun.target);

    // ground + roads
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ color: 0x9c9a93, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    const roadTex = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#4a4d52'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.fillStyle = '#f2f0e6'; g.fillRect(10, 0, 5, h); g.fillRect(w - 15, 0, 5, h);
      g.fillStyle = '#f2c22e'; for (let y = 0; y < h; y += 64) { g.fillRect(w / 2 - 6, y, 4, 36); g.fillRect(w / 2 + 2, y, 4, 36); }
      g.fillStyle = '#f2f0e6'; // little painted arrow
      g.beginPath(); g.moveTo(w * 0.25, 70); g.lineTo(w * 0.31, 110); g.lineTo(w * 0.27, 110); g.lineTo(w * 0.27, 150); g.lineTo(w * 0.23, 150); g.lineTo(w * 0.23, 110); g.lineTo(w * 0.19, 110); g.fill();
    });
    const road = (x, z, w, len, alongX) => {
      const t = roadTex.clone(); t.needsUpdate = true; t.repeat.set(1, len / w);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
      m.rotation.x = -Math.PI / 2; if (alongX) m.rotation.z = Math.PI / 2;
      m.position.set(x, 0.02, z); m.receiveShadow = true; scene.add(m);
    };
    road(0, -23, 12, 600, true);       // cross street in front of the landmarks
    road(0, 60, 12, 166, false);       // street the kaiju stands in
    road(0, -90, 12, 600, true);
    road(-60, -40, 12, 600, false); road(60, -40, 12, 600, false);
    const walkMat = new THREE.MeshStandardMaterial({ color: 0xc9c5bb, roughness: 0.95 });
    for (const z of [-30.2, -15.8]) { const s = new THREE.Mesh(new THREE.BoxGeometry(600, 0.3, 2.4), walkMat); s.position.set(0, 0.15, z); s.receiveShadow = true; scene.add(s); }

    // background city (static), seeded so it looks the same every load
    const R = seeded(7);
    const wallMats = [
      windowsTex('#d9cdb8', '#8fb8d8', '#efe9de'), windowsTex('#a5573f', '#9cc3df', '#e7d7c4'),
      windowsTex('#7f98a8', '#bfe0f5', '#dfe7ec'), windowsTex('#e6dfcf', '#6e9cc4', '#ffffff', 1, 3), windowsTex('#4f7a78', '#bde6f0', '#d7e9e6')
    ].map(t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    const roofMat = this.mats.roof;
    const blocked = (x0, x1, z0, z1) => {
      const hit = (a0, a1, b0, b1) => a0 < b1 && a1 > b0;
      if (hit(z0, z1, -32, -14)) return true;                 // cross street
      if (hit(x0, x1, -8, 8) && z1 > -32) return true;        // kaiju street
      if (hit(z0, z1, -97, -83) || hit(x0, x1, -67, -53) || hit(x0, x1, 53, 67)) return true;
      if (hit(x0, x1, -32, 32) && hit(z0, z1, -48, -28)) return true; // landmark lot
      if (hit(x0, x1, -16, 16) && hit(z0, z1, -14, 24)) return true;  // keep the kaiju's sides open
      return false;
    };
    const merge = new Merger(), mats = { roof: roofMat, metal: this.mats.metal, tank: new THREE.MeshStandardMaterial({ color: 0x8c6a4a, roughness: 0.85 }) };
    wallMats.forEach((m, i) => mats['w' + i] = m);
    const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1.2, 1.2, 2.4, 10);
    const M4 = (x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion(), new V(sx, sy, sz));
    for (let gx = -240; gx < 240; gx += 15) for (let gz = -300; gz < 120; gz += 15) {
      const w = 9 + R() * 4, d = 9 + R() * 4, x = gx + 7.5, z = gz + 7.5;
      if (blocked(x - w / 2, x + w / 2, z - d / 2, z + d / 2)) continue;
      const dist = Math.hypot(x, z + 30);
      if (dist > 330 || R() < 0.12) continue;
      const near = dist < 60;
      const h = Math.round((near ? 6 + R() * 14 : 12 + R() * (dist > 120 ? 60 : 38)) / 4.5) * 4.5;
      const geo = boxUV(w, h, d), mtx = M4(x, h / 2, z), wi = Math.floor(R() * wallMats.length);
      merge.add('w' + wi, geo, mtx, [0, 1, 4, 5]); merge.add('roof', geo, mtx, [2]);
      this.walls.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
      if (dist < 90) { const c = { min: new V(x - w / 2, 0, z - d / 2), max: new V(x + w / 2, h, z + d / 2) }; this.statics.push(c); this.fx.colliders.push(c); }
      if (R() < 0.5 && dist < 200) { // rooftop clutter
        const ox = x + (R() - .5) * w * 0.5, oz = z + (R() - .5) * d * 0.5;
        if (R() < 0.5) merge.add('metal', box, M4(ox, h + 0.7, oz, 2 + R() * 2, 1.4, 2 + R() * 2));
        else merge.add('tank', cyl, M4(ox, h + 1.2, oz));
      }
    }
    merge.build(mats, scene);
  }

  buildLandmarks() {
    const scene = this.scene, M = this.mats;
    // open parking deck (left)
    const deck = new THREE.Group(); deck.position.set(-22, 0, -36);
    const slab = new THREE.MeshStandardMaterial({ color: 0xbdb7aa, roughness: 0.9 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0xe0cf5a, roughness: 0.8 });
    for (let i = 1; i <= 4; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(16, 0.8, 16), slab); s.position.y = i * 3 - 0.4; s.castShadow = s.receiveShadow = true; deck.add(s);
      const p = new THREE.Mesh(new THREE.BoxGeometry(16.2, 1, 0.4), stripe); p.position.set(0, i * 3 + 0.5, 8); deck.add(p);
    }
    for (const x of [-7.6, 0, 7.6]) for (const z of [-7.6, 0, 7.6]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.8), slab); c.position.set(x, 6, z); c.castShadow = true; deck.add(c); }
    scene.add(deck);
    const dc = { min: new V(-30, 0, -44), max: new V(-14, 12, -28) }; this.statics.push(dc); this.fx.colliders.push(dc);

    // shopping block (right)
    const shop = new THREE.Mesh(boxUV(14, 9, 12, 4.6, 4.5), [0, 0, 0, 0, 0, 0].map((_, i) => i === 2 || i === 3 ? M.roof : new THREE.MeshStandardMaterial({ map: windowsTex('#f0e4cc', '#7fb3d9', '#c0392b', 1, 1), roughness: .8 })));
    shop.position.set(21, 4.5, -37); this.addStatic(shop, 14, 9, 12);
    const awn = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.4, 2.2), new THREE.MeshStandardMaterial({ color: 0xd8452e })); awn.position.set(21, 3.6, -30.4); awn.rotation.x = 0.25; scene.add(awn);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(8, 1.6, 0.4), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x332200 })); sign.position.set(21, 7.6, -30.8); scene.add(sign);

    // props
    this.props = [
      new Prop(this, 'car', carMesh(0xf2c12e), new V(-19, 12 + 1.35, -31), 1.35, 3.0, 250, 'static'),
      new Prop(this, 'car', carMesh(0xd23b2f), new V(-25, 12 + 1.35, -34), 1.35, 3.0, 250, 'static'),
      new Prop(this, 'car', carMesh(0x3b6fd2), new V(-7, 1.35, -25.5), 1.35, 3.0, 250, 'ground'),
      new Prop(this, 'tank', tankMesh(), new V(17, 9 + 3.0, -33), 3.0, 2.8, 100, 'static'),
      new Prop(this, 'ac', acMesh(), new V(-6, 31.5 + 0.9, -36.5), 0.9, 2.2, 100, 'tower'),
      new Prop(this, 'ac', acMesh(), new V(5, 31.5 + 0.9, -42), 0.9, 2.2, 100, 'tower'),
    ];
    this.props[0].group.rotation.y = this.props[0].homeRot = 0.3;
    this.props[2].group.rotation.y = this.props[2].homeRot = 0.05;
  }

  // nearest contact along a swept fist path
  sweep(a, b, r) {
    let best = this.tower.sweep(a, b, r);
    const dir = b.clone().sub(a), len = dir.length();
    for (const p of this.props) {
      if (p.state === 'held') continue;
      // segment–sphere
      const rr = r + p.radius, ap = p.pos.clone().sub(a);
      const t = len > 1e-6 ? Math.max(0, Math.min(len, ap.dot(dir) / len)) : 0;
      const closest = a.clone().addScaledVector(dir, len > 1e-6 ? t / len : 0);
      if (closest.distanceTo(p.pos) < rr && (!best || t < best.t)) best = { kind: 'prop', prop: p, t, point: closest };
    }
    return best;
  }

  applyDamage(hit, power, dir, cause) {
    const res = this.tower.damage(hit.point, power, dir, cause);
    const pan = this.pan(hit.point);
    if (res.glass) this.sound.glass(pan, power === 2 ? 8 : 4);
    if (power === 0) this.sound.rattle(pan);
    return res;
  }

  // a fist or a falling section hitting things
  hit(hit, power, dir, mode, vel, cause) {
    const pan = this.pan(hit.point);
    if (hit.kind === 'chunk') {
      this.sound.punch(power, pan);
      this.applyDamage(hit, power, dir, cause);
      if (power >= 1) this.fx.dustAt(hit.point, power * 2, 3);
    } else {
      const p = hit.prop; p.cause = cause;
      if (mode === 'smash' && p.state === 'rest') { this.sound.punch(power, pan); p.wreck('SMASH'); }
      else { this.sound.punch(0, pan); this.sound.whoosh(pan); p.launch(vel.clone().multiplyScalar(0.85).add(new V(0, 10, 0)), cause); if (power >= 1) p.wreck(); }
    }
  }

  knockProps(p, r, src) {
    for (const pr of this.props) if (pr.state === 'rest' && pr.pos.distanceTo(p) < r + pr.radius) { pr.cause = src.cause; pr.launch(new V(rand(-6, 6), 4, rand(-6, 6)), src.cause); pr.wreck(); }
  }

  nearestProp(pos, reach, exclude) {
    let best = null, bd = Infinity;
    for (const p of this.props) { if (p === exclude || p.state === 'held') continue; const d = p.pos.distanceTo(pos) - p.radius; if (d < reach && d < bd) { bd = d; best = p; } }
    return best;
  }

  // can the kaiju (a circle of radius r at x,z) stand here?
  blocked(x, z, r) {
    const hit = (x0, x1, z0, z1) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r;
    for (const w of this.walls) if (hit(w.x0, w.x1, w.z0, w.z1)) return true;
    for (const c of this.statics) if (c.max.y > 3 && hit(c.min.x, c.max.x, c.min.z, c.max.z)) return true;
    const T = this.tower;
    if (T.chunks.some(ch => ch.L <= 1 && ch.alive && ch.attached)) if (hit(T.x - T.W / 2, T.x + T.W / 2, T.z - T.D / 2, T.z + T.D / 2)) return true;
    return Math.abs(x) > 230 || z > 110 || z < -290;
  }
  crushUnderfoot(p, r) {
    for (const pr of this.props) if (pr.state === 'rest' && !pr.wrecked && pr.pos.y < 4 && Math.hypot(pr.pos.x - p.x, pr.pos.z - p.z) < r + pr.radius) pr.wreck('STOMP');
  }

  update(dt) { this.tower.update(dt); for (const p of this.props) p.update(dt); }
  reset() { this.tower.reset(); this.props.forEach(p => p.reset()); this.fx.clear(); }
}
