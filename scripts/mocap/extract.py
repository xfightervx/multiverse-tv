"""
Motion capture from ordinary video, for the narrator's vector skeleton.
  .venv/bin/python scripts/mocap/extract.py <video> <out-dir> [--fps 15] [--start 0] [--end 0]

Runs MediaPipe (free, local) on every frame:
  - pose:  33 body joints in metric 3D "world" coordinates (hip-centred), plus visibility
  - hands: 21 joints per hand in 3D (wrist-relative world coordinates), with handedness
  - face:  52 blendshape weights (brow raise, blink, jaw open, smile, ...) and the head pose matrix
and writes <out-dir>/motion.json plus <out-dir>/audio.wav (22050 Hz mono) for the audio→motion model.
Frames are streamed from ffmpeg as raw RGB, so the only Python deps are mediapipe and numpy.
"""
import json
import os
import subprocess
import sys

import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision

MODELS = os.path.join(os.path.dirname(__file__), '..', '..', '.cache', 'mocap', 'models')


def arg(name, default):
    if name in sys.argv:
        return type(default)(sys.argv[sys.argv.index(name) + 1])
    return default


def main():
    video, out = sys.argv[1], sys.argv[2]
    fps = arg('--fps', 15.0)
    start = arg('--start', 0.0)
    end = arg('--end', 0.0)
    width = 640
    os.makedirs(out, exist_ok=True)
    probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', video]))
    w0, h0 = probe['streams'][0]['width'], probe['streams'][0]['height']
    height = int(round(h0 * width / w0 / 2) * 2)
    trim = (['-ss', str(start)] if start else []) + (['-to', str(end)] if end else [])

    subprocess.run(['ffmpeg', '-v', 'error', '-y', *trim, '-i', video, '-vn', '-ac', '1', '-ar', '22050', os.path.join(out, 'audio.wav')], check=True)
    proc = subprocess.Popen(['ffmpeg', '-v', 'error', *trim, '-i', video, '-vf', f'fps={fps},scale={width}:{height}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)

    VM = vision.RunningMode.VIDEO
    pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=os.path.join(MODELS, 'pose_landmarker_full.task')), running_mode=VM, num_poses=1))
    hands = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(base_options=BaseOptions(model_asset_path=os.path.join(MODELS, 'hand_landmarker.task')), running_mode=VM, num_hands=2))
    face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=os.path.join(MODELS, 'face_landmarker.task')), running_mode=VM, output_face_blendshapes=True, output_facial_transformation_matrixes=True, num_faces=1))

    frames = []
    n = 0
    size = width * height * 3
    while True:
        buf = proc.stdout.read(size)
        if len(buf) < size:
            break
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.frombuffer(buf, np.uint8).reshape(height, width, 3))
        ts = int(n * 1000 / fps)
        fr = {'t': round(n / fps, 4)}
        pr = pose.detect_for_video(img, ts)
        if pr.pose_world_landmarks:
            fr['pose'] = [[round(l.x, 4), round(l.y, 4), round(l.z, 4), round(l.visibility or 0, 3)] for l in pr.pose_world_landmarks[0]]
            fr['pose2d'] = [[round(l.x, 4), round(l.y, 4)] for l in pr.pose_landmarks[0]]
        hr = hands.detect_for_video(img, ts)
        for lm, lm2, hd in zip(hr.hand_world_landmarks, hr.hand_landmarks, hr.handedness):
            # handedness is already the person's own side for ordinary (unmirrored) footage
            # (checked: with the flip, the 'left' hand sat on the image's left in 49/49 frames)
            side = 'left' if hd[0].category_name == 'Left' else 'right'
            fr[f'hand_{side}'] = [[round(l.x, 4), round(l.y, 4), round(l.z, 4)] for l in lm]
            # where the hand is in the image (wrist), so arms can be solved even when the body model loses them
            fr[f'hand_{side}2d'] = [round(lm2[0].x, 4), round(lm2[0].y, 4)]
        fres = face.detect_for_video(img, ts)
        if fres.face_blendshapes:
            fr['face'] = {b.category_name: round(b.score, 3) for b in fres.face_blendshapes[0] if b.score > 0.02}
        if fres.facial_transformation_matrixes:
            # 4x4 head pose (rotation + translation in cm) relative to the camera
            fr['head'] = [round(float(v), 4) for v in np.array(fres.facial_transformation_matrixes[0]).reshape(-1)[:12]]
        frames.append(fr)
        n += 1
        if n % 150 == 0:
            print(f'{n} frames', file=sys.stderr)
    proc.wait()
    with open(os.path.join(out, 'motion.json'), 'w') as f:
        json.dump({'source': os.path.basename(video), 'fps': fps, 'size': [width, height], 'frames': frames}, f)
    found = sum(1 for f in frames if 'pose' in f)
    print(f'{n} frames, pose in {found}, hands L/R in {sum("hand_left" in f for f in frames)}/{sum("hand_right" in f for f in frames)}, face in {sum("face" in f for f in frames)}')


if __name__ == '__main__':
    main()
