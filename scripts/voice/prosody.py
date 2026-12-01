"""
Delivery statistics of speech audio, used both to learn the target from public-domain storytellers and to score TTS takes.
  .venv-tts/bin/python scripts/voice/prosody.py target [--dir .cache/voice/librivox] [--out director/narrator/voice/target.json]
  .venv-tts/bin/python scripts/voice/prosody.py measure <file.wav> [...]

Per recording (100 frames/s): articulation rate (syllable peaks per second of speech), pauses (≥ 0.25 s) per minute and
their median length, share of time paused, F0 median (Hz) and spread (semitone sd = melody), loudness spread (dB sd).
The target = medians over the slowest quarter of all readers by articulation rate (calm storytellers). Pace, pauses and melody
are not tied to how low the voice is; the voice model sets the pitch level (the target's F0 is only reported).
"""
import glob
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SR, HOP, WIN = 16000, 160, 400
KEYS = ['rate', 'pauses_per_min', 'pause_median', 'pause_share', 'f0', 'f0_sd', 'loud_sd']


def load(path, start=0.0, dur=0.0):
    cmd = ['ffmpeg', '-v', 'error', *(['-ss', str(start)] if start else []), *(['-t', str(dur)] if dur else []), '-i', path, '-ac', '1', '-ar', str(SR), '-f', 's16le', '-']
    return np.frombuffer(subprocess.check_output(cmd), np.int16).astype(np.float32) / 32768


def measure(x):
    n = (len(x) - WIN) // HOP
    if n < 200:
        return None
    fr = np.lib.stride_tricks.as_strided(x, (n, WIN), (x.strides[0] * HOP, x.strides[0])) * np.hanning(WIN)
    db = 10 * np.log10(np.mean(fr ** 2, 1) + 1e-10)
    floor, loud = np.percentile(db, 10), np.percentile(db, 95)
    speech = db > floor + 0.35 * (loud - floor)
    # bridge 80 ms gaps inside words; a pause = ≥ 0.25 s below the speech threshold
    k = np.convolve(speech.astype(float), np.ones(9) / 9, 'same') > 0.2
    edges = np.flatnonzero(np.diff(np.r_[1, k.astype(int), 1]))
    gaps = [(b - a) / 100 for a, b in zip(edges[::2], edges[1::2]) if (b - a) >= 25 and a > 0 and b < n]
    # F0: torchaudio's NCCF tracker (median-smoothed). A hand-rolled autocorrelation read these TTS voices 30–300% too
    # high (locked onto resonances shorter than the period); torchaudio put every take at 83–110 Hz
    import torch
    import torchaudio.functional as TAF
    pitch = TAF.detect_pitch_frequency(torch.from_numpy(np.ascontiguousarray(x))[None], SR, frame_time=0.01, freq_low=60, freq_high=400)[0].numpy()
    f0 = pitch[speech[np.linspace(0, n - 1, len(pitch)).astype(int)]]
    # syllables = loudness peaks (smoothed 30 ms, ≥ 2.5 dB above the surrounding dips, ≥ 110 ms apart) inside speech
    sm = np.convolve(db, np.ones(3) / 3, 'same')
    peaks, last = 0, -99
    for i in range(9, n - 9):
        if speech[i] and sm[i] == sm[i - 5: i + 6].max() and sm[i] - min(sm[i - 8: i].min(), sm[i + 1: i + 9].min()) > 2.5 and i - last >= 11:
            peaks += 1
            last = i
    speak_s = speech.sum() / 100
    mins = n / 100 / 60
    st = 12 * np.log2(f0 / np.median(f0)) if len(f0) else np.zeros(1)
    return {'rate': peaks / max(speak_s, 1e-6), 'pauses_per_min': len(gaps) / mins, 'pause_median': float(np.median(gaps)) if gaps else 0.0,
            'pause_share': sum(gaps) / (n / 100), 'f0': float(np.median(f0)) if len(f0) else 0.0, 'f0_sd': float(np.std(st)),
            'loud_sd': float(np.std(db[speech]))}


def score(m, target):
    """distance to the target in units of the storytellers' own spread (lower = closer)"""
    return float(np.sqrt(np.mean([((m[k] - target['median'][k]) / target['spread'][k]) ** 2 for k in target['weights'] for _ in range(target['weights'][k])])))


def main():
    cmd = sys.argv[1]
    if cmd == 'measure':
        for p in sys.argv[2:]:
            m = measure(load(p))
            print(os.path.basename(p), {k: round(v, 3) for k, v in m.items()})
        return
    d = sys.argv[sys.argv.index('--dir') + 1] if '--dir' in sys.argv else os.path.join(ROOT, '.cache/voice/librivox')
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(ROOT, 'director/narrator/voice/target.json')
    rows = []
    for p in sorted(glob.glob(os.path.join(d, '*', '*.mp3'))):
        m = measure(load(p, start=40, dur=300))  # skip the LibriVox intro, 5 minutes is plenty
        if m:
            m['file'] = os.path.relpath(p, ROOT)
            rows.append(m)
            print(f'{os.path.basename(p)[:44]:44s} ' + ' '.join(f'{k} {m[k]:.2f}' for k in KEYS))
    calm = sorted(rows, key=lambda r: r["rate"])[: max(5, len(rows) // 4)]  # "a bit slow": the slowest quarter
    med = {k: float(np.median([r[k] for r in calm])) for k in KEYS}
    spread = {k: float(max(np.std([r[k] for r in rows]), 1e-3)) for k in KEYS}
    target = {'source': 'LibriVox public-domain storytelling (fairy tales, folklore, myths); slowest quarter of readers', 'n_recordings': len(rows),
              'n_target': len(calm), 'median': med, 'spread': spread, 'files': [r['file'] for r in calm],
              # pace and pauses carry the calm; melody keeps it from sounding flat. F0 level is set by the voice itself
              'weights': {'rate': 2, 'pauses_per_min': 1, 'pause_median': 1, 'pause_share': 1, 'f0_sd': 2, 'loud_sd': 1}}
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(target, open(out, 'w'), indent=1)
    # every measured reading shapes the target (its spread too): credit each in NOTICE.md
    sys.path.insert(0, os.path.join(ROOT, 'scripts', 'data_pipeline'))
    import common as C
    entries = C.load_manifest()
    for r in rows:
        e = C.find_entry(entries, os.path.join(ROOT, r['file']))
        if e:
            C.append_notice(e)
    print(f'\n{len(rows)} recordings, target from the {len(calm)} slowest:', {k: round(v, 2) for k, v in med.items()})


if __name__ == '__main__':
    main()
