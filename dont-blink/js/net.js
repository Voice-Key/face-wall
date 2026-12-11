// Room-code networking. The host's browser is the referee: it runs the monsters and decides catches.
// Online play uses PeerJS (WebRTC, free public signalling). `?net=local` swaps in a BroadcastChannel transport
// so two tabs of the same browser can play together for testing.
const PREFIX = 'dontblink-v1-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.random() * CODE_CHARS.length | 0]).join('');

class Emitter {
  constructor() { this.h = {}; }
  on(ev, f) { (this.h[ev] ||= []).push(f); return this; }
  emit(ev, ...a) { for (const f of this.h[ev] || []) { try { f(...a); } catch (e) { console.error(e); } } }
}

export class PeerNet extends Emitter {
  constructor() { super(); this.conns = new Map(); this.isHost = false; }
  host(code) {
    this.isHost = true; this.code = code;
    return new Promise((res, rej) => {
      if (!window.Peer) return rej(new Error('Could not load the online play library. Check your connection.'));
      const peer = this.peer = new Peer(PREFIX + code, { debug: 0 });
      peer.on('open', () => res(code));
      peer.on('error', e => { if (e.type === 'unavailable-id') rej(Object.assign(new Error('Code taken'), { retry: true })); else { rej(e); this.emit('error', e); } });
      peer.on('connection', conn => {
        conn.on('open', () => { this.conns.set(conn.peer, conn); this.emit('join', conn.peer); });
        conn.on('data', d => this.emit('msg', conn.peer, d));
        conn.on('close', () => { if (this.conns.delete(conn.peer)) this.emit('leave', conn.peer); });
        conn.on('error', () => { if (this.conns.delete(conn.peer)) this.emit('leave', conn.peer); });
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { } });
    });
  }
  join(code) {
    this.code = code;
    return new Promise((res, rej) => {
      if (!window.Peer) return rej(new Error('Could not load the online play library. Check your connection.'));
      const peer = this.peer = new Peer({ debug: 0 });
      const t = setTimeout(() => rej(new Error('Could not reach that room. Check the code and try again.')), 12000);
      peer.on('error', e => { clearTimeout(t); rej(e.type === 'peer-unavailable' ? new Error(`No room called ${code}.`) : e); });
      peer.on('open', id => {
        this.id = id;
        const conn = this.conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn.on('open', () => { clearTimeout(t); res(id); });
        conn.on('data', d => this.emit('msg', 'host', d));
        conn.on('close', () => this.emit('closed'));
        conn.on('error', () => this.emit('closed'));
      });
    });
  }
  send(to, msg) { // host: to = peer id or '*'; client: to is ignored
    if (!this.isHost) { if (this.conn?.open) this.conn.send(msg); return; }
    if (to === '*') { for (const c of this.conns.values()) if (c.open) c.send(msg); }
    else { const c = this.conns.get(to); if (c?.open) c.send(msg); }
  }
  kick(id) { this.conns.get(id)?.close(); }
  close() { try { this.peer?.destroy(); } catch (e) { } }
}

export class LocalNet extends Emitter {
  constructor() { super(); this.isHost = false; this.id = 'L' + Math.random().toString(36).slice(2, 8); this.peers = new Map(); }
  host(code) {
    this.isHost = true; this.code = code; this.id = 'host';
    this.bc = new BroadcastChannel('dontblink-' + code);
    this.bc.onmessage = e => {
      const { from, to, msg } = e.data; if (to !== 'host') return;
      if (msg?.t === 'bye') { if (this.peers.delete(from)) this.emit('leave', from); return; }
      if (!this.peers.has(from)) { this.peers.set(from, 1); this.emit('join', from); }
      this.peers.set(from, performance.now());
      if (msg?.t !== 'knock') this.emit('msg', from, msg);
    };
    this.watch = setInterval(() => { for (const [id, t] of this.peers) if (performance.now() - t > 6000) { this.peers.delete(id); this.emit('leave', id); } }, 1000);
    return Promise.resolve(code);
  }
  join(code) {
    this.code = code;
    this.bc = new BroadcastChannel('dontblink-' + code);
    this.bc.onmessage = e => { const { to, msg } = e.data; if (to === this.id || to === '*') this.emit('msg', 'host', msg); };
    addEventListener('beforeunload', () => this.send('host', { t: 'bye' }));
    this.send('host', { t: 'knock' });
    return Promise.resolve(this.id);
  }
  send(to, msg) { this.bc?.postMessage({ from: this.id, to: this.isHost ? to : 'host', msg }); }
  kick(id) { this.peers.delete(id); }
  close() { this.bc?.close(); clearInterval(this.watch); }
}
