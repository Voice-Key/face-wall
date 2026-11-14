// The kaiju's first-person arms: two-bone IK from fixed shoulders to the tracked hand target,
// oversized scaly forearms, heavy knuckles, curling clawed fingers.
import * as THREE from 'three';

const V = THREE.Vector3;
export const SHOULDER = { L: new V(-14, -10, 4), R: new V(14, -10, 4) };
export const L1 = 27, L2 = 27;

// Two-bone IK (used by mouse/sim input, which only knows where the hand should be)
export function solveIK(S, T, side) {
  const toT = T.clone().sub(S), dT = toT.length() || 1, dirT = toT.divideScalar(dT);
  const Wt = T.clone().addScaledVector(dirT, -3.1);
  const sw = Wt.clone().sub(S); let d = sw.length(); const dir = sw.divideScalar(d || 1);
  d = Math.min(Math.max(d, Math.abs(L1 - L2) + 0.5), L1 + L2 - 0.05);
  const a = (L1 * L1 + d * d - L2 * L2) / (2 * d), hgt = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const pole = new V(side * 0.55, -1, 0.35).normalize();
  const ortho = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  return { E: S.clone().addScaledVector(dir, a).addScaledVector(ortho, hgt), W: S.clone().addScaledVector(dir, d) };
}

function scaleTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3f6b3a'; g.fillRect(0, 0, 256, 256);
  const s = 22;
  for (let row = -1; row < 256 / (s * 0.6) + 1; row++) {
    for (let col = -1; col < 256 / s + 1; col++) {
      const x = col * s + (row % 2 ? s / 2 : 0), y = row * s * 0.6;
      const gr = g.createRadialGradient(x, y - 4, 2, x, y, s * 0.7);
      gr.addColorStop(0, '#6f9c55'); gr.addColorStop(0.7, '#466f3c'); gr.addColorStop(1, '#22381f');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, s * 0.62, 0, Math.PI); g.closePath(); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(3, 2); t.anisotropy = 4;
  return t;
}

