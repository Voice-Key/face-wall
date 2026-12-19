// Camera + MediaPipe Hand Landmarker, all on the device. Nothing is uploaded.
import { toLab } from './brain.js?v=1';

const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class Vision {
  constructor(video) {
    this.video = video; this.stream = null; this.facing = 'user'; this.mirror = true;
    this.lastVT = -1; this.ms = 0; this.fps = 0; this._fT = 0; this._fN = 0;
    this.sc = document.createElement('canvas'); this.sx = this.sc.getContext('2d', { willReadFrequently: true });
  }
  async init(onStatus) {
    onStatus?.('Loading the hand tracker…');
    const V = await import(`${BASE}/vision_bundle.mjs`);
    const files = await V.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    onStatus?.('Loading the hand model (about 8 MB the first time)…');
    const opts = d => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    // ?cpu skips the GPU (handy if a phone's GPU path misbehaves, and for tests)
    const cpuOnly = new URLSearchParams(location.search).has('cpu');
    try { if (cpuOnly) throw 0; this.hl = await V.HandLandmarker.createFromOptions(files, opts('GPU')); this.delegate = 'GPU'; }
    catch (e) { this.hl = await V.HandLandmarker.createFromOptions(files, opts('CPU')); this.delegate = 'CPU'; }
  }
  async startCamera(facing = this.facing) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'Insecure' });
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    const v = this.video; v.srcObject = this.stream; v.muted = true; v.playsInline = true;
    await v.play();
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadedmetadata', r, { once: true }));
    const real = this.stream.getVideoTracks()[0]?.getSettings?.().facingMode;
    this.facing = facing; this.mirror = (real || facing) !== 'environment';
    this.lastVT = -1;
  }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; }
  get ready() { return this.hl && this.video.readyState >= 2 && this.video.videoWidth > 0; }
  get aspect() { return (this.video.videoWidth || 16) / (this.video.videoHeight || 9); }
  // Returns MediaPipe's result for a new camera frame, or null if the frame hasn't changed.
  detect(nowMs) {
    if (!this.ready) return null;
    const vt = this.video.currentTime;
    if (vt === this.lastVT) return null;
    this.lastVT = vt;
    const t0 = performance.now();
    const r = this.hl.detectForVideo(this.video, nowMs);
    this.ms = this.ms * 0.9 + (performance.now() - t0) * 0.1;
    this._fN++; if (nowMs - this._fT > 1000) { this.fps = this._fN * 1000 / (nowMs - this._fT); this._fN = 0; this._fT = nowMs; }
    return r;
  }
  // Small copy of the frame for colour checks. Returns sample(x, y) -> Lab at raw coords.
  sampler() {
    const v = this.video, w = 320, h = Math.max(1, Math.round(320 / this.aspect));
    if (this.sc.width !== w || this.sc.height !== h) { this.sc.width = w; this.sc.height = h; }
    this.sx.drawImage(v, 0, 0, w, h);
    const d = this.sx.getImageData(0, 0, w, h).data;
    return (x, y) => {
      const px = Math.round(x * w), py = Math.round(y * h);
      if (px < 1 || py < 1 || px >= w - 1 || py >= h - 1) return null;
      let r = 0, g = 0, b = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = ((py + dy) * w + px + dx) * 4; r += d[k]; g += d[k + 1]; b += d[k + 2]; }
      return toLab(r / 9, g / 9, b / 9);
    };
  }
}
