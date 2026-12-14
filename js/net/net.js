// Peer-to-Peer-Netzwerk über PeerJS (WebRTC). Der Host ist maßgeblich für Treffer, Punkte und Bots.
const PREFIX = 'luftkampf-gh-';

function peerOptions() {
  const o = {
    debug: 1,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:global.stun.twilio.com:3478' },
      ],
    },
  };
  // eigener PeerJS-Server: ?peer=host:port[/pfad]  (z. B. für lokale Tests)
  const p = new URLSearchParams(location.search).get('peer');
  if (p) {
    const m = p.match(/^([^:/]+)(?::(\d+))?(\/.*)?$/);
    if (m) {
      o.host = m[1]; o.port = +(m[2] ?? 443); o.path = m[3] ?? '/';
      o.secure = o.port === 443;
    }
  }
  return o;
}

export class Net {
  constructor() {
    this.peer = null;
    this.conns = new Map();
    this.hostConn = null;
    this.isHost = false;
    this.onMessage = null; // (msg, fromPeerId)
    this.onConnect = null; // (peerId)
    this.onLeave = null;   // (peerId)
    this.onError = null;
    this.code = null;
  }

  static available() { return typeof window.Peer === 'function'; }

  host(code) {
    this.isHost = true;
    this.code = code;
    return new Promise((resolve, reject) => {
      let opened = false;
      const peer = (this.peer = new window.Peer(PREFIX + code, peerOptions()));
      peer.on('open', () => { opened = true; resolve(code); });
      peer.on('error', (err) => {
        if (!opened) reject(err);
        else this.onError?.(err);
      });
      peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 1500); });
      peer.on('connection', (conn) => {
        conn.on('open', () => {
          this.conns.set(conn.peer, conn);
          this.onConnect?.(conn.peer);
        });
        conn.on('data', (d) => this.onMessage?.(d, conn.peer));
        conn.on('close', () => { if (this.conns.delete(conn.peer)) this.onLeave?.(conn.peer); });
        conn.on('error', () => { if (this.conns.delete(conn.peer)) this.onLeave?.(conn.peer); });
      });
    });
  }

  join(code) {
    this.isHost = false;
    this.code = code;
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (e) => { if (!done) { done = true; reject(e); } };
      const timer = setTimeout(() => fail(new Error('Zeitüberschreitung – Raum nicht erreichbar.')), 15000);
      const peer = (this.peer = new window.Peer(undefined, peerOptions()));
      peer.on('error', (err) => {
        if (err.type === 'peer-unavailable') fail(new Error('Raum nicht gefunden. Stimmt der Code?'));
        else if (!done) fail(err);
        else this.onError?.(err);
      });
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        this.hostConn = conn;
        conn.on('open', () => { clearTimeout(timer); done = true; resolve(); });
        conn.on('data', (d) => this.onMessage?.(d, 'host'));
        conn.on('close', () => this.onLeave?.('host'));
        conn.on('error', (e) => { if (!done) fail(e); else this.onLeave?.('host'); });
      });
    });
  }

  send(msg) { // Client -> Host
    if (this.hostConn?.open) this.hostConn.send(msg);
  }
  sendTo(peerId, msg) {
    const c = this.conns.get(peerId);
    if (c?.open) c.send(msg);
  }
  broadcast(msg, except) {
    for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg);
  }
  kick(peerId) { this.conns.get(peerId)?.close(); }
  close() {
    try { this.peer?.destroy(); } catch (e) { /* egal */ }
    this.conns.clear();
    this.hostConn = null;
  }
}
