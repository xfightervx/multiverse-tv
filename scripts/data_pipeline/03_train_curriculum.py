"""
Stage 3 — two-phase training curriculum for speech → gesture.
  .venv/bin/python scripts/data_pipeline/03_train_curriculum.py [--name gesture-v1] [--target energy|pose] [--lams 10,100,1000,10000]
        [--pretrain data/pretrain] [--theatrical data/theatrical] [--epochs1 30] [--epochs2 15] [--lr1 1e-3] [--lr2 3e-4] [--context 8] [--hidden 256]

--target energy (default, energy.py): speech → how much the head and hands move, ridge regression, leave-sources-out CV against
a misaligned-speech control; phase 2 shrinks toward phase 1's weights and reports the amplitude gain → model.json.
--target pose: the MLP below (pose offsets; did not beat the mean pose on our data).

Phase 1 pretrains on the clean pretraining monologues (rhythmic alignment). Phase 2 starts from those weights and fine-tunes on the
high-variance theatrical set at a lower learning rate, so the amplitude it learns grows toward theatrical delivery.
Model: MLP (NumPy, no GPU) from a ±context window of prosody features (loudness, pitch, their changes, voicing, onsets) to the
pose offset from each sequence's own mean pose. Normalisation is fixed from phase 1, so phase 2's bigger motion shows up as bigger
targets. Index "weight" (high-arousal upsampling) sets the sampling probability. Every 5th source video is held out.
Output: data/models/<name>/model.npz + model_card.md (with the credits of every source used, from the provenance manifest).
"""
import argparse
import datetime
import json
import os
import sys

import numpy as np

import common as C
import energy as E

RNG = np.random.default_rng(0)
MOVER_DIMS = np.array([d for j in (C.J['head'], C.J['l_wrist'], C.J['r_wrist']) for d in range(j * 3, j * 3 + 3)])


def load(dir_):
    idx = os.path.join(dir_, 'index.jsonl')
    if not os.path.exists(idx):
        return []
    seqs = []
    for r in map(json.loads, open(idx)):
        z = np.load(os.path.join(dir_, r['file']))
        seqs.append(dict(r, motion=z['motion'], mask=z['mask'], speech=z['speech']))
    return seqs


def windows(seq, k):
    s = np.pad(seq['speech'], ((k, k), (0, 0)), mode='edge')
    X = np.stack([s[t: t + 2 * k + 1].ravel() for t in range(len(seq['speech']))])
    m, w = seq['motion'], seq['mask']
    mean = (m * w).sum(0) / np.maximum(w.sum(0), 1)
    return X, m - mean, w


def build(seqs, k):
    parts = [windows(s, k) for s in seqs]
    weight = np.concatenate([np.full(len(p[0]), s.get('weight', 1), float) for s, p in zip(seqs, parts)])
    return np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts]), np.concatenate([p[2] for p in parts]), weight


def split(seqs):
    """Hold out whole sources (every 5th provenance id), so spans of one video never sit on both sides."""
    ids = sorted({s['provenance_id'] for s in seqs})
    if len(ids) < 2:
        return seqs, seqs
    held_ids = set(ids[4::5]) or {ids[-1]}
    return [s for s in seqs if s['provenance_id'] not in held_ids], [s for s in seqs if s['provenance_id'] in held_ids]


class MLP:
    def __init__(self, din, h, dout):
        self.p = {'W1': RNG.normal(0, 1 / np.sqrt(din), (din, h)), 'b1': np.zeros(h),
                  'W2': RNG.normal(0, 1 / np.sqrt(h), (h, dout)) * 0.1, 'b2': np.zeros(dout)}
        self.m = {k: np.zeros_like(v) for k, v in self.p.items()}
        self.v = {k: np.zeros_like(v) for k, v in self.p.items()}
        self.t = 0

    def forward(self, x):
        h = np.tanh(x @ self.p['W1'] + self.p['b1'])
        return h, h @ self.p['W2'] + self.p['b2']

    def step(self, x, y, mask, lr):
        h, out = self.forward(x)
        err = (out - y) * mask
        n = max(mask.sum(), 1)
        g_out = 2 * err / n
        grads = {'W2': h.T @ g_out, 'b2': g_out.sum(0)}
        g_h = (g_out @ self.p['W2'].T) * (1 - h ** 2)
        grads.update({'W1': x.T @ g_h, 'b1': g_h.sum(0)})
        self.t += 1
        for k, g in grads.items():  # Adam
            self.m[k] = 0.9 * self.m[k] + 0.1 * g
            self.v[k] = 0.999 * self.v[k] + 0.001 * g * g
            self.p[k] -= lr * (self.m[k] / (1 - 0.9 ** self.t)) / (np.sqrt(self.v[k] / (1 - 0.999 ** self.t)) + 1e-8)
        return float((err ** 2).sum() / n)


