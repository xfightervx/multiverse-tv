import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { TtsVoice } from '../../assets/manifest';
import type { PcmAudio } from '../../engine/lipsync';
import { readWav } from '../wav';

/** Turns text into real audio samples (so the lip-sync engine can analyse them). */
export interface TtsProvider {
  synthesize(text: string, voice: TtsVoice): Promise<PcmAudio>;
}

/** macOS `say` + ffmpeg pitch shift. Free and local — a stand-in until Piper / Gemini TTS. Cached on disk. */
export class MacSayTts implements TtsProvider {
  constructor(private cacheDir: string, private sampleRate = 22050) {
    mkdirSync(cacheDir, { recursive: true });
  }

  async synthesize(text: string, voice: TtsVoice): Promise<PcmAudio> {
    const key = createHash('sha1').update(JSON.stringify([text, voice, this.sampleRate])).digest('hex').slice(0, 16);
    const out = join(this.cacheDir, `${key}.wav`);
    if (!existsSync(out)) {
      const raw = join(this.cacheDir, `${key}.raw.wav`);
      execFileSync('say', ['-v', voice.voice, '-r', String(voice.rate), '--file-format=WAVE', '--data-format=LEI16@22050', '-o', raw, '--', text]);
      // asetrate shifts pitch and speed; atempo undoes the speed change so timing is preserved
      const filter = voice.pitch === 1
        ? `aresample=${this.sampleRate}`
        : `asetrate=${Math.round(22050 * voice.pitch)},aresample=${this.sampleRate},atempo=${(1 / voice.pitch).toFixed(4)}`;
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-af', filter, '-ac', '1', out]);
      rmSync(raw);
    }
    return readWav(out);
  }
}
