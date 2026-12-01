"""
Predict how much the narrator should move, frame by frame, from the narration audio (energy model from 03_train_curriculum.py).
  .venv/bin/python scripts/data_pipeline/04_predict_energy.py <narration.wav> <out.json> [--model data/models/energy-v1/model.json]

Output: {"fps": 15, "head": [...], "hands": [...]} — z-scores (0 = this speaker's average, +1 = one std more movement than usual).
Meant to scale/time the performance layer (src/skeleton/narrate.ts) rather than to replace its gesture rules: the model is weak
(see the model card), so use it as a soft modulation, not a trigger.
"""
import argparse
import json
import os

import numpy as np

import common as C
import energy as E


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('wav')
    ap.add_argument('out')
    ap.add_argument('--model', default=os.path.join(C.ROOT, 'data', 'models', 'energy-v1', 'model.json'))
    a = ap.parse_args()
    m = json.load(open(a.model))
    X = E.features(C.speech_features(a.wav), m['context'])
    W, mu, sd = np.array(m['W']), np.array(m['x_mean']), np.array(m['x_std'])
    P = np.c_[(X - mu) / sd, np.ones(len(X))] @ W
    with open(a.out, 'w') as f:
        json.dump({'fps': m['fps'], 'model': os.path.relpath(a.model, C.ROOT), **{n: np.round(P[:, i], 3).tolist() for i, n in enumerate(m['targets'])}}, f)
    print(f'{len(P)} frames ({len(P) / m["fps"]:.1f} s) → {a.out}; head range {P[:, 0].min():.2f}..{P[:, 0].max():.2f}')


if __name__ == '__main__':
    main()
