/**
 * A small WebSocket client (RFC 6455) over a stream of bytes. The speech of Cloud.ru is reached only through a socket
 * with the key in a header, which the browser-style WebSocket of the function runtime cannot send.
 */

export interface ByteStream {
  write(data: Uint8Array): Promise<void>;
  /** The next bytes, or null when the far end has closed. */
  read(): Promise<Uint8Array | null>;
  close(): void;
}

export interface TextSocket {
  send(text: string): Promise<void>;
  /** The next text message, or null when the socket is closed. */
  receive(): Promise<string | null>;
  close(): void;
}

export class WebSocketError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

const MAX_MESSAGE = 16 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function openWebSocket(
  stream: ByteStream,
  target: { host: string; path: string; headers: Record<string, string> },
): Promise<TextSocket> {
  let buffer = new Uint8Array(0);
  /** Reads until the buffer holds at least `length` bytes; false when the stream ended first. */
  async function fill(length: number): Promise<boolean> {
    if (buffer.length >= length) return true;
    const pieces: Uint8Array[] = [buffer];
    let have = buffer.length;
    while (have < length) {
      const next = await stream.read();
      if (next === null) break;
      pieces.push(next);
      have += next.length;
    }
    buffer = new Uint8Array(have);
    pieces.reduce((at, piece) => (buffer.set(piece, at), at + piece.length), 0);
    return have >= length;
  }
  function take(length: number): Uint8Array {
    const head = buffer.slice(0, length);
    buffer = buffer.slice(length);
    return head;
  }

  const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const lines = [
    `GET ${target.path} HTTP/1.1`,
    `Host: ${target.host}`,
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Key: ${key}`,
    "Sec-WebSocket-Version: 13",
    ...Object.entries(target.headers).map(([name, value]) => `${name}: ${value}`),
  ];
  await stream.write(encoder.encode(`${lines.join("\r\n")}\r\n\r\n`));

  let headerEnd = -1;
  while (headerEnd < 0) {
    for (let i = 0; i + 3 < buffer.length; i += 1) {
      if (buffer[i] === 13 && buffer[i + 1] === 10 && buffer[i + 2] === 13 && buffer[i + 3] === 10) {
        headerEnd = i + 4;
        break;
      }
    }
    if (headerEnd < 0 && (buffer.length > 65_536 || !(await fill(buffer.length + 1)))) {
      stream.close();
      throw new WebSocketError("no answer to the upgrade");
    }
  }
  const status = Number(/^HTTP\/1\.1 (\d{3})/u.exec(decoder.decode(take(headerEnd)))?.[1]);
  if (status !== 101) {
    stream.close();
    throw new WebSocketError("upgrade refused", status || undefined);
  }

  /** A frame from the client is always masked. */
  async function sendFrame(opcode: number, payload: Uint8Array): Promise<void> {
    const length = payload.length;
    const head = length < 126
      ? [0x80 | opcode, 0x80 | length]
      : length < 65_536
      ? [0x80 | opcode, 0x80 | 126, length >> 8, length & 255]
      : [0x80 | opcode, 0x80 | 127, 0, 0, 0, 0, (length >>> 24) & 255, (length >> 16) & 255, (length >> 8) & 255, length & 255];
    const mask = crypto.getRandomValues(new Uint8Array(4));
    const frame = new Uint8Array(head.length + 4 + length);
    frame.set(head);
    frame.set(mask, head.length);
    for (let i = 0; i < length; i += 1) frame[head.length + 4 + i] = payload[i] ^ mask[i % 4];
    await stream.write(frame);
  }

  return {
    send: (text) => sendFrame(1, encoder.encode(text)),
    async receive() {
      const parts: Uint8Array[] = [];
      let total = 0;
      while (true) {
        if (!(await fill(2))) return null;
        const [first, second] = take(2);
        const fin = (first & 0x80) !== 0;
        const opcode = first & 0x0f;
        let length = second & 0x7f;
        if (length === 126) {
          if (!(await fill(2))) return null;
          const bytes = take(2);
          length = (bytes[0] << 8) | bytes[1];
        } else if (length === 127) {
          if (!(await fill(8))) return null;
          length = Number(new DataView(take(8).buffer).getBigUint64(0));
        }
        // A server does not mask its frames.
        if ((second & 0x80) !== 0 || length > MAX_MESSAGE - total) throw new WebSocketError("unacceptable frame");
        if (!(await fill(length))) return null;
        const payload = take(length);
        if (opcode === 8) return null;
        if (opcode === 9) {
          await sendFrame(10, payload);
          continue;
        }
        if (opcode === 10) continue;
        parts.push(payload);
        total += payload.length;
        if (!fin) continue;
        const message = new Uint8Array(total);
        parts.reduce((at, piece) => (message.set(piece, at), at + piece.length), 0);
        return decoder.decode(message);
      }
    },
    close: () => stream.close(),
  };
}
