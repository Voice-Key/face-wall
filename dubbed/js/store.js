// Keeps the clip, the script and every take on this phone, so a refresh doesn't lose them.
const open = () => new Promise((res, rej) => { const r = indexedDB.open('dubbed', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
let db = null;
async function tx(mode, f) { db ||= await open(); return new Promise((res, rej) => { const t = db.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error); }); }
export const put = (k, v) => tx('readwrite', s => s.put(v, k));
export const get = k => tx('readonly', s => s.get(k));
export const del = k => tx('readwrite', s => s.delete(k));
export const wipe = () => tx('readwrite', s => s.clear());
