// Your real eyes, read from the webcam with MediaPipe Face Landmarker (runs on your own computer, nothing is uploaded).
// state: 'open' | 'closed' (blinking) | 'away' (face not found or head turned away from the screen)
const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export class Eyes {
  constructor() {
    this.mode = 'none';           // 'camera' | 'auto' (no camera: you blink automatically) | 'none'
    this.state = 'open';
    this.closedScore = 0;         // 0..1, how shut both eyes are
    this.thr = 0.42;              // closed when both eyes score above this
    this.sens = 0;                // -0.15..+0.15 user adjustment (higher = more sensitive)
    this.base = { yaw: 0, pitch: 0 };
    this.yaw = 0; this.pitch = 0;
    this.faceSeen = 0;            // last time (ms) a face was found
    this.blinks = 0;
    this.lastVideoTime = -1;
    this.listeners = [];
    this.auto = { next: 0, until: 0 };
    this.holdClose = false;       // no-camera mode: hold Space to shut your eyes
    this.reason = 'blink';        // why you last stopped watching: 'blink' | 'away'
  }

  async startCamera(onStatus) {
    onStatus('Asking for your camera…');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access here.');
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    this.video = document.createElement('video');
    this.video.playsInline = true; this.video.muted = true; this.video.srcObject = this.stream;
    await this.video.play();
    onStatus('Loading the eye tracker…');
    const V = await import(`${BASE}/vision_bundle.mjs`);
    const files = await V.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const opts = d => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numFaces: 1,
      outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { this.lm = await V.FaceLandmarker.createFromOptions(files, opts('GPU')); }
    catch (e) { this.lm = await V.FaceLandmarker.createFromOptions(files, opts('CPU')); }
    this.mode = 'camera';
  }

  startAuto() { this.mode = 'auto'; this.auto.next = performance.now() + 2500; }

  // Call every frame. Returns the current state.
  update(now) {
    if (this.mode === 'test') return this.state; // automated playtests set the state directly
    let raw = this.state;
    if (this.mode === 'camera' && this.video && this.video.readyState >= 2) {
      if (this.video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = this.video.currentTime;
        let r = null;
        try { r = this.lm.detectForVideo(this.video, this.ts(now)); } catch (e) { r = null; }
        this.read(r, now);
      }
      raw = this.classify(now);
    } else if (this.mode === 'auto') {
      // Natural-ish blinks every 3–6 s, or hold Space
      if (now > this.auto.next) { this.auto.until = now + 170 + Math.random() * 90; this.auto.next = now + 3000 + Math.random() * 3200; }
      const shut = this.holdClose || now < this.auto.until;
      this.closedScore = shut ? 1 : 0;
      raw = shut ? 'closed' : 'open';
    } else raw = 'open';
    if (raw !== this.state) {
      if (raw === 'closed') this.blinks++;
      if (raw !== 'open') this.reason = raw === 'closed' ? 'blink' : 'away';
      this.state = raw;
      for (const f of this.listeners) f(raw);
    }
    return this.state;
  }

  read(r, now) {
    const bs = r?.faceBlendshapes?.[0]?.categories;
    if (!bs) return;
    this.faceSeen = now;
    let l = 0, rr = 0;
    for (const c of bs) { if (c.categoryName === 'eyeBlinkLeft') l = c.score; else if (c.categoryName === 'eyeBlinkRight') rr = c.score; }
    // Both eyes must be shut: a wink still lets you see.
    this.closedScore = Math.min(l, rr);
    this.lScore = l; this.rScore = rr;
    const m = r.facialTransformationMatrixes?.[0]?.data;
    if (m) { // column-major rotation: yaw around y, pitch around x
      this.yaw = Math.atan2(m[8], m[10]) * 180 / Math.PI;
      this.pitch = Math.asin(Math.max(-1, Math.min(1, -m[9]))) * 180 / Math.PI;
    }
  }

  ts(now) { this.lastTs = Math.max(now, (this.lastTs || 0) + 1); return this.lastTs; } // MediaPipe needs rising timestamps
  threshold() { return Math.max(0.12, Math.min(0.85, this.thr - this.sens)); }

  classify(now) {
    if (now - this.faceSeen > 260) return 'away';
    const dy = Math.abs(this.yaw - this.base.yaw), dp = Math.abs(this.pitch - this.base.pitch);
    if (dy > 30 || dp > 26) return 'away';
    const t = this.threshold();
    // hysteresis: harder to re-open than to close, so one blink is one blink
    if (this.state === 'closed') return this.closedScore > t * 0.78 ? 'closed' : 'open';
    return this.closedScore > t ? 'closed' : 'open';
  }

  // Calibration: sample open eyes (also the "facing the screen" head angle), then shut eyes.
  sample(ms, now0) {
    return new Promise(res => {
      const out = [], yaws = [], pitches = [];
      const step = () => {
        const now = performance.now();
        if (this.video && this.video.currentTime !== this.lastVideoTime) {
          this.lastVideoTime = this.video.currentTime;
          let r = null; try { r = this.lm.detectForVideo(this.video, this.ts(now)); } catch (e) { }
          const before = this.faceSeen; this.read(r, now);
          if (this.faceSeen !== before) { out.push(this.closedScore); yaws.push(this.yaw); pitches.push(this.pitch); }
        }
        if (now - now0 < ms) requestAnimationFrame(step); else res({ scores: out, yaws, pitches });
      };
      requestAnimationFrame(step);
    });
  }
  static median(a) { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }
  applyCalibration(open, shut) {
    const o = Eyes.median(open.scores), c = Eyes.median(shut.scores);
    this.base = { yaw: Eyes.median(open.yaws), pitch: Eyes.median(open.pitches) };
    if (c - o > 0.12) this.thr = o + (c - o) * 0.45; else this.thr = Math.max(0.3, o + 0.18);
    return { open: o, shut: c, thr: this.thr, ok: c - o > 0.12 };
  }

  on(f) { this.listeners.push(f); }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); }
}
