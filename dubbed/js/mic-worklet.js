// Sends raw mic samples to the page in small chunks, each stamped with the audio clock.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process(inputs) {
    const ch = inputs[0][0], len = ch ? ch.length : 128;
    for (let i = 0; i < len; i++) {
      this.buf[this.n++] = ch ? ch[i] : 0;
      if (this.n === 1024) {
        const out = this.buf; this.buf = new Float32Array(1024); this.n = 0;
        this.port.postMessage({ end: currentTime + (i + 1) / sampleRate, pcm: out }, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
