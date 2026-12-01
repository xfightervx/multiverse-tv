import { readFileSync, writeFileSync } from 'node:fs';
import type { PcmAudio } from '../engine/lipsync';

/** Reads a PCM16 or float32 WAV, downmixed to mono. */
export function readWav(path: string): PcmAudio {
  const buf = readFileSync(path);
  let pos = 12;
  let channels = 1;
  let sampleRate = 16000;
  let bits = 16;
  let format = 1;
  while (pos < buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      const bytes = bits / 8;
      const frames = Math.floor(Math.min(size, buf.length - body) / (bytes * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0;
        for (let c = 0; c < channels; c++) {
          const off = body + (i * channels + c) * bytes;
          s += format === 3 ? buf.readFloatLE(off) : buf.readInt16LE(off) / 32768;
        }
        samples[i] = s / channels;
      }
      return { samples, sampleRate };
    }
    pos = body + size + (size % 2);
  }
  throw new Error(`no data chunk in ${path}`);
}

export function writeWav(path: string, audio: PcmAudio): void {
  const n = audio.samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(audio.sampleRate, 24);
  buf.writeUInt32LE(audio.sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, audio.samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  writeFileSync(path, buf);
}
