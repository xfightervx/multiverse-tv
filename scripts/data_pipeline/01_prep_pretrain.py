"""
Stage 1 — pretraining data prep: clean, rhythmically aligned speech + motion for the baseline speech→gesture sync.
  .venv/bin/python scripts/data_pipeline/01_prep_pretrain.py [--split monologue] [--emotions anger,surprise,...] [--upsample 3]
                                                             [--only-emotions] [--manifest <jsonl>] [--out data/pretrain]

Sources = manifest entries with "stage": "pretrain". Each must pass the provenance gate (CC0 / PD / CC BY 3.0–4.0, not a banned
dataset). BEAT is NOT usable here: its license is non-commercial (see CLAUDE.md).
Each entry points at either
  - a BVH file ("local_path": "....bvh") + paired speech ("audio_path"), optional "joint_map" {target joint: BVH joint name}, or
  - a capture dir from scripts/mocap/extract.py ("local_path": "<dir with motion.json + audio.wav>").
Optional labels: "split" (e.g. "monologue"), "emotion". Entries whose emotion is high-arousal get --upsample × sampling weight.
Output: data/pretrain/<id>.npz (motion [T, DIM], mask, speech [T, 6] at 15 fps) + index.jsonl.
"""
import argparse
import os
import sys

import numpy as np

import common as C

HIGH_AROUSAL = 'anger,surprise,happiness,fear,contempt,disgust'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manifest', default=C.MANIFEST)
    ap.add_argument('--out', default=os.path.join(C.ROOT, 'data', 'pretrain'))
    ap.add_argument('--split', default='monologue', help='keep entries with this split label (entries without a label are kept)')
    ap.add_argument('--emotions', default=HIGH_AROUSAL)
    ap.add_argument('--upsample', type=int, default=3)
    ap.add_argument('--only-emotions', action='store_true', help='drop entries whose emotion is not in --emotions')
    a = ap.parse_args()
    emotions = {e.strip().lower() for e in a.emotions.split(',') if e.strip()}

    entries = [e for e in C.load_manifest(a.manifest) if e.get('stage') == 'pretrain']
    if not entries:
        sys.exit(f'no "stage": "pretrain" entries in {a.manifest}')
    rows = []
    for e in entries:
        eid = e.get('id', '?')
        try:
            C.gate(e)
        except C.ProvenanceError as err:
            print(f'SKIP {eid}: provenance gate: {err}')
            continue
        if e.get('split') and a.split and e['split'].lower() != a.split.lower():
            continue
        emo = str(e.get('emotion', '')).lower()
        if a.only_emotions and emo not in emotions:
            continue
        path = C.resolve(e.get('local_path', ''))
        if path.lower().endswith('.bvh'):
            feats, fps = C.from_bvh(path, e.get('joint_map'))
            audio = C.resolve(e.get('audio_path', ''))
        elif os.path.exists(os.path.join(path, 'motion.json')):
            feats, fps = C.from_capture(path)
            audio = C.resolve(e.get('audio_path') or os.path.join(path, 'audio.wav'))
        else:
            print(f'SKIP {eid}: local_path is neither a .bvh nor a capture dir: {path}')
            continue
        if not os.path.exists(audio):
            print(f'SKIP {eid}: no paired audio at {audio}')
            continue
        motion, mask = C.fill_gaps(C.resample(feats, fps))
        speech = C.speech_features(audio)
        T = min(len(motion), len(speech))
        runs = C.tracked_runs(mask[:T], int(C.FPS * 2))  # captures of edited video have b-roll between tracked spans
        if not runs:
            print(f'SKIP {eid}: no tracked span of 2 s or more')
            continue
        weight = a.upsample if emo in emotions else 1
        for k, (s, t) in enumerate(runs):
            sid = eid if len(runs) == 1 else f'{eid}-r{k}'
            rows.append(C.save_sequence(a.out, sid, motion[s:t], mask[s:t], speech[s:t],
                                        {'provenance_id': eid, 'emotion': emo or None, 'weight': weight, 'stage': 'pretrain', 'start': round(s / C.FPS, 2)}))
        C.append_notice(e)
        T = sum(t - s for s, t in runs)
        print(f'ok   {eid}: {T / C.FPS:.1f} s tracked in {len(runs)} spans, weight {weight}')
    if not rows:
        sys.exit('nothing passed; index not written')
    C.write_index(a.out, rows)
    secs = sum(r['frames'] for r in rows) / C.FPS
    print(f'{len(rows)} sequences, {secs / 60:.1f} min → {a.out}/index.jsonl')


if __name__ == '__main__':
    main()
