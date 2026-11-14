// Particles (debris, glass shards, dust) and synthesized sound.
import * as THREE from 'three';

const G = 46; // gravity in game units/s² (miniature-set feel: heavier than real scale)

function dustTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(235,225,205,1)'); gr.addColorStop(0.5, 'rgba(210,198,178,.55)'); gr.addColorStop(1, 'rgba(200,190,170,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.colliders = []; // [{min,max}] top surfaces debris can land on
    this.debris = []; this.maxDebris = 240;
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.mats = {
      concrete: new THREE.MeshStandardMaterial({ color: 0xc4bcae, roughness: 0.92 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x7d7a74, roughness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x8fc4e8, roughness: 0.15, metalness: 0.3 }),
    };
    this.shards = []; this.maxShards = 160;
    this.shardGeo = new THREE.PlaneGeometry(0.9, 0.55);
    this.shardMat = new THREE.MeshStandardMaterial({ color: 0xd2efff, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    this.dust = []; this.maxDust = 90; this.dustTex = dustTexture();
  }

  _recycle(list, max, make) {
    if (list.length < max) { const o = make(); list.push(o); return o; }
    let oldest = list[0]; for (const o of list) if (o.born < oldest.born) oldest = o;
    return oldest;
  }

  debrisPiece(pos, vel, size, mat = 'concrete') {
    const d = this._recycle(this.debris, this.maxDebris, () => {
      const m = new THREE.Mesh(this.box, this.mats.concrete); m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m); return { mesh: m, v: new THREE.Vector3(), av: new THREE.Vector3() };
    });
    d.mesh.material = this.mats[mat] || this.mats.concrete;
    d.mesh.visible = true; d.mesh.position.copy(pos);
    d.mesh.scale.set(size * (0.7 + Math.random() * 0.6), size * (0.5 + Math.random() * 0.5), size * (0.7 + Math.random() * 0.6));
    d.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    d.v.copy(vel); d.av.set((Math.random() - .5) * 10, (Math.random() - .5) * 10, (Math.random() - .5) * 10);
    d.born = performance.now(); d.sleep = false;
    return d;
  }

  shardsAt(pos, dir, n = 6) {
    for (let i = 0; i < n; i++) {
      const s = this._recycle(this.shards, this.maxShards, () => { const m = new THREE.Mesh(this.shardGeo, this.shardMat); this.scene.add(m); return { mesh: m, v: new THREE.Vector3(), av: new THREE.Vector3() }; });
      s.mesh.visible = true; s.mesh.position.copy(pos).add(new THREE.Vector3((Math.random() - .5) * 3, (Math.random() - .5) * 3, (Math.random() - .5) * 3));
      s.v.copy(dir).multiplyScalar(8 + Math.random() * 14).add(new THREE.Vector3((Math.random() - .5) * 12, Math.random() * 10, (Math.random() - .5) * 12));
      s.av.set(Math.random() * 14, Math.random() * 14, 0); s.born = performance.now(); s.life = 1.6 + Math.random();
      s.mesh.scale.setScalar(0.6 + Math.random());
    }
  }

  dustAt(pos, n = 4, spread = 3, vel = null, big = 1) {
    for (let i = 0; i < n; i++) {
      const p = this._recycle(this.dust, this.maxDust, () => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dustTex, transparent: true, depthWrite: false, color: 0xe8dcc6 }));
        this.scene.add(sp); return { sp, v: new THREE.Vector3() };
      });
      p.sp.visible = true;
      p.sp.position.copy(pos).add(new THREE.Vector3((Math.random() - .5) * spread, Math.random() * spread * 0.4, (Math.random() - .5) * spread));
      const ang = Math.random() * Math.PI * 2;
      p.v.set(Math.cos(ang) * (4 + Math.random() * 6) * big, 1 + Math.random() * 3, Math.sin(ang) * (4 + Math.random() * 6) * big);
      if (vel) p.v.add(vel);
      p.s0 = (4 + Math.random() * 4) * big; p.born = performance.now(); p.life = 1.4 + Math.random() * 0.9;
    }
  }

  landY(x, z, y) { // highest collider top under (x,z) that is below y
    let top = 0;
    for (const c of this.colliders) if (x > c.min.x && x < c.max.x && z > c.min.z && z < c.max.z && c.max.y <= y + 0.5 && c.max.y > top) top = c.max.y;
    return top;
  }

  update(dt) {
    const now = performance.now();
    for (const d of this.debris) {
      if (!d.mesh.visible || d.sleep) continue;
      d.v.y -= G * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      d.mesh.rotation.x += d.av.x * dt; d.mesh.rotation.y += d.av.y * dt; d.mesh.rotation.z += d.av.z * dt;
      const p = d.mesh.position, half = d.mesh.scale.y * 0.5;
      const floor = this.landY(p.x, p.z, p.y) + half;
      if (p.y < floor) {
        p.y = floor;
        if (Math.abs(d.v.y) < 4) { d.v.set(0, 0, 0); d.sleep = true; }
        else { d.v.y *= -0.28; d.v.x *= 0.55; d.v.z *= 0.55; d.av.multiplyScalar(0.5); }
      }
    }
    for (const s of this.shards) {
      if (!s.mesh.visible) continue;
      const age = (now - s.born) / 1000;
      if (age > s.life) { s.mesh.visible = false; continue; }
      s.v.y -= G * 0.8 * dt; s.mesh.position.addScaledVector(s.v, dt);
      s.mesh.rotation.x += s.av.x * dt; s.mesh.rotation.y += s.av.y * dt;
      if (s.mesh.position.y < 0.2) { s.mesh.position.y = 0.2; s.v.set(0, 0, 0); s.av.set(0, 0, 0); }
    }
    for (const p of this.dust) {
      if (!p.sp.visible) continue;
      const age = (now - p.born) / 1000, k = age / p.life;
      if (k >= 1) { p.sp.visible = false; continue; }
      p.v.multiplyScalar(1 - dt * 1.6); p.sp.position.addScaledVector(p.v, dt);
      p.sp.scale.setScalar(p.s0 * (1 + k * 2.2));
      p.sp.material.opacity = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.85;
    }
  }

  clear() {
    for (const d of this.debris) d.mesh.visible = false;
    for (const s of this.shards) s.mesh.visible = false;
    for (const p of this.dust) p.sp.visible = false;
  }
}

