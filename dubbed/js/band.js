// The rythmo band: real dubbing studios run the script under the picture, and you say each word as it crosses the line.
export const TAPE = ['#f2c53d', '#7fb4de', '#93c16b', '#ef94a4', '#b9a2e3', '#ef9244'];
export class Band {
  constructor(canvas) { this.c = canvas; this.x = canvas.getContext('2d'); }
  fit() { const d = Math.min(3, devicePixelRatio || 1), w = this.c.clientWidth, h = this.c.clientHeight; if (this.c.width !== Math.round(w * d) || this.c.height !== Math.round(h * d)) { this.c.width = Math.round(w * d); this.c.height = Math.round(h * d); } this.x.setTransform(d, 0, 0, d, 0, 0); return [w, h]; }
  words(line) { const t = (line.text || '').trim() || 'say anything you want'; return t.split(/\s+/).map(w => ({ w, k: w.length + 1.6 + (/[.,!?]$/.test(w) ? 1.5 : 0) })); }
  speed(line, font) {
    this.x.font = font; const W = this.words(line).reduce((s, o) => s + this.x.measureText(o.w + ' ').width, 0);
    return Math.min(300, Math.max(110, W / (line.end - line.start) * 1.06));
  }
  draw(t, lines, active, colorOf) {
    const [w, h] = this.fit(), x = this.x, sx = Math.round(w * 0.24), face = k => `700 ${Math.round(h * 0.42 * k)}px "Shantell Sans", sans-serif`, font = face(1);
    if (!w) return; const pps = active ? this.speed(active, font) : 150;
    x.fillStyle = '#f3ecd9'; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(34,29,24,.09)'; x.fillRect(0, 0, sx, h);
    x.fillStyle = 'rgba(34,29,24,.35)'; for (let s = Math.floor((t - sx / pps) * 4); s < (t + w / pps) * 4; s++) { const px = sx + (s / 4 - t) * pps; x.fillRect(Math.round(px), 0, 1, s % 4 === 0 ? 8 : 4); }
    x.textBaseline = 'middle'; x.font = font;
    for (const l of lines) {
      const a = sx + (l.start - t) * pps, b = sx + (l.end - t) * pps; if (b < -20 || a > w + 20) continue;
      const on = l === active; x.globalAlpha = on ? 1 : 0.32;
      x.fillStyle = colorOf(l); x.fillRect(a, h - 9, b - a, 9);
      const W = this.words(l), sum = W.reduce((s, o) => s + o.k, 0); let p = a; x.fillStyle = '#221d18';
      // lots of words in a short time: smaller letters read better than squashed ones
      const nat = W.reduce((s, o) => s + x.measureText(o.w + ' ').width, 0), size = Math.max(0.5, Math.min(1, (b - a) / nat / 0.86));
      for (const o of W) {
        const slot = o.k / sum * (b - a), mw = x.measureText(o.w).width * size, sc = Math.min(1.16, Math.max(slot * 0.6, slot - h * 0.15 * size) / mw);
        x.save(); x.translate(p, h * 0.5 - 1); x.scale(sc * size, size); x.fillText(o.w, 0, 0); x.restore(); p += slot;
      }
      x.globalAlpha = 1;
    }
    x.fillStyle = '#d81f14'; x.fillRect(sx - 1.5, 0, 3, h);
    x.beginPath(); x.moveTo(sx - 7, 0); x.lineTo(sx + 7, 0); x.lineTo(sx, 9); x.closePath(); x.moveTo(sx - 7, h); x.lineTo(sx + 7, h); x.lineTo(sx, h - 9); x.closePath(); x.fill();
  }
}
