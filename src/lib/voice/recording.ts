/**
 * The recording of a dictation for the server: what the microphone gives is brought to 16 kHz, one channel, 16 bits as
 * it comes (five minutes are about 10 MB), and wrapped as a WAV file.
 */

const RATE = 16000;

export interface WavRecorder {
  push(block: Float32Array): void;
  seconds(): number;
  wav(): Uint8Array;
}

export function createWavRecorder(sourceRate: number): WavRecorder {
  const step = sourceRate / RATE;
  const pieces: Int16Array[] = [];
  let count = 0;
  /** Position in the source of the next sample to come, and the bucket being averaged. */
  let position = 0;
  let bucket = 0;
  let sum = 0;
  let held = 0;
  let last = 0;

  const toInt = (value: number) => Math.round(Math.max(-1, Math.min(1, value)) * 32767);

  return {
    push(block) {
      const out = new Int16Array(Math.ceil((block.length + 1) / step) + 2);
      let used = 0;
      for (let index = 0; index < block.length; index += 1) {
        // Each output sample is the average of the source samples of its stretch of time.
        const target = Math.floor(position / step);
        while (bucket < target) {
          if (held > 0) last = sum / held;
          out[used++] = toInt(last);
          sum = 0;
          held = 0;
          bucket += 1;
        }
        sum += block[index];
        held += 1;
        position += 1;
      }
      pieces.push(out.slice(0, used));
      count += used;
    },
    seconds: () => position / sourceRate,
    wav() {
      const tail = held > 0 ? [toInt(sum / held)] : [];
      const samples = count + tail.length;
      const bytes = new Uint8Array(44 + samples * 2);
      const view = new DataView(bytes.buffer);
      const word = (at: number, text: string) => [...text].forEach((c, i) => { bytes[at + i] = c.charCodeAt(0); });
      word(0, 'RIFF');
      view.setUint32(4, 36 + samples * 2, true);
      word(8, 'WAVE');
      word(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, RATE, true);
      view.setUint32(28, RATE * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      word(36, 'data');
      view.setUint32(40, samples * 2, true);
      let at = 44;
      for (const piece of [...pieces, Int16Array.from(tail)]) {
        for (const value of piece) {
          view.setInt16(at, value, true);
          at += 2;
        }
      }
      return bytes;
    },
  };
}
