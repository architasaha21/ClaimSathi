'use strict';
// Zero-dependency RFC 6455 WebSocket helpers (server accept + TLS/TCP client) for Prisma streaming relay.
const crypto = require('crypto');
const net = require('net');
const tls = require('tls');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function acceptKey(key) {
  return crypto.createHash('sha1').update(String(key) + GUID).digest('base64');
}

function encodeFrame(opcode, data, mask = false) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data || '');
  const len = payload.length;
  let hdrLen = 2;
  if (len >= 126 && len < 65536) hdrLen += 2;
  else if (len >= 65536) hdrLen += 8;
  const maskBit = mask ? 0x80 : 0;
  const out = Buffer.allocUnsafe(hdrLen + (mask ? 4 : 0) + len);
  out[0] = 0x80 | (opcode & 0x0f);
  if (len < 126) {
    out[1] = maskBit | len;
  } else if (len < 65536) {
    out[1] = maskBit | 126;
    out.writeUInt16BE(len, 2);
  } else {
    out[1] = maskBit | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
  }
  let off = hdrLen;
  if (mask) {
    const mk = crypto.randomBytes(4);
    mk.copy(out, off);
    off += 4;
    for (let i = 0; i < len; i++) out[off + i] = payload[i] ^ mk[i & 3];
  } else {
    payload.copy(out, off);
  }
  return out;
}

function parseFrames(buf) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const b0 = buf[offset];
    const b1 = buf[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos));
      pos += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + len > buf.length) break;
    let payload = buf.subarray(pos + maskLen, pos + maskLen + len);
    if (masked) {
      const mk = buf.subarray(pos, pos + 4);
      const unmasked = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mk[i & 3];
      payload = unmasked;
    } else {
      payload = Buffer.from(payload);
    }
    frames.push({ opcode, fin: (b0 & 0x80) !== 0, payload });
    offset = pos + maskLen + len;
  }
  return { frames, rest: buf.subarray(offset) };
}

function attachSocket(sock, { isClient = false, onMessage, onClose }) {
  let buf = Buffer.alloc(0);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try { sock.write(encodeFrame(0x8, Buffer.alloc(0), isClient)); } catch { /* ignore */ }
    try { sock.end(); } catch { /* ignore */ }
    if (onClose) onClose();
  };
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const parsed = parseFrames(buf);
    buf = parsed.rest;
    for (const f of parsed.frames) {
      if (f.opcode === 0x8) { close(); return; }
      if (f.opcode === 0x9) { try { sock.write(encodeFrame(0xA, f.payload, isClient)); } catch { /* ignore */ } continue; }
      if (f.opcode === 0xA) continue;
      if ((f.opcode === 0x1 || f.opcode === 0x2) && onMessage) onMessage(f.opcode, f.payload);
    }
  });
  sock.on('error', close);
  sock.on('end', close);
  sock.on('close', close);
  return {
    sendText: (t) => { if (!closed) try { sock.write(encodeFrame(0x1, Buffer.from(String(t)), isClient)); } catch { /* ignore */ } },
    sendBinary: (b) => { if (!closed) try { sock.write(encodeFrame(0x2, b, isClient)); } catch { /* ignore */ } },
    close,
  };
}

function acceptUpgrade(req, sock, handlers) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { sock.destroy(); return null; }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey(key)}`,
    '', '',
  ].join('\r\n');
  sock.write(headers);
  return attachSocket(sock, { isClient: false, ...handlers });
}

function connectClient(wsUrl, extraHeaders = {}, handlers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(wsUrl);
    const secure = u.protocol === 'wss:';
    const port = Number(u.port) || (secure ? 443 : 80);
    const key = crypto.randomBytes(16).toString('base64');
    const pathAndQuery = (u.pathname || '/') + (u.search || '');
    const reqLines = [
      `GET ${pathAndQuery} HTTP/1.1`,
      `Host: ${u.host}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
      ...Object.entries(extraHeaders).map(([k, v]) => `${k}: ${v}`),
      '', '',
    ].join('\r\n');

    const sock = secure
      ? tls.connect({ host: u.hostname, port, servername: u.hostname })
      : net.connect({ host: u.hostname, port });

    let handshaked = false;
    let headBuf = Buffer.alloc(0);
    const timer = setTimeout(() => {
      if (!handshaked) { sock.destroy(); reject(new Error('WebSocket handshake timeout')); }
    }, 8000);

    const onHandshakeData = (chunk) => {
      headBuf = Buffer.concat([headBuf, chunk]);
      const idx = headBuf.indexOf('\r\n\r\n');
      if (idx < 0) return;
      clearTimeout(timer);
      sock.removeListener('data', onHandshakeData);
      const head = headBuf.subarray(0, idx).toString('utf8');
      const rest = headBuf.subarray(idx + 4);
      const statusLine = head.split('\r\n')[0] || '';
      if (!/ 101 /.test(statusLine)) {
        sock.destroy();
        reject(new Error(`Upstream WebSocket rejected (${statusLine.trim()})`));
        return;
      }
      handshaked = true;
      const client = attachSocket(sock, { isClient: true, ...handlers });
      if (rest.length) sock.emit('data', rest);
      resolve(client);
    };

    sock.on('data', onHandshakeData);
    sock.on('error', (err) => {
      clearTimeout(timer);
      if (!handshaked) reject(err);
    });
    sock.on(secure ? 'secureConnect' : 'connect', () => sock.write(reqLines));
  });
}

module.exports = { acceptKey, encodeFrame, parseFrames, acceptUpgrade, connectClient };
