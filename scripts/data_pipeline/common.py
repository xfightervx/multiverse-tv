"""
Shared pieces of the speech-to-gesture data pipeline (see "Commercial Speech-to-Gesture Data & Licensing Rules" in CLAUDE.md):
  - the provenance gate: every source needs a valid, commercially licensed entry in data/provenance_manifest.jsonl
  - NOTICE.md credits, appended automatically for every source that passes the gate
  - the target skeleton: 9 upper-body joints (+ head angles + hand openness), y up, x = person's left, z forward,
    centred on the neck and scaled by shoulder width, so BVH mocap and MediaPipe captures land in one format
  - speech features per frame (loudness, pitch, voicing, onsets), computed the same way for every source
"""
import datetime
import json
import os
import re
import subprocess
import warnings

import numpy as np

# NumPy 2.0 on macOS Accelerate raises spurious FP warnings from matmul (results checked finite); silence only those
warnings.filterwarnings('ignore', message='.*encountered in matmul', category=RuntimeWarning)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MANIFEST = os.path.join(ROOT, 'data', 'provenance_manifest.jsonl')
NOTICE = os.environ.get('PIPELINE_NOTICE', os.path.join(ROOT, 'NOTICE.md'))  # override for dry runs
FPS = 15.0  # every sequence is resampled to the capture rate of scripts/mocap/extract.py

# ---------- licensing ----------

# Commercial allowlist. 'PD' = public domain, including US federal works (NASA etc.), which are not CC0 but carry no restrictions.
ALLOWED_LICENSES = {'CC0', 'PD', 'CC-BY-4.0', 'CC-BY-3.0'}
_LICENSE_ALIASES = {
    'CC0-1.0': 'CC0', 'CC0 1.0': 'CC0', 'PUBLIC-DOMAIN': 'PD', 'PDM': 'PD', 'PD-USGOV': 'PD', 'PD-US-GOV': 'PD',
    'CC-BY-4': 'CC-BY-4.0', 'CC-BY-3': 'CC-BY-3.0',
}
# Non-commercial datasets that must never be ingested (matched on the entry's `dataset` field and on source URLs).
BANNED_DATASETS = {'beat', 'beat2', 'zeroeggs', 'seamless interaction', 'seamless_interaction', 'talkvid', 'tango', 'motion-x', 'motionx'}
BANNED_URL_PARTS = ('pantomatrix', 'zeroeggs', 'seamless_interaction', 'seamlessinteraction', 'talkvid', 'motion-x')
REQUIRED_FIELDS = ('id', 'source_url', 'creator_name', 'license_type', 'retrieval_date', 'modifications_made')


class ProvenanceError(Exception):
    pass


def normalise_license(s):
    s = re.sub(r'[\s_]+', '-', str(s).strip().upper())
    return _LICENSE_ALIASES.get(s, s)


def gate(entry):
    """Raise ProvenanceError unless the entry is complete, allowlisted and not a banned dataset. Returns the entry."""
    missing = [k for k in REQUIRED_FIELDS if not str(entry.get(k, '')).strip()]
    if missing:
        raise ProvenanceError(f'missing {", ".join(missing)}')
    lic = normalise_license(entry['license_type'])
    if '-NC' in lic or '-ND' in lic:
        raise ProvenanceError(f'{entry["license_type"]}: NC/ND licenses are never allowed (no commercial use / no modifications)')
    if lic not in ALLOWED_LICENSES:
        raise ProvenanceError(f'license {entry["license_type"]!r} is not on the allowlist {sorted(ALLOWED_LICENSES)}')
    if str(entry.get('dataset', '')).strip().lower() in BANNED_DATASETS:
        raise ProvenanceError(f'dataset {entry["dataset"]!r} is banned (non-commercial)')
    url = entry['source_url'].lower()
    if any(p in url for p in BANNED_URL_PARTS):
        raise ProvenanceError(f'{entry["source_url"]} belongs to a banned non-commercial dataset')
    if 'smpl' in str(entry.get('body_model', '')).lower():
        raise ProvenanceError('SMPL/SMPL-X body models need a separate commercial license; use open skeletons/keypoints')
    try:
        datetime.date.fromisoformat(str(entry['retrieval_date'])[:10])
    except ValueError:
        raise ProvenanceError(f'retrieval_date {entry["retrieval_date"]!r} is not an ISO date')
    return entry


