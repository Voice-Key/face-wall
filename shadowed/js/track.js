// Camera + MediaPipe Pose Landmarker with body masks, all running on the phone. Nothing is uploaded.
const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = q => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${q}/float16/1/pose_landmarker_${q}.task`;

export class Tracker {
  constructor(video) {
    this.video = video; this.stream = null; this.facing = 'environment'; this.pose = null;
    this.inW = 448; // the frame is shrunk to this width before tracking: plenty for a body, and a cheap mask
    this.ic = document.createElement('canvas'); this.ix = this.ic.getContext('2d', { willReadFrequently: true });
    this.ms = 0; this.fps = 0; this._fT = 0; this._fN = 0; this.lastTs = 0; this.lastVT = -1; this.fresh = false;
    this.maxPoses = 2; this.delegate = '';
  }

  async init(quality, maxPoses, onStatus) {
    onStatus?.('Loading the body tracker…');
    const V = await import(`${BASE}/vision_bundle.mjs`);
    const files = await V.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    onStatus?.(`Loading the body model (about ${quality === 'full' ? 9 : 5} MB the first time)…`);
    const opts = d => ({ baseOptions: { modelAssetPath: MODEL(quality), delegate: d }, runningMode: 'VIDEO', numPoses: maxPoses,
      outputSegmentationMasks: true, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    const cpuOnly = new URLSearchParams(location.search).has('cpu');
    try { if (cpuOnly) throw 0; this.pose = await V.PoseLandmarker.createFromOptions(files, opts('GPU')); this.delegate = 'GPU'; }
    catch (e) { this.pose = await V.PoseLandmarker.createFromOptions(files, opts('CPU')); this.delegate = 'CPU'; }
    this.maxPoses = maxPoses; this.make = d => V.PoseLandmarker.createFromOptions(files, { ...opts(d), numPoses: this.maxPoses });
    this.badMasks = 0;
  }

  // Some phones' GPU path hands back empty body masks. If that keeps happening while a body is clearly
  // in view, quietly switch to the CPU model (a bit slower, always works).
  async toCPU() {
    if (this.switching || this.delegate !== 'GPU') return;
    this.switching = true; const old = this.pose; this.pose = null;
    try { this.pose = await this.make('CPU'); this.delegate = 'CPU (auto)'; try { old.close(); } catch (e) {} }
    catch (e) { this.pose = old; }
    this.switching = false; this.badMasks = 0; this.lastTs = 0;
  }

  async setMaxPoses(n) { if (this.pose && n !== this.maxPoses) { await this.pose.setOptions({ numPoses: n }); this.maxPoses = n; } }

  async startCamera(facing = this.facing) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'Insecure' });
    this.stop();
    const want = f => ({ audio: false, video: { facingMode: f, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    try { this.stream = await navigator.mediaDevices.getUserMedia(want({ ideal: facing })); }
    catch (e) { if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e; this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
    this.facing = facing;
    const v = this.video; v.srcObject = this.stream; v.muted = true; v.playsInline = true;
    await v.play().catch(() => {});
    await new Promise(res => { if (v.videoWidth) res(); else v.onloadedmetadata = () => res(); setTimeout(res, 3000); });
    // a live video's currentTime can tick every screen refresh, so new frames are counted by the frame callback when there is one
    if ('requestVideoFrameCallback' in v) {
      const tok = this.tok = {};
      const cb = () => { if (this.tok !== tok) return; this.fresh = true; v.requestVideoFrameCallback(cb); };
      v.requestVideoFrameCallback(cb);
    }
  }

  stop() { this.tok = null; if (this.stream) { for (const tr of this.stream.getTracks()) tr.stop(); this.stream = null; } }

  // One new camera frame -> people, or null if there's no new frame yet.
  grab(tMs) {
    const v = this.video;
    if (!this.pose || !this.stream || v.readyState < 2 || !v.videoWidth) return null;
    if (this.tok) { if (!this.fresh) return null; this.fresh = false; }
    else { if (v.currentTime === this.lastVT) return null; this.lastVT = v.currentTime; }
    const w = this.inW, h = Math.max(2, Math.round(w * v.videoHeight / v.videoWidth / 2) * 2);
    if (this.ic.width !== w || this.ic.height !== h) { this.ic.width = w; this.ic.height = h; }
    this.ix.drawImage(v, 0, 0, w, h);
    const ts = Math.max(this.lastTs + 1, Math.round(tMs)); this.lastTs = ts;
    const t0 = performance.now();
    let r;
    try { r = this.pose.detectForVideo(this.ic, ts); } catch (e) { this.err = e; return null; }
    this.ms = this.ms * 0.9 + (performance.now() - t0) * 0.1;
    const people = [], lms = r.landmarks || [], masks = r.segmentationMasks || [];
    for (let i = 0; i < lms.length; i++) {
      const m = masks[i]; let mask = null, mw = 0, mh = 0;
      if (m) { try { mask = new Float32Array(m.getAsFloat32Array()); mw = m.width; mh = m.height; } catch (e) { mask = null; } }
      people.push({ lm: lms[i].map(p => ({ x: p.x, y: p.y, v: p.visibility ?? 1 })), mask, mw, mh });
    }
    for (const m of masks) { try { m.close(); } catch (e) {} }
    const clear = people.find(p => (p.lm[11]?.v ?? 0) > 0.6 && (p.lm[12]?.v ?? 0) > 0.6 && (p.lm[23]?.v ?? 0) > 0.5);
    if (clear) {
      let bad = !clear.mask;
      if (!bad) { let sum = 0, n = 0; for (let i = 0; i < clear.mask.length; i += 37) { sum += clear.mask[i]; n++; } bad = !(sum / n > 0.004); }
      this.badMasks = bad ? this.badMasks + 1 : 0;
      if (this.badMasks > 45) this.toCPU();
    }
    try { r.close?.(); } catch (e) {}
    this._fN++; const now = performance.now(); if (now - this._fT > 1000) { this.fps = this._fN * 1000 / (now - this._fT); this._fN = 0; this._fT = now; }
    let px = null;
    return { w, h, people, pixels: () => px || (px = this.ix.getImageData(0, 0, w, h)) };
  }
}
