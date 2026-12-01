#!/usr/bin/env bash
# Multiverse TV installer: system tools, npm + Python dependencies, and every model the project fetches.
#
#   ./install.sh                  core: Node deps, Python mocap venv, MediaPipe models, trained motion model
#   ./install.sh --with-tts       + the narrator voice stack (Qwen3-TTS + PyTorch, Python 3.12; several GB)
#   ./install.sh --with-mocap     + the public-domain NASA "We Asked a NASA Expert" motion library (download + capture)
#   ./install.sh --all            everything
#
# Safe to re-run: every step skips what is already in place.
set -euo pipefail

REPO="xfightervx/multiverse-tv"
MODELS_TAG="models-v1"
MODELS_ASSET="narrator-models.tar.gz"
MEDIAPIPE="https://storage.googleapis.com/mediapipe-models"

WITH_TTS=0; WITH_MOCAP=0
for a in "$@"; do
  case "$a" in
    --with-tts) WITH_TTS=1 ;;
    --with-mocap) WITH_MOCAP=1 ;;
    --all) WITH_TTS=1; WITH_MOCAP=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "unknown option: $a (see --help)"; exit 1 ;;
  esac
done

cd "$(dirname "$0")"
say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }
OS="$(uname -s)"

pkg_install() { # pkg_install <brew-name> <apt-name>
  if [ "$OS" = Darwin ]; then
    have brew || { warn "Homebrew is missing: install it from https://brew.sh, then re-run"; exit 1; }
    brew install "$1"
  elif have apt-get; then
    sudo apt-get update -qq && sudo apt-get install -y "$2"
  else
    warn "please install $1 with your package manager, then re-run"; exit 1
  fi
}

# ---------------------------------------------------------------- system tools
say "system tools"
if ! have node || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  say "installing Node.js (>= 20)"; pkg_install node nodejs
fi
have ffmpeg || { say "installing ffmpeg"; pkg_install ffmpeg ffmpeg; }
have python3 || { say "installing Python 3"; pkg_install python@3.12 python3; }
if [ "$WITH_TTS" = 1 ] && ! have uv; then say "installing uv (Python 3.12 venv for the TTS stack)"; pkg_install uv pipx; fi
if [ "$OS" = Darwin ] && [ ! -d "/Applications/Google Chrome.app" ]; then
  warn "Google Chrome not found in /Applications: video/frame rendering (scripts/lib/frames.ts) drives headless Chrome"
fi

# ---------------------------------------------------------------- npm
say "npm dependencies"
npm ci --no-audit --no-fund

# ---------------------------------------------------------------- Python: motion capture + data pipeline
say "Python venv for motion capture (.venv)"
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -m pip install -q --upgrade pip
.venv/bin/python -m pip install -q -r requirements/mocap.txt

# ---------------------------------------------------------------- models
say "MediaPipe landmark models (Apache-2.0, Google)"
mkdir -p .cache/mocap/models
for m in pose_landmarker/pose_landmarker_full hand_landmarker/hand_landmarker face_landmarker/face_landmarker; do
  f=".cache/mocap/models/$(basename "$m").task"
  [ -s "$f" ] || curl -fL --retry 3 -o "$f" "$MEDIAPIPE/$m/float16/latest/$(basename "$m").task"
done

say "trained speech→motion model ($REPO release $MODELS_TAG)"
if [ ! -d data/models/energy-v1 ]; then
  mkdir -p data
  tmp="$(mktemp -d)"
  curl -fL --retry 3 -o "$tmp/$MODELS_ASSET" "https://github.com/$REPO/releases/download/$MODELS_TAG/$MODELS_ASSET"
  tar -xzf "$tmp/$MODELS_ASSET" -C data
  rm -rf "$tmp"
fi

# ---------------------------------------------------------------- optional: narrator voice (TTS)
if [ "$WITH_TTS" = 1 ]; then
  say "TTS venv (.venv-tts, Python 3.12): Qwen3-TTS + faster-whisper (large download)"
  [ -x .venv-tts/bin/python ] || uv venv --python 3.12 .venv-tts
  uv pip install --python .venv-tts/bin/python -r requirements/tts.txt
  echo "   Qwen3-TTS and Whisper weights download from Hugging Face on first use."
fi

# ---------------------------------------------------------------- optional: motion library
if [ "$WITH_MOCAP" = 1 ]; then
  say "NASA motion library (public domain): download + capture (takes a while)"
  python3 -I scripts/mocap/nasa_series.py "We Asked a NASA Expert" --download .cache/mocap/src/nasa-expert --size mobile
  for f in .cache/mocap/src/nasa-expert/*.mp4; do
    n="$(basename "$f" .mp4)"
    [ -f ".cache/mocap/nasa-expert/$n/motion.json" ] || .venv/bin/python scripts/mocap/extract.py "$f" ".cache/mocap/nasa-expert/$n" --fps 15
  done
fi

# ---------------------------------------------------------------- local config
[ -f .env ] || { cp .env.example .env; say "created .env from .env.example (add a Gemini key only if you use the LLM writer)"; }

say "done. Try:"
cat <<'EOF'
   npx tsx scripts/keyart.ts preview        # render the narrator key art → director/reviews/keyart/preview.png
   npx tsx scripts/keyart-rig.ts            # rig check: rest pose must be pixel-identical to the key art
   npm run dev                              # then open http://localhost:5173/annotate.html to pin notes
EOF