def evaluate(net, seqs, k, nx, ny):
    """Masked MSE (normalised units), r between predicted and real head/wrist speed, and amplitude ratio std(pred)/std(real)."""
    mse, mse0, sp_p, sp_r, amp_p, amp_r = [], [], [], [], [], []
    for s in seqs:
        X, Y, M = windows(s, k)
        pred = net.forward((X - nx[0]) / nx[1])[1] * ny
        mse.append(((pred - Y) ** 2 / ny ** 2 * M).sum() / max(M.sum(), 1))
        mse0.append((Y ** 2 / ny ** 2 * M).sum() / max(M.sum(), 1))  # baseline: always the mean pose
        ok = M[:, MOVER_DIMS].min(1) > 0
        if ok.sum() < 3:
            continue
        sp_p.append(np.linalg.norm(np.diff(pred[:, MOVER_DIMS], axis=0), axis=1)[ok[1:]])
        sp_r.append(np.linalg.norm(np.diff(Y[:, MOVER_DIMS], axis=0), axis=1)[ok[1:]])
        amp_p.append(pred[ok][:, MOVER_DIMS].std())
        amp_r.append(Y[ok][:, MOVER_DIMS].std())
    a, b = (np.concatenate(v) if v else np.zeros(0) for v in (sp_p, sp_r))
    r = float(np.corrcoef(a, b)[0, 1]) if len(a) > 2 and a.std() > 0 and b.std() > 0 else float('nan')
    amp = float(np.mean(amp_p) / max(np.mean(amp_r), 1e-9)) if amp_p else float('nan')
    return {'mse': float(np.mean(mse)), 'mse_mean_pose': float(np.mean(mse0)), 'speed_r': r, 'amplitude_ratio': amp}