def load_manifest(path=MANIFEST):
    entries = []
    if not os.path.exists(path):
        return entries
    with open(path) as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if not line or line.startswith('//'):
                continue
            try:
                entries.append(json.loads(line))
            except json.JSONDecodeError as e:
                raise SystemExit(f'{path}:{n}: invalid JSON ({e})')
    return entries


def find_entry(entries, local_path):
    """The manifest entry whose local_path is this file (paths compared relative to the repo root)."""
    want = os.path.realpath(local_path)
    for e in entries:
        p = e.get('local_path')
        if p and os.path.realpath(p if os.path.isabs(p) else os.path.join(ROOT, p)) == want:
            return e
    return None


def resolve(path):
    return path if os.path.isabs(path) else os.path.join(ROOT, path)


def append_notice(entry, path=NOTICE):
    """Add the source's credit line to NOTICE.md once (keyed by its manifest id)."""
    tag = f'<!-- prov:{entry["id"]} -->'
    text = open(path).read() if os.path.exists(path) else ''
    if tag in text:
        return False
    title = entry.get('title') or entry['id']
    line = (f'- {tag} "{title}" by {entry["creator_name"]} — {normalise_license(entry["license_type"])} — '
            f'{entry["source_url"]} (retrieved {entry["retrieval_date"]}). Modifications: {entry["modifications_made"]}\n')
    with open(path, 'a') as f:
        f.write(('' if text.endswith('\n') or not text else '\n') + line)
    return True


# ---------- target skeleton ----------

JOINTS = ['head', 'neck', 'l_shoulder', 'l_elbow', 'l_wrist', 'r_shoulder', 'r_elbow', 'r_wrist', 'pelvis']
EXTRA = ['head_yaw', 'head_pitch', 'head_roll', 'l_hand_open', 'r_hand_open']
DIM = len(JOINTS) * 3 + len(EXTRA)
J = {n: i for i, n in enumerate(JOINTS)}


def canonicalise(pos):
    """pos [T, 9, 3] (y up, NaN where missing) → centred on the neck, scaled by shoulder width, turned so x = person's left."""
    neck = pos[:, J['neck']]
    pos = pos - neck[:, None]
    sh = pos[:, J['l_shoulder']] - pos[:, J['r_shoulder']]
    width = np.nanmedian(np.linalg.norm(sh, axis=1))
    ang = np.arctan2(np.nanmean(sh[:, 2]), np.nanmean(sh[:, 0]))
    c, s = np.cos(ang), np.sin(ang)
    x, z = pos[..., 0].copy(), pos[..., 2].copy()
    pos[..., 0], pos[..., 2] = x * c + z * s, -x * s + z * c
    return pos / (width if width > 1e-6 else 1.0)


def fill_gaps(x):
    """Linear interpolation over time per column; returns (filled, mask) with mask 0 where the value was missing."""
    x = x.copy()
    mask = (~np.isnan(x)).astype(np.float32)
    t = np.arange(len(x))
    for d in range(x.shape[1]):
        ok = mask[:, d] > 0
        x[:, d] = np.interp(t, t[ok], x[ok, d]) if ok.any() else 0.0
    return x.astype(np.float32), mask


