"""
Speech → motion-energy model: WHEN and HOW MUCH the speaker moves (head and hands), not where the hands go.
Pose from speech alone doesn't beat "always the mean pose" on our data; energy carries a (weak) signal, and it is what the
narrator's performance layer needs to time and size gestures.

Target per frame: log(1 + smoothed speed) of the head and of the hands (mean of the tracked wrists), shoulder widths / s,
z-scored per source (speakers differ in baseline movement). Features: prosody at ±0.5 s (every other frame) + loudness and
voicing averaged over 1, 2 and 4 s + pitch-change magnitude + onset density.
Fit: ridge regression. Phase 2 of the curriculum shrinks toward the phase-1 weights instead of toward zero.
"""
import numpy as np

import common as C

TARGETS = ['head', 'hands']
GROUPS = [[C.J['head']], [C.J['l_wrist'], C.J['r_wrist']]]


def smooth(x, n):
    k = np.hanning(2 * n + 1)
    return np.convolve(np.pad(x, n, mode='edge'), k / k.sum(), 'valid')


def raw_energy(motion, mask):
    """[T, 2] log(1 + speed) (unnormalised) and [T, 2] tracked flags."""
    out, ok = [], []
    for grp in GROUPS:
        sp, tk = [], []
        for j in grp:
            t = mask[:, j * 3] > 0
            t = t & np.r_[False, t[:-1]]
            v = np.r_[0, np.linalg.norm(np.diff(motion[:, j * 3: j * 3 + 3], axis=0), axis=1) * C.FPS]
            sp.append(np.where(t, v, np.nan))
            tk.append(t)
        t = np.any(np.stack(tk), 0)
        v = np.nan_to_num(np.nanmean(np.stack(sp), 0) if len(sp) > 1 else sp[0])
        out.append(np.log1p(smooth(np.where(t, v, 0), 3)))
        ok.append(t)
    return np.stack(out, 1), np.stack(ok, 1)


def features(speech, k=8):
    pad = np.pad(speech, ((k, k), (0, 0)), mode='edge')
    win = np.stack([pad[t: t + 2 * k + 1: 2].ravel() for t in range(len(speech))])
    ctx = [smooth(speech[:, 0], n) for n in (7, 15, 30)] + [smooth(speech[:, 4], n) for n in (7, 15, 30)]
    ctx += [smooth(np.abs(speech[:, 3]), 7), smooth(speech[:, 5], 7)]
    return np.concatenate([win, np.stack(ctx, 1)], 1)


def by_source(seqs):
    """{provenance_id: (X, Y z-scored per source, tracked, weight per frame, raw median energy)}"""
    groups = {}
    for s in seqs:
        e, ok = raw_energy(s['motion'], s['mask'])
        groups.setdefault(s['provenance_id'], []).append((features(s['speech']), e, ok, np.full(len(e), float(s.get('weight', 1)))))
    out = {}
    for pid, parts in groups.items():
        X, E, O, W = (np.concatenate(v) for v in zip(*parts))
        mu = np.array([E[O[:, i], i].mean() if O[:, i].sum() > 2 else 0 for i in range(2)])
        sd = np.array([E[O[:, i], i].std() + 1e-6 if O[:, i].sum() > 2 else 1 for i in range(2)])
        out[pid] = (X, (E - mu) / sd, O, W, mu)
    return out


class Ridge:
    def __init__(self, lam, prior=None):
        self.lam, self.prior = lam, prior

    def fit(self, X, Y, O, W, norm=None):
        self.mu, self.sd = norm if norm else (X.mean(0), X.std(0) + 1e-6)
        Xn = np.c_[(X - self.mu) / self.sd, np.ones(len(X))]
        P = self.prior if self.prior is not None else np.zeros((Xn.shape[1], Y.shape[1]))
        self.W = np.zeros_like(P)
        reg = self.lam * np.eye(Xn.shape[1])
        reg[-1, -1] = 1e-6  # don't shrink the intercept
        for i in range(Y.shape[1]):  # each target uses only its tracked frames
            w = W * O[:, i]
            A = Xn.T @ (Xn * w[:, None]) + reg
            self.W[:, i] = np.linalg.solve(A, Xn.T @ (w * Y[:, i]) + reg @ P[:, i])
        return self

    def predict(self, X):
        return np.c_[(X - self.mu) / self.sd, np.ones(len(X))] @ self.W


def corr(p, t):
    return float(np.corrcoef(p, t)[0, 1]) if len(p) > 2 and p.std() > 0 and t.std() > 0 else float('nan')


def cross_validate(groups, lam, folds=5, prior=None, norm=None, seed=0):
    """Leave-sources-out CV. r per target, and a control with the same speech misaligned in time (chance level)."""
    rng = np.random.default_rng(seed)
    ids = sorted(groups)
    folds = min(folds, len(ids))
    P, T, Pc, O = [], [], [], []
    for f in range(folds):
        test = set(ids[f::folds])
        tr = [groups[i] for i in ids if i not in test]
        if not tr:
            continue
        m = Ridge(lam, prior).fit(*(np.concatenate(v) for v in list(zip(*tr))[:4]), norm=norm)
        for i in test:
            X, Y, Ok = groups[i][:3]
            P.append(m.predict(X))
            Pc.append(m.predict(np.roll(X, int(rng.integers(len(X) // 4, max(len(X) // 4 + 1, 3 * len(X) // 4))), axis=0)))
            T.append(Y)
            O.append(Ok)
    P, T, Pc, O = map(np.concatenate, (P, T, Pc, O))
    return {n: {'r': corr(P[O[:, i], i], T[O[:, i], i]), 'control_r': corr(Pc[O[:, i], i], T[O[:, i], i]), 'frames': int(O[:, i].sum())}
            for i, n in enumerate(TARGETS)}
