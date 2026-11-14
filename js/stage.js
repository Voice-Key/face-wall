// The game-show studio: runway, pool, audience, lights, contestant avatars, the walls and effects.
import * as THREE from 'three';
import { traceBody, Hole, BODY } from './poses.js?v=1';

const V = THREE.Vector3;
const rnd = (a, b) => a + Math.random() * (b - a);
export const SUITS = [0x2f7bff, 0xff4f3a];

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class Stage {
  constructor(scene, mobile) {
    this.scene = scene; this.t = 0;
    scene.background = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0b0820'); gr.addColorStop(0.55, '#2a1650'); gr.addColorStop(1, '#5b2a6e'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    scene.fog = new THREE.Fog(0x2a1650, 38, 90);
    scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x3a2050, 0.9));
    const key = new THREE.DirectionalLight(0xfff2e0, 2.0); key.position.set(4, 9, 6); key.target.position.set(0, 1, -1);
    key.castShadow = true; key.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    Object.assign(key.shadow.camera, { left: -7, right: 7, top: 6, bottom: -2, near: 1, far: 30 }); key.shadow.bias = -0.0005;
    scene.add(key, key.target);
    for (const [x, c] of [[-5, 0xff3fa4], [5, 0x3fd2ff]]) { const s = new THREE.SpotLight(c, 60, 30, 0.45, 0.5, 1.5); s.position.set(x, 9, 2); s.target.position.set(0, 0, -2); scene.add(s, s.target); }

    // runway the walls slide along
    const floorTex = canvasTex(256, 512, (g, w, h) => {
      g.fillStyle = '#e8e4f2'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#d4cfe6'; for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 32);
      g.fillStyle = '#ff3fa4'; g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h);
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(1, 10);
    const run = new THREE.Mesh(new THREE.BoxGeometry(11, 0.4, 62), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.05 }));
    run.position.set(0, -0.2, -30.4); run.receiveShadow = true; scene.add(run);
    // pool behind the contestant
    this.pool = new THREE.Mesh(new THREE.PlaneGeometry(13, 5, 40, 16), new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } }, transparent: false,
      vertexShader: `uniform float t; varying vec2 vUv; varying float vH; void main(){ vUv=uv; vec3 p=position; float h=sin(p.x*2.1+t*2.)*0.04+sin(p.y*3.3+t*1.6)*0.04; p.z+=h; vH=h; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: `uniform float t; varying vec2 vUv; varying float vH; void main(){ vec3 deep=vec3(0.02,0.35,0.75), lite=vec3(0.35,0.85,1.); float c=smoothstep(-0.06,0.08,vH); float sp=pow(max(0.,sin(vUv.x*60.+t*3.)*sin(vUv.y*30.-t*2.)),12.); gl_FragColor=vec4(mix(deep,lite,c*0.6)+sp*0.5,1.); }`
    }));
    this.pool.rotation.x = -Math.PI / 2; this.pool.position.set(0, -0.35, 3.1); scene.add(this.pool);
    const tile = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    for (const [w, d, x, z] of [[13.4, 0.3, 0, 0.55], [13.4, 0.3, 0, 5.65], [0.3, 5.4, -6.6, 3.1], [0.3, 5.4, 6.6, 3.1]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), tile); m.position.set(x, -0.15, z); scene.add(m); }

    // the gate the walls come out of
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x241a3a, roughness: 0.6 });
    for (const x of [-5.6, 5.6]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 6, 0.8), gateMat); p.position.set(x, 3, -44); scene.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(12, 1, 0.8), gateMat); top.position.set(0, 6, -44); scene.add(top);
    this.bulbs = [];
    for (let i = 0; i < 26; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
      const u = i / 25; const x = -5.6 + u * 11.2; b.position.set(x, 6.55, -43.55); scene.add(b); this.bulbs.push(b);
    }
    // LED side panels + audience bleachers
    const led = canvasTex(256, 128, (g, w, h) => { for (let x = 0; x < w; x += 8) for (let y = 0; y < h; y += 8) { g.fillStyle = `hsl(${(x * 1.4 + y) % 360},90%,${45 + Math.random() * 20}%)`; g.fillRect(x, y, 6, 6); } });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(26, 6), new THREE.MeshBasicMaterial({ map: led, color: 0x9a8ac0 }));
      p.position.set(s * 13, 6.5, -22); p.rotation.y = -s * Math.PI / 2; scene.add(p);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 34), new THREE.MeshStandardMaterial({ color: 0x1d1530 })); stand.position.set(s * 9.5, 0.6, -20); scene.add(stand);
    }
    const crowdN = mobile ? 160 : 320;
    const bodyM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.7, 0.4), new THREE.MeshStandardMaterial({ roughness: 0.8 }), crowdN);
    const headM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshStandardMaterial({ color: 0xe2b48f, roughness: 0.8 }), crowdN);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    this.crowd = [];
    for (let i = 0; i < crowdN; i++) {
      const s = i % 2 ? 1 : -1, row = Math.floor(Math.random() * 4), x = s * (7.4 + row * 1.2), z = rnd(-36, -4), y = 2.1 + row * 0.6;
      this.crowd.push({ x, y, z, ph: Math.random() * 6 });
      bodyM.setColorAt(i, col.setHSL(Math.random(), 0.7, 0.5));
      headM.setColorAt(i, col.setHSL(0.07, 0.4, 0.35 + Math.random() * 0.35));
    }
    this.bodyM = bodyM; this.headM = headM; this.m4 = m4; scene.add(bodyM, headM);
    this.cheer = 0;
    this.fx = new Effects(scene);
  }
  update(dt) {
    this.t += dt; this.pool.material.uniforms.t.value = this.t;
    this.bulbs.forEach((b, i) => b.material.color.setHex(Math.floor(this.t * 6 + i) % 3 === 0 ? 0xffffff : 0xffb000));
    this.cheer = Math.max(0, this.cheer - dt * 0.6);
    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i], j = Math.max(0, Math.sin(this.t * (6 + this.cheer * 6) + c.ph)) * (0.05 + this.cheer * 0.35);
      this.m4.makeTranslation(c.x, c.y + j, c.z); this.bodyM.setMatrixAt(i, this.m4);
      this.m4.makeTranslation(c.x, c.y + 0.55 + j, c.z); this.headM.setMatrixAt(i, this.m4);
    }
    this.bodyM.instanceMatrix.needsUpdate = this.headM.instanceMatrix.needsUpdate = true;
    this.fx.update(dt);
  }
}

// ---------- contestant ----------
export class Avatar {
  constructor(scene, color) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.color = color; this.mats = {};
    const part = p => this.mats[p] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15131c, roughness: 0.2, metalness: 0.5 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f8, roughness: 0.4 });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14); cyl.translate(0, 0.5, 0);
    const ball = new THREE.SphereGeometry(1, 16, 12);
    this.segs = [];
    const seg = (a, b, r, p) => { const m = new THREE.Mesh(cyl, part(p)); m.scale.set(r, 1, r); m.castShadow = true; this.group.add(m); this.segs.push({ m, a, b, r }); };
    const joint = (k, r, p, mat) => { const m = new THREE.Mesh(ball, mat || part(p)); m.scale.setScalar(r); m.castShadow = true; this.group.add(m); (this.balls ||= []).push({ m, k }); return m; };
    seg('lS', 'lE', 0.075, 'L arm'); seg('lE', 'lW', 0.068, 'L arm'); seg('rS', 'rE', 0.075, 'R arm'); seg('rE', 'rW', 0.068, 'R arm');
    seg('lH', 'lK', 0.1, 'L leg'); seg('lK', 'lA', 0.088, 'L leg'); seg('rH', 'rK', 0.1, 'R leg'); seg('rK', 'rA', 0.088, 'R leg');
    seg('hip', 'sc', 0.17, 'body'); seg('sc', 'head', 0.06, 'head');
    for (const [k, r, p] of [['lS', 0.1, 'L arm'], ['rS', 0.1, 'R arm'], ['lE', 0.075, 'L arm'], ['rE', 0.075, 'R arm'], ['lK', 0.1, 'L leg'], ['rK', 0.1, 'R leg'], ['hip', 0.17, 'body'], ['sc', 0.17, 'body'], ['lH', 0.11, 'L leg'], ['rH', 0.11, 'R leg']]) joint(k, r, p);
    this.handL = joint('lW', 0.085, null, white); this.handR = joint('rW', 0.085, null, white);
    this.head = joint('head', BODY.r.head, 'head');
    this.visor = new THREE.Mesh(ball, dark); this.visor.scale.set(0.11, 0.07, 0.07); this.group.add(this.visor);
    this.shoes = ['lA', 'rA'].map(k => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.26), white); m.castShadow = true; this.group.add(m); return { m, k }; });
    this.shoulderBar = new THREE.Mesh(cyl, part('body')); this.shoulderBar.castShadow = true; this.group.add(this.shoulderBar);
    this.knock = null; this.alpha = 1;
  }
  set(j) {
    if (!j || this.knock) return;
    this.j = j;
    const P = k => new V(j[k].x, j[k].y, 0), up = new V(0, 1, 0);
    for (const s of this.segs) {
      const a = P(s.a), b = P(s.b), d = b.clone().sub(a), l = d.length() || 1e-3;
      s.m.position.copy(a); s.m.quaternion.setFromUnitVectors(up, d.divideScalar(l)); s.m.scale.y = l;
    }
    for (const b of this.balls) b.m.position.copy(P(b.k));
    const h = P('head'); this.visor.position.copy(h).add(new V(0, 0.01, -0.09)); // facing the wall (away from camera)
    for (const s of this.shoes) s.m.position.copy(P(s.k)).add(new V(0, -0.04, -0.05));
    const a = P('lS'), b = P('rS'), d = b.clone().sub(a), l = d.length() || 1e-3;
    this.shoulderBar.position.copy(a); this.shoulderBar.quaternion.setFromUnitVectors(up, d.divideScalar(l)); this.shoulderBar.scale.set(0.11, l, 0.11);
  }
  // red glow on body parts that stick out of the hole
  mark(parts) { for (const k in this.mats) { const bad = parts && parts[k] != null && parts[k] < 0.85; this.mats[k].emissive.setHex(bad ? 0xff1a1a : 0x000000); this.mats[k].emissiveIntensity = bad ? 0.9 : 0; } }
  hitByWall() { this.knock = { t: 0 }; this.mark(null); }
  update(dt) {
    const g = this.group;
    if (this.knock) {
      const k = this.knock; k.t += dt;
      const f = Math.min(1, k.t / 0.9);
      g.position.set(0, -f * f * 1.6 + Math.sin(f * Math.PI) * 0.9, f * 3.2);
      g.rotation.x = f * 1.4;
      if (k.t > 0.55 && !k.splashed) { k.splashed = true; this.onSplash?.(new V(g.position.x + (this.j?.hip.x || 0), -0.3, g.position.z)); }
      if (k.t > 1.7) { this.knock = null; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); }
    }
  }
}

// ---------- walls ----------
const WALL_COLORS = ['#ff7a1a', '#ff3fa4', '#19c3a6', '#8b5cf6', '#ffcc00', '#3b82f6'];
export class Wall {
  constructor(scene, { W, H, lanes, margin, colorIdx = 0 }) {
    // lanes: [{ x, joints }] — one hole per player
    Object.assign(this, { scene, W, H, lanes });
    const laneW = lanes.length > 1 ? W / lanes.length : W;
    this.holes = lanes.map(L => new Hole(L.joints, laneW, H, margin));
    const S = 110, col = WALL_COLORS[colorIdx % WALL_COLORS.length];
    const tex = canvasTex(Math.round(W * S), Math.round(H * S), (g, w, h) => {
      g.fillStyle = col; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.12)'; for (let x = -h; x < w; x += 60) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.lineTo(x + h + 26, 0); g.lineTo(x + 26, h); g.fill(); }
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      for (const L of lanes) {
        const toPx = p => ({ x: (p.x + L.x + W / 2) * S, y: (H - p.y) * S });
        g.fillStyle = g.strokeStyle = 'rgba(20,10,30,.55)'; traceBody(g, L.joints, margin + 0.045, toPx, S);   // rim shadow
        g.fillStyle = g.strokeStyle = '#fff6c8'; traceBody(g, L.joints, margin + 0.02, toPx, S);           // bright rim
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = g.strokeStyle = '#000'; traceBody(g, L.joints, margin, toPx, S);
        g.globalCompositeOperation = 'source-over';
      }
    });
    const face = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.55, side: THREE.DoubleSide });
    this.group = new THREE.Group();
    const thick = 0.35;
    for (const z of [thick / 2, -thick / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(W, H), face); p.position.set(0, H / 2, z); p.castShadow = true; this.group.add(p); }
    const edge = new THREE.MeshStandardMaterial({ color: new THREE.Color(col).multiplyScalar(0.7), roughness: 0.6 });
    for (const [w, h, x, y] of [[W, 0.08, 0, H], [0.08, H, -W / 2, H / 2], [0.08, H, W / 2, H / 2]]) { const e = new THREE.Mesh(new THREE.BoxGeometry(w, h, thick), edge); e.position.set(x, y, 0); this.group.add(e); }
    this.group.position.set(0, 0, -44); scene.add(this.group);
    this.z = -44; this.state = 'coming'; this.sink = 0;
  }
  dispose() { this.scene.remove(this.group); this.group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); } }); }
}

// ---------- effects: splash + confetti ----------
class Effects {
  constructor(scene) {
    this.scene = scene; this.parts = [];
    this.drop = new THREE.SphereGeometry(1, 6, 5); this.paper = new THREE.PlaneGeometry(0.12, 0.08);
    this.water = new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.9 });
  }
  splash(p) {
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(this.drop, this.water); m.scale.setScalar(rnd(0.04, 0.12)); m.position.copy(p).add(new V(rnd(-0.6, 0.6), 0, rnd(-0.4, 0.4)));
      this.scene.add(m); this.parts.push({ m, v: new V(rnd(-2.5, 2.5), rnd(3, 8), rnd(-1.5, 2.5)), life: rnd(0.8, 1.4), g: 14 });
    }
  }
  confetti(x, n = 90) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.paper, new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(Math.random(), 0.9, 0.6), side: THREE.DoubleSide }));
      m.position.set(x + rnd(-2.5, 2.5), rnd(3.5, 5.5), rnd(-3, 1)); this.scene.add(m);
      this.parts.push({ m, v: new V(rnd(-0.6, 0.6), rnd(-1, 0.5), rnd(-0.3, 0.3)), life: rnd(2, 3.2), g: 1.2, spin: rnd(4, 9) });
    }
  }
  update(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.life -= dt;
      if (p.life <= 0) { this.scene.remove(p.m); if (p.spin) p.m.material.dispose(); this.parts.splice(i, 1); continue; }
      p.v.y -= p.g * dt; p.m.position.addScaledVector(p.v, dt);
      if (p.spin) { p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * 0.7 * dt; p.v.x += Math.sin(p.life * 5) * dt; }
    }
  }
}