export class Arms {
  constructor(parent) {
    const tex = scaleTexture();
    this.skin = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.2, roughness: 0.72, color: 0xd9e8c8 });
    this.plate = new THREE.MeshStandardMaterial({ color: 0x2f4a2a, roughness: 0.55 });
    this.claw = new THREE.MeshStandardMaterial({ color: 0xf0e6cc, roughness: 0.35 });
    this.belly = new THREE.MeshStandardMaterial({ color: 0x9aa36a, roughness: 0.8 });
    this.arms = { L: this.build(-1), R: this.build(1) };
    parent.add(this.arms.L.root, this.arms.R.root);
  }

  build(side) {
    const A = { side, root: new THREE.Group(), curl: [0, 0, 0, 0, 0] };
    const up = new THREE.CylinderGeometry(3.9, 4.4, 1, 16, 1); up.translate(0, 0.5, 0);
    A.upper = new THREE.Mesh(up, this.skin);
    const prof = [[3.8, 0], [4.5, 0.2], [4.6, 0.38], [3.9, 0.72], [3.0, 1]].map(([r, y]) => new THREE.Vector2(r, y));
    A.foreG = new THREE.Group();
    A.fore = new THREE.Mesh(new THREE.LatheGeometry(prof, 18), this.skin);
    A.foreG.add(A.fore);
    A.spikes = [];
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(1.1 - i * 0.15, 3.4 - i * 0.4, 6), this.plate);
      A.foreG.add(sp); A.spikes.push(sp);
    }
    A.elbow = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 12), this.skin);
    A.root.add(A.upper, A.foreG, A.elbow);

    // hand: local +z = forward along forearm, +y = back of the hand, +x = screen-left at rest
    A.hand = new THREE.Group();
    const ball = new THREE.SphereGeometry(1, 20, 14);
    const palm = new THREE.Mesh(ball, this.skin); palm.scale.set(4.0, 1.7, 3.7); palm.position.z = 3.5;
    const heel = new THREE.Mesh(ball, this.skin); heel.scale.set(3.1, 2.0, 2.6); heel.position.z = 0.8;
    A.hand.add(palm, heel);
    for (const [x, z, s] of [[0, 2.6, 1.3], [-1.6, 4.2, 1.0], [1.6, 4.2, 1.0], [0, 4.9, 0.9]]) { // dark scale plates on the back of the hand
      const pl = new THREE.Mesh(ball, this.plate); pl.scale.set(s * 1.3, s * 0.45, s); pl.position.set(x, 1.45, z); A.hand.add(pl);
    }
    const thumbX = side > 0 ? 1 : -1;
    const fx = [-2.75, -0.92, 0.92, 2.75].map(x => x * -thumbX); // index finger nearest the thumb
    A.fingers = [];
    // thumb
    const th = this.finger(2.6, 2.2, 1.05);
    th.base.position.set(thumbX * 3.7, -0.4, 2.0); th.base.rotation.set(0.15, thumbX * 0.75, 0);
    A.hand.add(th.base); A.fingers.push(th);
    fx.forEach((x, i) => {
      const f = this.finger(i === 3 ? 2.6 : 3.1, i === 3 ? 2.0 : 2.5, i === 3 ? 0.85 : 0.98);
      f.base.position.set(x, 0, 6.4);
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(1.25, 10, 8), this.plate);
      knuckle.position.set(x, 0.9, 6.2);
      A.hand.add(f.base, knuckle); A.fingers.push(f);
    });
    A.hand.scale.setScalar(0.9);
    A.root.add(A.hand);
    A.root.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    return A;
  }

  finger(l1, l2, r) {
    const base = new THREE.Group();
    const g1 = new THREE.CapsuleGeometry(r, l1, 4, 8); g1.rotateX(Math.PI / 2); g1.translate(0, 0, l1 / 2);
    base.add(new THREE.Mesh(g1, this.skin));
    const mid = new THREE.Group(); mid.position.z = l1; base.add(mid);
    const g2 = new THREE.CapsuleGeometry(r * 0.9, l2, 4, 8); g2.rotateX(Math.PI / 2); g2.translate(0, 0, l2 / 2);
    mid.add(new THREE.Mesh(g2, this.skin));
    const cg = new THREE.ConeGeometry(r * 0.8, 2.4, 8); cg.rotateX(Math.PI / 2); cg.translate(0, 0, 1.2);
    const claw = new THREE.Mesh(cg, this.claw); claw.position.z = l2 + r * 0.4; claw.rotation.x = 0.3;
    mid.add(claw);
    return { base, mid };
  }

  // H[id].rE / rW: elbow and wrist in camera space (already solved by the game)
  update(H, dt) {
    for (const id of ['L', 'R']) {
      const A = this.arms[id], h = H[id], S = SHOULDER[id];
      const E = h.rE, Wr = h.rW;
      const yUp = new V(0, 1, 0);
      const orient = (obj, from, to) => {
        const v = to.clone().sub(from); const len = v.length();
        obj.position.copy(from); obj.quaternion.setFromUnitVectors(yUp, v.divideScalar(len || 1));
        return len;
      };
      A.upper.scale.y = orient(A.upper, S, E);
      A.elbow.position.copy(E);
      const fl = orient(A.foreG, E, Wr);
      A.fore.scale.set(1, fl, 1);
      A.spikes.forEach((sp, i) => {
        const tt = 0.18 + i * 0.2;
        sp.position.set(A.side * 2.6, tt * fl, 3.6 - i * 0.3);
        sp.rotation.set(-0.5, 0, -A.side * 0.5);
      });

      // hand orientation: forward = forearm direction, back of hand up, plus tracked wrist roll
      const f = Wr.clone().sub(E).normalize();
      let x = new V().crossVectors(yUp, f); if (x.lengthSq() < 1e-4) x.set(1, 0, 0); x.normalize();
      const y = new V().crossVectors(f, x);
      const m = new THREE.Matrix4().makeBasis(x, y, f);
      A.hand.position.copy(Wr);
      A.hand.quaternion.setFromRotationMatrix(m);
      A.hand.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), (h.roll || 0) * (id === 'L' ? -1 : 1)));

      // finger curl, eased
      const k = 1 - Math.exp(-dt * 22);
      for (let i = 0; i < 5; i++) {
        A.curl[i] += ((h.curls?.[i] ?? 0) - A.curl[i]) * k;
        const fg = A.fingers[i], c = A.curl[i];
        if (i === 0) { fg.base.rotation.x = 0.15 + c * 0.9; fg.mid.rotation.x = c * 0.9; }
        else { fg.base.rotation.x = c * 1.45; fg.mid.rotation.x = c * 1.55; }
      }
      A.root.visible = h.visible !== false;
    }
  }
}
