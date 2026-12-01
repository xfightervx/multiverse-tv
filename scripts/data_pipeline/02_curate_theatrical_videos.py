"""
Stage 2 — theatrical monologue curation + pose extraction (CC0 / PD / CC BY videos, e.g. Wikimedia Commons).
  .venv/bin/python scripts/data_pipeline/02_curate_theatrical_videos.py [videos...] [--manifest <jsonl>] [--out data/theatrical]
        [--min-speed 2.0] [--min-var 0.2] [--window 4] [--max-multi 0.1] [--max-empty 0.5]

Videos = the CLI paths, or every manifest entry with "stage": "theatrical". Per clip:
  1. Provenance gate: no valid manifest entry (source_url, creator_name, license_type, retrieval_date, modifications_made,
     allowlisted license) → the clip is aborted before anything is extracted. Passing clips are credited in NOTICE.md.
  2. Single speaker: sampled frames run MediaPipe pose/face with up to 2 people; clips where a second person shows up in more
     than --max-multi of the frames, or nobody in more than --max-empty of them, are rejected.
  3. Pose extraction: scripts/mocap/extract.py (MediaPipe Tasks, Apache 2.0) → upper body, hands, face/head.
  4. Theatricality: sliding windows keep only spans where the mean speed of head + wrists (shoulder widths / s) ≥ --min-speed
     and their positional variance ≥ --min-var. Kept windows are merged into segments.
Output: data/theatrical/<id>-s<k>.npz + index.jsonl; raw captures in .cache/data_pipeline/<id>/.
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np

import common as C

EXTRACT = os.path.join(C.ROOT, 'scripts', 'mocap', 'extract.py')
MODELS = os.path.join(C.ROOT, '.cache', 'mocap', 'models')
CACHE = os.path.join(C.ROOT, '.cache', 'data_pipeline')
MOVERS = [C.J['head'], C.J['l_wrist'], C.J['r_wrist']]


def speaker_counts(video, every=2.0, width=640):
    """(frames sampled, frames with 2+ people, frames with nobody), from pose + face detection with num_poses/num_faces = 2."""
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', video]))
    w0, h0 = probe['streams'][0]['width'], probe['streams'][0]['height']
    height = int(round(h0 * width / w0 / 2) * 2)
    proc = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', video, '-vf', f'fps={1 / every},scale={width}:{height}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    IM = vision.RunningMode.IMAGE
    pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=os.path.join(MODELS, 'pose_landmarker_full.task')), running_mode=IM, num_poses=2))
    face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=os.path.join(MODELS, 'face_landmarker.task')), running_mode=IM, num_faces=2))
    n = multi = none = 0
    size = width * height * 3
    while True:
        buf = proc.stdout.read(size)
        if len(buf) < size:
            break
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.frombuffer(buf, np.uint8).reshape(height, width, 3))
        people = max(len(pose.detect(img).pose_landmarks), len(face.detect(img).face_landmarks))
        n += 1
        multi += people >= 2
        none += people == 0
    proc.wait()
    return n, multi, none


def theatrical_segments(motion, mask, window, min_speed, min_var):
    """Frame ranges [(a, b)] whose head/wrist motion clears both thresholds, plus every window's (speed, var) for tuning."""
    n = len(C.JOINTS) * 3
    pts = motion[:, :n].reshape(len(motion), len(C.JOINTS), 3)[:, MOVERS]
    tracked = mask[:, :n].reshape(len(motion), len(C.JOINTS), 3)[:, MOVERS].min(2) > 0  # [T, head/l_wrist/r_wrist]
    ok = tracked[:, 0] & tracked[:, 1:].any(1)  # head + at least one hand (one-handed gesturers count)
    step = np.r_[np.zeros((1, len(MOVERS))), np.linalg.norm(np.diff(pts, axis=0), axis=2) * C.FPS]
    step[~(tracked & np.r_[[tracked[0]], tracked[:-1]])] = np.nan
    speed = np.nan_to_num(np.nanmean(np.where(np.isnan(step).all(1, keepdims=True), 0, step), 1))
    spread = np.where(tracked[..., None], pts, np.nan)
    w, hop = int(window * C.FPS), int(C.FPS)
    keep = np.zeros(len(motion), bool)
    scores = []
    for a in range(0, max(1, len(motion) - w + 1), hop):
        b = a + w
        if ok[a:b].mean() < 0.8:
            continue
        s, v = float(speed[a:b][ok[a:b]].mean()), float(np.nanmean(np.nanvar(spread[a:b][ok[a:b]], axis=0).sum(-1)))
        scores.append((s, v))
        if s >= min_speed and v >= min_var:
            keep[a:b] = True
    edges = np.flatnonzero(np.diff(np.r_[0, keep.astype(int), 0]))
    return list(zip(edges[::2], edges[1::2])), scores


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('videos', nargs='*')
    ap.add_argument('--manifest', default=C.MANIFEST)
    ap.add_argument('--out', default=os.path.join(C.ROOT, 'data', 'theatrical'))
    ap.add_argument('--min-speed', type=float, default=2.0, help='shoulder widths / s; calm NASA experts: window median ≈ 1.5')
    ap.add_argument('--min-var', type=float, default=0.2, help='calm NASA experts: window median ≈ 0.1–0.4')
    ap.add_argument('--window', type=float, default=4.0)
    ap.add_argument('--max-multi', type=float, default=0.1)
    ap.add_argument('--max-empty', type=float, default=0.5, help='reject clips with nobody in more than this share of sampled frames')
    ap.add_argument('--fps', type=float, default=C.FPS)
    a = ap.parse_args()

    entries = C.load_manifest(a.manifest)
    if a.videos:
        jobs = [(v, C.find_entry(entries, v)) for v in a.videos]
    else:
        jobs = [(C.resolve(e.get('local_path', '')), e) for e in entries if e.get('stage') == 'theatrical']
    if not jobs:
        sys.exit(f'no videos given and no "stage": "theatrical" entries in {a.manifest}')

    rows, report = [], []
    for video, e in jobs:
        name = os.path.basename(video)
        # 1. provenance gate — before any processing
        if e is None:
            print(f'ABORT {name}: no entry in {a.manifest} with this local_path')
            report.append((name, 'no provenance'))
            continue
        try:
            C.gate(e)
        except C.ProvenanceError as err:
            print(f'ABORT {name}: provenance gate: {err}')
            report.append((name, f'gate: {err}'))
            continue
        if not os.path.exists(video):
            print(f'ABORT {name}: file not found')
            report.append((name, 'missing file'))
            continue
        eid = e['id']
        # 2. single-speaker framing
        n, multi, none = speaker_counts(video)
        if n == 0 or multi / n > a.max_multi or none / n > a.max_empty:
            print(f'REJECT {eid}: framing ({multi}/{n} frames with 2+ people, {none}/{n} with nobody)')
            report.append((eid, 'not single-speaker'))
            continue
        # 3. pose extraction
        cap = os.path.join(CACHE, eid)
        if not os.path.exists(os.path.join(cap, 'motion.json')):
            subprocess.run([sys.executable, EXTRACT, video, cap, '--fps', str(a.fps)], check=True)
        feats, fps = C.from_capture(cap)
        motion, mask = C.fill_gaps(C.resample(feats, fps))
        speech = C.speech_features(os.path.join(cap, 'audio.wav'), len(motion))
        # 4. keep only high-amplitude theatrical spans
        segs, scores = theatrical_segments(motion, mask, a.window, a.min_speed, a.min_var)
        if scores:
            sp = np.array(scores)
            print(f'  {eid}: window speed p50 {np.median(sp[:, 0]):.2f} p90 {np.percentile(sp[:, 0], 90):.2f}, '
                  f'var p50 {np.median(sp[:, 1]):.3f} p90 {np.percentile(sp[:, 1], 90):.3f}')
        kept = 0
        for k, (s, t) in enumerate(segs):
            rows.append(C.save_sequence(a.out, f'{eid}-s{k}', motion[s:t], mask[s:t], speech[s:t],
                                        {'provenance_id': eid, 'weight': 1, 'stage': 'theatrical', 'start': round(s / C.FPS, 2)}))
            kept += t - s
        if segs:
            C.append_notice(e)  # credited once it contributes data
        print(f'ok    {eid}: kept {kept / C.FPS:.1f} of {len(motion) / C.FPS:.1f} s in {len(segs)} segments')
        report.append((eid, f'kept {kept / C.FPS:.1f} s'))

    if rows:
        old = []
        idx = os.path.join(a.out, 'index.jsonl')
        if os.path.exists(idx):
            done = {r['provenance_id'] for r in rows}
            old = [r for r in map(json.loads, open(idx)) if r['provenance_id'] not in done]
        C.write_index(a.out, old + rows)
    print('\n'.join(f'{k}: {v}' for k, v in report))


if __name__ == '__main__':
    main()
