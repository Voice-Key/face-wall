// Runs the 3D dice simulations off the main thread so the screen stays smooth.
import { runJob } from './dice3d.js?v=1';

self.onmessage = e => {
  const { id, job } = e.data;
  try {
    let last = 0;
    const res = runJob(job, p => { if (p - last >= 0.05 || p === 1) { last = p; self.postMessage({ id, progress: p }); } });
    self.postMessage({ id, done: true, counts: res.counts, raw: res.raw, obsLik: res.obsLik, hasObs: res.hasObs, hits: res.hits }, [res.counts.buffer, res.raw.buffer, res.obsLik.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