// ---------- Sound: everything synthesized with WebAudio ----------
export class Sound {
  constructor() { this.ctx = null; }
  start() {
    try {
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
        const ctx = this.ctx = new C();
        this.master = ctx.createGain(); this.master.gain.value = 0.85;
        const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
        this.master.connect(comp).connect(ctx.destination);
        const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }
      this.ctx.resume();
    } catch (e) { this.ctx = null; }
  }
  _out(pan) {
    const g = this.ctx.createGain();
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0)); g.connect(p).connect(this.master); }
    else g.connect(this.master);
    return g;
  }
  noise(t0, dur, type, f0, f1, q, gain, pan) {
    if (!this.ctx) return;
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = this._out(pan); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.01, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g); src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
  }
  tone(t0, dur, type, f0, f1, gain, pan) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = this._out(pan); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  // close crack of the fist, then the deeper groan of the structure
  punch(power, pan) {
    if (!this.ctx) return; const t = this.now;
    this.noise(t, 0.07, 'highpass', 2200, 1200, 0.7, 0.55 + power * 0.15, pan);
    this.tone(t, 0.22, 'sine', 140, 45, 0.7, pan);
    if (power >= 1) {
      this.noise(t + 0.05, 0.5 + power * 0.3, 'lowpass', 600, 120, 1, 0.5 + power * 0.15, pan * 0.6);
      this.tone(t + 0.08, 0.6 + power * 0.3, 'sawtooth', 70, 38, 0.12 + power * 0.06, pan * 0.5);
    }
  }
  rattle(pan) { if (!this.ctx) return; const t = this.now; this.tone(t, 0.14, 'sine', 95, 60, 0.35, pan); this.noise(t, 0.12, 'bandpass', 320, 200, 2, 0.25, pan); }
  glass(pan, n = 5) {
    if (!this.ctx) return; const t = this.now;
    for (let i = 0; i < n; i++) {
      const dt = Math.random() * 0.25;
      this.noise(t + dt, 0.12 + Math.random() * 0.15, 'bandpass', 6000 + Math.random() * 3000, 3500, 3, 0.18, pan + (Math.random() - .5) * 0.4);
      this.tone(t + dt, 0.15, 'sine', 2600 + Math.random() * 2000, 2000, 0.05, pan);
    }
  }
  metal(pan) {
    if (!this.ctx) return; const t = this.now;
    this.tone(t, 0.18, 'square', 210, 70, 0.16, pan); this.noise(t, 0.25, 'bandpass', 1400, 600, 2.5, 0.35, pan);
    this.tone(t + 0.02, 0.35, 'triangle', 520, 300, 0.08, pan);
  }
  thud(pan, big = 1) { if (!this.ctx) return; const t = this.now; this.tone(t, 0.35 * big, 'sine', 90, 32, 0.6, pan); this.noise(t, 0.3 * big, 'lowpass', 500, 90, 1, 0.45, pan); }
  collapse(pan) {
    if (!this.ctx) return; const t = this.now;
    this.noise(t, 2.6, 'lowpass', 420, 60, 0.8, 0.8, pan);
    this.tone(t, 2.0, 'sawtooth', 55, 30, 0.12, pan);
    for (let i = 0; i < 6; i++) this.noise(t + 0.2 + i * 0.25 + Math.random() * 0.15, 0.18, 'bandpass', 900 + Math.random() * 600, 300, 1.5, 0.3, pan + (Math.random() - .5) * 0.6);
  }
  whoosh(pan) { if (!this.ctx) return; this.noise(this.now, 0.3, 'bandpass', 380, 1400, 1.2, 0.18, pan); }
  grab() { if (!this.ctx) return; const t = this.now; this.tone(t, 0.08, 'triangle', 330, 220, 0.12, 0); }
  beep(f = 660, d = 0.15) { if (!this.ctx) return; this.tone(this.now, d, 'square', f, f, 0.12, 0); }
}
