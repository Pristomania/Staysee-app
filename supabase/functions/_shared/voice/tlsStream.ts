/** A TLS connection as a stream of bytes for webSocket.ts. A silent far end is cut off after half a minute. */
import { connect } from "node:tls";

import type { ByteStream } from "./webSocket.ts";

const IDLE_MS = 30_000;
const CONNECT_MS = 10_000;

export function openTlsStream(host: string, port = 443): Promise<ByteStream> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let ended = false;
    let wake: (() => void) | null = null;
    const signal = () => {
      wake?.();
      wake = null;
    };
    // The gateway of Cloud.ru drops a connection that does not name its protocol (found 04.12.2026: «no answer to the upgrade», every reading
    // went to the reserve); the handshake of webSocket.ts is a request of HTTP/1.1, so that is the one named.
    const socket = connect({ host, port, servername: host, ALPNProtocols: ["http/1.1"] });
    const connecting = setTimeout(() => {
      socket.destroy();
      reject(new Error("connect_timeout"));
    }, CONNECT_MS);
    socket.on("data", (data: Uint8Array) => {
      chunks.push(new Uint8Array(data));
      signal();
    });
    const finish = () => {
      ended = true;
      signal();
    };
    socket.on("end", finish);
    socket.on("close", finish);
    socket.on("error", (error: Error) => {
      clearTimeout(connecting);
      reject(error);
      finish();
    });
    socket.setTimeout(IDLE_MS, () => socket.destroy());
    socket.once("secureConnect", () => {
      clearTimeout(connecting);
      resolve({
        write: (data) =>
          new Promise<void>((done, fail) => {
            socket.write(data, (error?: Error | null) => error ? fail(error) : done());
          }),
        async read() {
          while (chunks.length === 0 && !ended) await new Promise<void>((next) => { wake = next; });
          return chunks.shift() ?? null;
        },
        close: () => socket.destroy(),
      });
    });
  });
}