def tracked_runs(mask, min_frames, gap=int(FPS // 2)):
    """Frame ranges [(a, b)] where the neck is tracked, bridging dropouts up to `gap` frames, at least min_frames long."""
    on = mask[:, J['neck'] * 3] > 0
    idx = np.flatnonzero(on)
    if not len(idx):
        return []
    breaks = np.flatnonzero(np.diff(idx) > gap)
    starts, ends = np.r_[idx[0], idx[breaks + 1]], np.r_[idx[breaks], idx[-1]] + 1
    return [(int(a), int(b)) for a, b in zip(starts, ends) if b - a >= min_frames]


def resample(x, src_fps, dst_fps=FPS):
    n = int(len(x) * dst_fps / src_fps)
    ts, td = np.arange(len(x)) / src_fps, np.arange(n) / dst_fps
    return np.stack([np.interp(td, ts, x[:, d]) for d in range(x.shape[1])], 1) if n else x[:0]


def _head_angles(m):
    r = np.array(m, float).reshape(3, 4)[:, :3]
    return [np.arctan2(r[0, 2], r[2, 2]), np.arcsin(np.clip(-r[1, 2], -1, 1)), np.arctan2(r[1, 0], r[1, 1])]


def _hand_open(h):
    h = np.array(h, float)
    palm = np.linalg.norm(h[9] - h[0])
    return float(np.mean([np.linalg.norm(h[i] - h[0]) for i in (8, 12, 16, 20)]) / palm) if palm > 1e-6 else np.nan


def from_capture(capture_dir, min_vis=0.5):
    """motion.json from scripts/mocap/extract.py (MediaPipe) → (features [T, DIM] at FPS with NaN gaps, src fps)."""
    with open(os.path.join(capture_dir, 'motion.json')) as f:
        cap = json.load(f)
    # MediaPipe world: x image-right, y down, z away from camera (right-handed). Flip y and z → y up, still right-handed.
    mp_idx = {'l_shoulder': 11, 'l_elbow': 13, 'l_wrist': 15, 'r_shoulder': 12, 'r_elbow': 14, 'r_wrist': 16}
    rows = []
    for fr in cap['frames']:
        p = np.full((len(JOINTS), 3), np.nan)
        extra = [np.nan] * len(EXTRA)
        if 'pose' in fr:
            lm = np.array(fr['pose'], float)
            vis = lm[:, 3]
            xyz = lm[:, :3] * [1, -1, -1]

            def pt(*ids):
                return xyz[list(ids)].mean(0) if all(vis[i] >= min_vis for i in ids) else np.full(3, np.nan)
            for n, i in mp_idx.items():
                p[J[n]] = pt(i)
            p[J['head']] = pt(7, 8)  # between the ears ≈ a head joint
            p[J['neck']] = pt(11, 12)
            p[J['pelvis']] = pt(23, 24)
        if 'head' in fr:
            extra[0:3] = _head_angles(fr['head'])
        for k, side in ((3, 'left'), (4, 'right')):
            if f'hand_{side}' in fr:
                extra[k] = _hand_open(fr[f'hand_{side}'])
        rows.append((p, extra))
    if not rows:
        return np.zeros((0, DIM)), cap['fps']
    pos = canonicalise(np.stack([r[0] for r in rows]))
    feats = np.concatenate([pos.reshape(len(rows), -1), np.array([r[1] for r in rows], float)], 1)
    return feats, cap['fps']


# ---------- BVH (open skeletons, e.g. CC0/CC BY mocap) ----------

BVH_NAMES = {
    'head': ['head'], 'neck': ['neck', 'neck1'], 'pelvis': ['hips', 'pelvis', 'hip', 'root'],
    'l_shoulder': ['leftarm', 'leftuparm', 'l_upperarm', 'lshoulder'], 'l_elbow': ['leftforearm', 'leftlowarm', 'leftelbow', 'l_forearm'],
    'l_wrist': ['lefthand', 'leftwrist', 'l_hand'],
    'r_shoulder': ['rightarm', 'rightuparm', 'r_upperarm', 'rshoulder'], 'r_elbow': ['rightforearm', 'rightlowarm', 'rightelbow', 'r_forearm'],
    'r_wrist': ['righthand', 'rightwrist', 'r_hand'],
}


def _rot(axis, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    o, z = np.ones_like(a), np.zeros_like(a)
    m = {'X': [[o, z, z], [z, c, -s], [z, s, c]], 'Y': [[c, z, s], [z, o, z], [-s, z, c]], 'Z': [[c, -s, z], [s, c, z], [z, z, o]]}[axis]
    return np.moveaxis(np.array(m), [0, 1], [-2, -1])


def parse_bvh(path):
    names, parents, offsets, chans = [], [], [], []
    stack, cur = [], None
    with open(path) as f:
        lines = iter(f.read().splitlines())
    for line in lines:
        tok = line.split()
        if not tok:
            continue
        if tok[0] in ('ROOT', 'JOINT'):
            names.append(tok[1].split(':')[-1])
            parents.append(stack[-1] if stack else -1)
            offsets.append([0.0, 0.0, 0.0])
            chans.append([])
            cur = len(names) - 1
        elif tok[0] == 'End':
            cur = None
        elif tok[0] == '{':
            stack.append(cur)
        elif tok[0] == '}':
            stack.pop()
        elif tok[0] == 'OFFSET' and cur is not None:
            offsets[cur] = [float(v) for v in tok[1:4]]
        elif tok[0] == 'CHANNELS' and cur is not None:
            chans[cur] = tok[2:]
        elif tok[0] == 'MOTION':
            break
    n_frames = int(next(lines).split(':')[1])
    frame_time = float(next(lines).split(':')[1])
    data = np.array([[float(v) for v in next(lines).split()] for _ in range(n_frames)])
    return names, parents, np.array(offsets), chans, data, frame_time


def bvh_positions(path):
    """Forward kinematics of a BVH file → (names, positions [T, joints, 3], fps)."""
    names, parents, offsets, chans, data, ft = parse_bvh(path)
    T = len(data)
    pos = np.zeros((T, len(names), 3))
    rot = np.zeros((T, len(names), 3, 3))
    col = 0
    for j in range(len(names)):
        trans = np.tile(offsets[j], (T, 1))
        r = np.tile(np.eye(3), (T, 1, 1))
        for c in chans[j]:
            v = data[:, col]
            col += 1
            if c.endswith('position'):
                trans[:, 'XYZ'.index(c[0])] += v
            else:
                r = r @ _rot(c[0], v)
        p = parents[j]
        if p < 0:
            pos[:, j], rot[:, j] = trans, r
        else:
            pos[:, j] = np.einsum('tij,tj->ti', rot[:, p], trans) + pos[:, p]
            rot[:, j] = rot[:, p] @ r
    return names, pos, 1.0 / ft


def from_bvh(path, joint_map=None):
    """BVH (y up) → (features [T, DIM] with NaN gaps, src fps). Head angles and hand openness are left missing (rigs differ)."""
    names, pos, fps = bvh_positions(path)
    low = [n.lower() for n in names]
    pick = np.full((len(pos), len(JOINTS), 3), np.nan)
    for tj in JOINTS:
        cands = [joint_map[tj]] if joint_map and tj in joint_map else BVH_NAMES[tj]
        idx = next((low.index(c.lower()) for c in cands if c.lower() in low), None)
        if idx is None:
            raise SystemExit(f'{path}: no joint for {tj} (tried {cands}); pass a joint_map in the manifest entry')
        pick[:, J[tj]] = pos[:, idx]
    p = canonicalise(pick)
    return np.concatenate([p.reshape(len(p), -1), np.full((len(p), len(EXTRA)), np.nan)], 1), fps


# ---------- speech ----------

SPEECH = ['loudness', 'd_loudness', 'pitch', 'd_pitch', 'voiced', 'onset']


def speech_features(audio_path, n_frames=None, fps=FPS, sr=16000):
    """Per-frame prosody: loudness (dB below the clip's loud level), its change, speaker-normalised pitch (semitones), its change, voicing, onsets."""
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', audio_path, '-ac', '1', '-ar', str(sr), '-f', 's16le', '-'])
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    T = n_frames if n_frames is not None else int(len(x) / sr * fps)
    win = 1024
    centres = (np.arange(T) / fps * sr).astype(int)
    pad = np.pad(x, (win, max(win, centres[-1] + 2 * win - len(x)) if T else win))  # motion may run past the audio's end
    frames = np.stack([pad[c + win // 2: c + win // 2 + win] for c in centres]) * np.hanning(win)
    rms = np.sqrt(np.mean(frames ** 2, 1)) + 1e-6
    db = 20 * np.log10(rms)
    db = db - np.percentile(db, 95)
    spec = np.abs(np.fft.rfft(frames, 2 * win)) ** 2
    ac = np.fft.irfft(spec)[:, :win]
    ac = ac / (ac[:, :1] + 1e-9)
    lo, hi = sr // 400, sr // 70
    lag = lo + np.argmax(ac[:, lo:hi], 1)
    clarity = ac[np.arange(T), lag]
    voiced = (clarity > 0.45) & (db > np.percentile(db, 20) + 6)
    f0 = sr / lag
    st = np.full(T, np.nan)
    if voiced.any():
        st[voiced] = 12 * np.log2(f0[voiced] / np.median(f0[voiced]))
        t = np.arange(T)
        st = np.interp(t, t[voiced], st[voiced])
    else:
        st[:] = 0
    d_db = np.gradient(db) * fps if T > 1 else np.zeros(T)
    d_st = np.gradient(st) * fps if T > 1 else np.zeros(T)
    onset = np.maximum(d_db, 0) / 60
    return np.stack([db / 30, d_db / 60, st / 6, d_st / 30, voiced.astype(float), onset], 1).astype(np.float32)


# ---------- output ----------

def save_sequence(out_dir, seq_id, motion, mask, speech, meta):
    os.makedirs(out_dir, exist_ok=True)
    np.savez_compressed(os.path.join(out_dir, f'{seq_id}.npz'), motion=motion, mask=mask, speech=speech)
    return dict(meta, id=seq_id, file=f'{seq_id}.npz', frames=int(len(motion)), fps=FPS)


def write_index(out_dir, rows):
    with open(os.path.join(out_dir, 'index.jsonl'), 'w') as f:
        for r in rows:
            f.write(json.dumps(r) + '\n')
