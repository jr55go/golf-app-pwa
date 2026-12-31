import crypto from "node:crypto";
import net from "node:net";

function encodeFrame(text) {
  const payload = Buffer.from(text);
  const mask = crypto.randomBytes(4);
  const header = payload.length < 126 ? 2 : 4;
  const frame = Buffer.alloc(header + 4 + payload.length);
  frame[0] = 0x81;
  if (payload.length < 126) {
    frame[1] = 0x80 | payload.length;
    mask.copy(frame, 2);
    for (let i = 0; i < payload.length; i += 1) frame[6 + i] = payload[i] ^ mask[i % 4];
  } else {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(payload.length, 2);
    mask.copy(frame, 4);
    for (let i = 0; i < payload.length; i += 1) frame[8 + i] = payload[i] ^ mask[i % 4];
  }
  return frame;
}

function decodeFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const second = buffer[offset + 1];
    let length = second & 0x7f;
    let header = 2;
    if (length === 126) {
      if (offset + 4 > buffer.length) break;
      length = buffer.readUInt16BE(offset + 2);
      header = 4;
    } else if (length === 127) {
      break;
    }
    const masked = Boolean(second & 0x80);
    const maskBytes = masked ? 4 : 0;
    if (offset + header + maskBytes + length > buffer.length) break;
    let payload = buffer.subarray(offset + header + maskBytes, offset + header + maskBytes + length);
    if (masked) {
      const mask = buffer.subarray(offset + header, offset + header + 4);
      payload = Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]));
    }
    const opcode = buffer[offset] & 0x0f;
    if (opcode === 1) messages.push(payload.toString("utf8"));
    offset += header + maskBytes + length;
  }
  return { messages, rest: buffer.subarray(offset) };
}

export function connectWs(host, port, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const key = crypto.randomBytes(16).toString("base64");
    let buffer = Buffer.alloc(0);
    let upgraded = false;
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("Soloist WebSocket timed out"));
    }, timeoutMs);

    const client = {
      socket,
      messages: [],
      waiters: [],
      send(payload) {
        socket.write(encodeFrame(JSON.stringify(payload)));
      },
      close() {
        socket.end();
      },
      next(timeout = 2000) {
        if (this.messages.length) return Promise.resolve(this.messages.shift());
        return new Promise((res, rej) => {
          const wait = setTimeout(() => rej(new Error("Soloist did not answer")), timeout);
          this.waiters.push((message) => {
            clearTimeout(wait);
            res(message);
          });
        });
      },
    };

    socket.on("connect", () => {
      socket.write(
        `GET / HTTP/1.1\r\nHost: ${host}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`
      );
    });
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const split = buffer.indexOf("\r\n\r\n");
        if (split < 0) return;
        const head = buffer.subarray(0, split).toString("utf8");
        buffer = buffer.subarray(split + 4);
        if (!/^HTTP\/1\.1 101/i.test(head)) {
          clearTimeout(timer);
          socket.destroy();
          reject(new Error("Soloist WebSocket upgrade failed"));
          return;
        }
        upgraded = true;
        clearTimeout(timer);
        resolve(client);
      }
      const decoded = decodeFrames(buffer);
      buffer = decoded.rest;
      for (const message of decoded.messages) {
        const waiter = client.waiters.shift();
        if (waiter) waiter(message);
        else client.messages.push(message);
      }
    });
    socket.on("error", (err) => {
      clearTimeout(timer);
      if (!upgraded) reject(err);
    });
  });
}
