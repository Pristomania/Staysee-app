/**
 * The recording of a dictation: the app sends WAV, 16 kHz, one channel, 16 bits. Its length is counted from the bytes
 * that came (the minutes of a person are counted by it), never from what the file or the browser says.
 */

export const DICTATION_SAMPLE_RATE = 16000;
const BYTES_PER_SECOND = DICTATION_SAMPLE_RATE * 2;
const HEADER = 44;

/** The length in seconds, or null when this is not such a recording or it is empty. */
export function wavSeconds(bytes: Uint8Array): number | null {
  if (bytes.length <= HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  // The plain header the app writes: «fmt » of 16 bytes straight followed by «data».
  if (word(0) !== "RIFF" || word(8) !== "WAVE" || word(12) !== "fmt " || word(36) !== "data") return null;
  if (view.getUint32(16, true) !== 16) return null;
  const pcm = view.getUint16(20, true) === 1;
  const mono = view.getUint16(22, true) === 1;
  const rate = view.getUint32(24, true) === DICTATION_SAMPLE_RATE;
  const bits = view.getUint16(34, true) === 16;
  if (!pcm || !mono || !rate || !bits) return null;
  return (bytes.length - HEADER) / BYTES_PER_SECOND;
}
