"""
Design an ORIGINAL narrator voice from text descriptions (Qwen3-TTS VoiceDesign, Apache 2.0): no real person is cloned.
  .venv-tts/bin/python scripts/voice/design.py [--seeds 3] [--out .cache/voice/design]

Every (description, seed) take of one reference passage is scored: closeness to the storyteller target
(director/narrator/voice/target.json, from public-domain LibriVox readers), an old man's pitch (95–135 Hz median), and
word accuracy (Whisper) so garbled takes drop out. Writes ranking.json; the best take becomes the reference voice.
"""
import json
import os
import re
import sys

import numpy as np
import soundfile as sf
import torch

sys.path.insert(0, os.path.dirname(__file__))
import prosody as P  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
REF_TEXT = ("Long ago, at the edge of a quiet harbour, there lived an old lantern keeper. "
            "Every night he climbed the crooked stairs, and lit the great lamp for the ships, so that no one would be lost in the dark.")
VOICES = {
    'hearth': "An elderly man in his seventies telling a bedtime story by the fire. Deep, warm, slightly husky voice with a soft gravel, calm and unhurried, a gentle smile in the voice, speaking slowly with natural pauses.",
    'grandfather': "A kind grandfather reading to a sleepy child. Low, mellow, rounded voice, soft and close to the microphone, relaxed and continuous, slow pace, warm and reassuring, never theatrical.",
    'keeper': "A wise old storyteller with a rich, resonant baritone that has grown soft with age. Measured and slow, with quiet charisma, letting important words linger, intimate and warm like a late-night radio host.",
    'velvet': "An old man with a velvety, low, breathy voice, speaking very gently and slowly, as if not to wake anyone. Smooth, unbroken phrasing, warm tone, subtle wonder in the voice.",
}


def words(t):
    return re.findall(r"[a-z']+", t.lower())


def wer(ref, hyp):
    r, h = words(ref), words(hyp)
    d = np.arange(len(h) + 1)
    for i in range(1, len(r) + 1):
        prev, d[0] = d.copy(), i
        for j in range(1, len(h) + 1):
            d[j] = min(prev[j] + 1, d[j - 1] + 1, prev[j - 1] + (r[i - 1] != h[j - 1]))
    return d[len(h)] / max(1, len(r))


def main():
    seeds = int(sys.argv[sys.argv.index('--seeds') + 1]) if '--seeds' in sys.argv else 3
    out = os.path.join(ROOT, sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else '.cache/voice/design')
    os.makedirs(out, exist_ok=True)
    target = json.load(open(os.path.join(ROOT, 'director/narrator/voice/target.json')))
    from faster_whisper import WhisperModel
    from qwen_tts import Qwen3TTSModel
    asr = WhisperModel('small.en', device='cpu', compute_type='int8')
    tts = Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', device_map='mps', dtype=torch.bfloat16, attn_implementation='sdpa')
    rows = []
    for name, instruct in VOICES.items():
        for seed in range(seeds):
            torch.manual_seed(seed)
            wavs, sr = tts.generate_voice_design(text=REF_TEXT, language='English', instruct=instruct, do_sample=True, temperature=0.8, top_p=0.9)
            path = os.path.join(out, f'{name}-s{seed}.wav')
            sf.write(path, wavs[0], sr)
            m = P.measure(P.load(path))
            hyp = ' '.join(s.text for s in asr.transcribe(P.load(path), beam_size=1)[0])  # samples, not a path: its PyAV loader breaks on new av
            e = wer(REF_TEXT, hyp)
            pitch = max(0, m['f0'] - 135) / 15 + max(0, 95 - m['f0']) / 15
            total = P.score(m, target) + pitch + 8 * e
            rows.append({'file': os.path.relpath(path, ROOT), 'voice': name, 'seed': seed, 'score': round(total, 3), 'prosody': round(P.score(m, target), 3),
                         'pitch_penalty': round(pitch, 3), 'wer': round(e, 3), 'seconds': round(len(wavs[0]) / sr, 2), **{k: round(v, 3) for k, v in m.items()}})
            print(f'{name:12s} s{seed}: score {total:.2f} (prosody {P.score(m, target):.2f}, f0 {m["f0"]:.0f} Hz, rate {m["rate"]:.2f}, wer {e:.2f})', flush=True)
    rows.sort(key=lambda r: r['score'])
    json.dump({'reference_text': REF_TEXT, 'voices': VOICES, 'ranking': rows}, open(os.path.join(out, 'ranking.json'), 'w'), indent=1)
    print('best:', rows[0]['file'])


if __name__ == '__main__':
    main()