def train(net, train_seqs, k, nx, ny, epochs, lr, batch=512, label=''):
    X, Y, M, W = build(train_seqs, k)
    X, Y = (X - nx[0]) / nx[1], Y / ny
    prob = W / W.sum()
    steps = max(1, len(X) // batch)
    for ep in range(epochs):
        loss = np.mean([net.step(X[i], Y[i], M[i], lr) for i in (RNG.choice(len(X), batch, p=prob) for _ in range(steps))])
        if ep % 5 == 0 or ep == epochs - 1:
            print(f'  {label} epoch {ep + 1}/{epochs}: loss {loss:.4f}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--name', default='gesture-v1')
    ap.add_argument('--pretrain', default=os.path.join(C.ROOT, 'data', 'pretrain'))
    ap.add_argument('--theatrical', default=os.path.join(C.ROOT, 'data', 'theatrical'))
    ap.add_argument('--out', default=os.path.join(C.ROOT, 'data', 'models'))
    ap.add_argument('--manifest', default=C.MANIFEST)
    ap.add_argument('--epochs1', type=int, default=30)
    ap.add_argument('--epochs2', type=int, default=15)
    ap.add_argument('--lr1', type=float, default=1e-3)
    ap.add_argument('--lr2', type=float, default=3e-4)
    ap.add_argument('--context', type=int, default=8, help='speech frames each side (8 at 15 fps ≈ ±0.5 s)')
    ap.add_argument('--hidden', type=int, default=256)
    ap.add_argument('--target', choices=['energy', 'pose'], default='energy')
    ap.add_argument('--lams', default='10,100,1000,10000', help='ridge λ grid (energy target)')
    a = ap.parse_args()

    # Re-check provenance at training time: a source removed or invalidated in the manifest must not be trained on.
    valid = {}
    for e in C.load_manifest(a.manifest):
        try:
            valid[C.gate(e)['id']] = e
        except C.ProvenanceError:
            pass
    phases = []
    for label, dir_, epochs, lr in (('phase1', a.pretrain, a.epochs1, a.lr1), ('phase2', a.theatrical, a.epochs2, a.lr2)):
        seqs = load(dir_)
        dropped = [s['id'] for s in seqs if s['provenance_id'] not in valid]
        seqs = [s for s in seqs if s['provenance_id'] in valid]
        if dropped:
            print(f'{label}: dropped {len(dropped)} sequences without valid provenance: {", ".join(dropped[:5])}')
        if not seqs:
            print(f'{label}: no data in {dir_}, skipped')
            continue
        phases.append((label, seqs, epochs, lr))
    if not phases:
        sys.exit('no training data: run 01_prep_pretrain.py and/or 02_curate_theatrical_videos.py first')

    if a.target == 'energy':
        return train_energy(a, phases, valid)
    k = a.context
    first_train, _ = split(phases[0][1])
    X0, Y0, M0, _ = build(first_train, k)
    nx = (X0.mean(0), X0.std(0) + 1e-6)
    ny = np.sqrt((Y0 ** 2 * M0).sum(0) / np.maximum(M0.sum(0), 1)) + 1e-3
    net = MLP(X0.shape[1], a.hidden, C.DIM)

    results = []
    for label, seqs, epochs, lr in phases:
        tr, held = split(seqs)
        print(f'{label}: {len(tr)} train / {len(held)} held-out sequences, {sum(len(s["motion"]) for s in tr) / C.FPS / 60:.1f} min')
        before = evaluate(net, held, k, nx, ny)
        train(net, tr, k, nx, ny, epochs, lr, label=label)
        after = evaluate(net, held, k, nx, ny)
        print(f'{label} held-out: mse {before["mse"]:.3f} → {after["mse"]:.3f} (mean-pose baseline {after["mse_mean_pose"]:.3f}), speed r {after["speed_r"]:.3f}, amplitude {after["amplitude_ratio"]:.2f}')
        results.append({'phase': label, 'train': len(tr), 'held_out': len(held), 'epochs': epochs, 'lr': lr, 'before': before, 'after': after,
                        'sources': sorted({s['provenance_id'] for s in seqs})})

    out = os.path.join(a.out, a.name)
    os.makedirs(out, exist_ok=True)
    np.savez(os.path.join(out, 'model.npz'), **net.p, x_mean=nx[0], x_std=nx[1], y_scale=ny,
             config=json.dumps({'context': k, 'hidden': a.hidden, 'fps': C.FPS, 'speech': C.SPEECH, 'joints': C.JOINTS, 'extra': C.EXTRA}))
    lines = ['Speech prosody (±{} frames at {:g} fps) → upper-body pose offsets ({} joints + head angles + hand openness). '
             'NumPy MLP, hidden {}.'.format(k, C.FPS, len(C.JOINTS), a.hidden), '', '## Curriculum', '']
    for r in results:
        lines.append(f'- **{r["phase"]}**: {r["train"]} train / {r["held_out"]} held-out sequences, {r["epochs"]} epochs at lr {r["lr"]:g}. '
                     f'Held-out mse {r["before"]["mse"]:.3f} → {r["after"]["mse"]:.3f} (mean-pose baseline {r["after"]["mse_mean_pose"]:.3f}), speed r {r["after"]["speed_r"]:.3f}, '
                     f'amplitude ratio {r["after"]["amplitude_ratio"]:.2f}.')
    write_card(out, a, lines, results, valid)
    print(f'→ {out}/model.npz, model_card.md')


def train_energy(a, phases, valid):
    """Ridge curriculum on motion energy: phase 1 fit with λ picked by leave-sources-out CV; phase 2 shrinks toward phase 1's weights."""
    lams = [float(x) for x in a.lams.split(',')]
    results, prior, norm, base_mu = [], None, None, None
    for label, seqs, _, _ in phases:
        groups = E.by_source(seqs)
        mins = sum(len(g[0]) for g in groups.values()) / C.FPS / 60
        print(f'{label}: {len(groups)} sources, {mins:.1f} min')
        cv = {lam: E.cross_validate(groups, lam, prior=prior, norm=norm) for lam in lams}
        for lam, m in cv.items():
            print(f'  λ {lam:g}: ' + '; '.join(f'{n} r {v["r"]:.3f} (control {v["control_r"]:.3f})' for n, v in m.items()))
        best = max(lams, key=lambda l: np.nanmean([cv[l][n]['r'] - cv[l][n]['control_r'] for n in E.TARGETS]))
        X, Y, O, W = (np.concatenate(v) for v in list(zip(*groups.values()))[:4])
        model = E.Ridge(best, prior).fit(X, Y, O, W, norm=norm)
        mu = np.mean([g[4] for g in groups.values()], 0)  # typical log-energy of this phase's speakers
        gain = None if base_mu is None else np.expm1(mu) / np.maximum(np.expm1(base_mu), 1e-6)  # how much bigger phase 2 moves
        results.append({'phase': label, 'sources': sorted(groups), 'minutes': round(mins, 2), 'lambda': best, 'cv': cv[best],
                        'gain': None if gain is None else dict(zip(E.TARGETS, np.round(gain, 3).tolist()))})
        print(f'{label}: λ {best:g} → ' + '; '.join(f'{n} r {v["r"]:.3f} vs control {v["control_r"]:.3f} ({v["frames"]} frames)' for n, v in cv[best].items())
              + (f'; amplitude gain {results[-1]["gain"]}' if gain is not None else ''))
        prior, norm = model.W, (model.mu, model.sd)
        if base_mu is None:
            base_mu = mu
    out = os.path.join(a.out, a.name)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'model.json'), 'w') as f:
        json.dump({'kind': 'speech-energy-ridge', 'fps': C.FPS, 'targets': E.TARGETS, 'speech': C.SPEECH, 'context': 8,
                   'x_mean': model.mu.tolist(), 'x_std': model.sd.tolist(), 'W': model.W.tolist(),
                   'base_log_energy': base_mu.tolist(), 'phases': results}, f)
    lines = ['Speech prosody → motion energy (how much the head and the hands move per frame, z-scored per speaker). '
             'Ridge regression; phase 2 is shrunk toward the phase-1 weights. Metrics are leave-sources-out cross-validation; '
             '"control" = the same model on time-misaligned speech (chance level).', '', '## Curriculum', '']
    for r in results:
        lines.append(f'- **{r["phase"]}**: {len(r["sources"])} sources, {r["minutes"]} min, λ {r["lambda"]:g}. '
                     + '; '.join(f'{n} r {v["r"]:.3f} (control {v["control_r"]:.3f})' for n, v in r['cv'].items())
                     + (f'. Amplitude gain vs phase 1: {r["gain"]}' if r['gain'] else '') + '.')
    write_card(out, a, lines, results, valid)
    print(f'→ {out}/model.json, model_card.md')


def write_card(out, a, body, results, valid):
    used = sorted({i for r in results for i in r['sources']})
    lines = [f'# Model card: {a.name}', '', f'Trained {datetime.date.today().isoformat()} by `scripts/data_pipeline/03_train_curriculum.py`.', ''] + body
    lines += ['', '## Training data and attribution', '',
              'Only sources that passed the provenance gate (CC0 / public domain / CC BY 3.0–4.0; no non-commercial datasets, no SMPL) were used.', '']
    for i in used:
        e = valid[i]
        lines.append(f'- "{e.get("title") or i}" by {e["creator_name"]} — {C.normalise_license(e["license_type"])} — {e["source_url"]} '
                     f'(retrieved {e["retrieval_date"]}). Modifications: {e["modifications_made"]}')
    with open(os.path.join(out, 'model_card.md'), 'w') as f:
        f.write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
