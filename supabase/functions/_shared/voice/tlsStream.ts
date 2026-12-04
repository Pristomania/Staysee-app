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
    const socket = connect({ host, port, servername: host });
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
