# Multiverse TV: The Night Keeper

**An animated storyteller that reads bedtime stories live.** A hand-designed 2D narrator sits in a lamp-lit reading room and performs any narration you give him: he breathes, blinks, glances at his book, lifts a hand on the stressed words and lip-syncs to the audio. Everything is drawn by code (SVG), driven by speech analysis and a small motion model trained only on public-domain footage, and built on a $0 budget.

<p align="center">
  <img src="docs/images/narrator.png" alt="The Night Keeper in his armchair, holding an open book" width="720">
</p>

<p align="center">
  <img src="docs/images/poses.png" alt="Rest, gesture, blink and glance-down poses of the rig" width="720"><br>
  <sub>The same drawing, posed by the rig: rest · open-hand gesture (the book dips onto the lap) · blink · glancing at the page</sub>
</p>

> **Status:** active prototype. The narrator, rig, motion layer and review tooling work; the live 24/7 stream (stage page, OBS, Twitch) is next. See [Roadmap](#roadmap).

---

## Features

- **Hand-authored key art, animated as a cutout rig.** The narrator is one designed drawing (`src/narrator/keyart/narrator.ts`). Its parts (head, near arm, forearm, book, torso) ride on pivots, and mouths, eyelids, pupils, brows and hands are swapped for matching drawings. A check keeps the rig at rest **pixel-identical** to the key art.
- **Speech-driven performance.** Prosody features (loudness, pitch, voicing, pauses) time gestures to stressed syllables, put in-breaths in the pauses, add blinks and settle-nods, and set head motion texture. Real speakers' motion is matched from captures (`src/skeleton/`).
- **Lip-sync from real audio:** syllable peaks plus formants become visemes (`src/engine/lipsync/`), with seven mouth shapes in the drawing.
- **A 67-joint vector skeleton with a MediaPipe capture pipeline** (`scripts/mocap/extract.py`), retargeting real footage to the narrator.
- **A designed narrator voice** (optional): an original voice made with Qwen3-TTS voice design, not a clone of anyone, plus delivery measured from public-domain LibriVox readings (`scripts/voice/`).
- **A notes page for art direction:** pin notes on the live drawing in any pose, and they are answered with before/after crops (see [Refining the art](#refining-the-art)).
- **Strict data licensing:** motion data comes only from public-domain or commercially licensed sources, with every source logged ([NOTICE.md](NOTICE.md)).

## How it works

```
 story text ──► narrator voice (Qwen3-TTS, optional) ──► narration.wav
                                                            │
                         ┌──────────────────────────────────┤
                         ▼                                  ▼
          speech features + speech→motion model      lip-sync track (visemes)
          (src/skeleton/audio.ts, data/models)        (src/engine/lipsync)
                         │                                  │
                         ▼                                  │
   performance layer: breathing, prosody-timed gestures,    │
   blinks, glances, head texture from real captures         │
   (src/skeleton/narrate.ts)                                │
                         │                                  │
                         ▼                                  ▼
          cutout rig over the hand-drawn key art (keyArtRig) ──► SVG frames ──► MP4 / live stage
                         (src/narrator/keyart/narrator.ts)
```

## Quick start

Requirements: macOS or Linux, Node.js ≥ 20, Python 3.9+, ffmpeg and Google Chrome (headless rendering). The installer fetches or installs what's missing.

```bash
git clone https://github.com/xfightervx/multiverse-tv.git
cd multiverse-tv
./install.sh            # npm + Python deps, MediaPipe models, the trained speech→motion model
# ./install.sh --all    # + the narrator voice stack (Qwen3-TTS, several GB) and the NASA motion library
```

Then:

```bash
npx tsx scripts/keyart.ts preview      # render the key art → director/reviews/keyart/preview.png
npx tsx scripts/keyart-rig.ts          # rig check (rest pose == key art) + a pose sheet
npm run dev                            # open http://localhost:5173/annotate.html
```

Render the narrator performing a narration (needs the motion library from `./install.sh --with-mocap`):

```bash
npx tsx scripts/keyart-video.ts .cache/mocap/nasa-expert path/to/narration.wav my-take
# → director/videos/my-take.mp4
```

## Refining the art

Open **http://localhost:5173/annotate.html** while `npm run dev` is running. Click the drawing to drop a pin, or shift-drag to mark an area, and type what should change. A dropdown switches the rig state (blink, each mouth, gestures, glances), so notes can target any pose. Notes are saved to `director/reviews/keyart/notes.json`.

<p align="center"><img src="docs/images/annotate.png" alt="The annotation page: pins on the drawing, notes beside it" width="720"></p>

The repo ships a [Claude Code](https://claude.com/claude-code) skill, `/narrator-notes` (`.claude/skills/narrator-notes/`), that works through open notes. For each one it renders before/after crops, edits the drawing, re-checks the rig and answers the note on the page. Without it, use the CLI:

```bash
npx tsx scripts/notes.ts list            # open notes
npx tsx scripts/notes.ts crop 3 4        # 3× crops of each spot, in the pose it was pinned on
npx tsx scripts/notes.ts done 3 "what changed"
```

## Project layout

```
src/
  narrator/keyart/   the narrator: key-art drawing + cutout rig (keyArt, keyArtRig)
  narrator/room.ts   the night reading room
  skeleton/          vector skeleton, audio features, motion matching, performance layer
  engine/lipsync/    audio → syllables → visemes (runs in Node and the browser)
  annotate/          the notes page (annotate.html)
  lab/               lip-sync lab (index.html: record your mic, watch the mouth)
  director/wav.ts    WAV reader
scripts/
  keyart*.ts         render key art, rig check, review packets, video
  notes.ts           work the pinned notes
  skeleton/          skeleton drive / eval / debug video / gesture-timing check
  mocap/             MediaPipe capture (extract.py) + NASA series downloader
  voice/             narrator voice design, prosody, story voicing (TTS venv)
  data_pipeline/     provenance-gated dataset prep + speech→motion training
  story-narration.ts story JSON → narration
  lib/               headless-Chrome frame renderer, capture library loader
director/narrator/   narrator voice (reference takes) and stories
data/                provenance manifest (models are fetched by install.sh)
drafts/              earlier ideas kept for reference, not built (see drafts/README.md)
docs/images/         README images
```

## Commands

| Command | What it does |
|---|---|
| `./install.sh [--with-tts] [--with-mocap] [--all]` | install dependencies and models |
| `npm run dev` | Vite dev server: notes page `/annotate.html`, lip-sync lab `/` |
| `npx tsc --noEmit` | typecheck |
| `npx tsx scripts/keyart.ts <name>` | render the key art still |
| `npx tsx scripts/keyart-rig.ts` | rig replication check + pose sheet |
| `npx tsx scripts/keyart-packet.ts <round>` | review packet: full frame, 3× face/hands crops with a coordinate grid |
| `npx tsx scripts/keyart-video.ts <captures> <wav> <name>` | animated narrator video with audio |
| `npx tsx scripts/notes.ts list \| crop \| done` | work the pinned art notes |
| `.venv/bin/python scripts/mocap/extract.py <video> <out>` | capture body, hands and face from a video |
| `npx tsx scripts/skeleton/eval.ts <captures>` | audio→motion hold-out check |
| `npm run check:lipsync` | lip-sync syllable accuracy (bring your own sample WAVs) |

## Data and licensing

- **Motion data** comes only from public-domain or commercially licensed sources: NASA's "We Asked a NASA Expert" series and White House weekly addresses, all US federal works. Non-commercial or no-derivatives datasets (BEAT, TED and so on) are never used. Every source is logged in `data/provenance_manifest.jsonl` and credited in [NOTICE.md](NOTICE.md).
- **Source media is not redistributed.** NASA, Commons and LibriVox downloads stay in the git-ignored `.cache/`; `install.sh --with-mocap` fetches them again.
- **The narrator, room and voice are original.** Reference characters were used only to measure proportions and never copied, and they are not in this repo.
- **Tools:** MediaPipe (Apache-2.0), Qwen3-TTS (Apache-2.0), faster-whisper (MIT).
- **License:** see [License](#license) below.

## Roadmap

- [x] Hand-authored narrator key art + cutout rig (rest pose pixel-identical)
- [x] Speech-driven performance layer, lip-sync, MediaPipe capture, speech→motion model
- [x] Designed narrator voice and story voicing
- [x] Notes page + review loop tooling
- [ ] Mood variants of the narrator, chosen by the story's feeling
- [ ] Live stage page fed over WebSocket, OBS capture, fallback bumpers ("never dead air")
- [ ] Twitch chat and Channel Points integration; moderation pass on generated text
- [ ] Linux and Windows rendering paths (frame rendering currently expects Chrome at the macOS path)

## History

The project started as **Multiverse TV**, an absurd AI-generated "cable channel" where Twitch chat picked channel numbers. That code (scene engine, bone rig, storyboard writer, clip player) is archived in [`drafts/cable-tv/`](drafts/cable-tv/). The pivot to a calm sleep-story narrator, and how the narrator's look was iterated, is recorded in [`CLAUDE.md`](CLAUDE.md).

## License

- **Code and trained models:** [Apache License 2.0](LICENSE). Use, modify and build on the rig, the lip-sync, the skeleton, the tooling and the models, including commercially. Keep the `NOTICE.md` file and its credits.
- **The Night Keeper character, his voice and stories:** all rights reserved, see [LICENSE-CHARACTER.md](LICENSE-CHARACTER.md). This covers the narrator artwork in `src/narrator/keyart/` and its renders, `director/narrator/voice/`, `director/narrator/stories/` and the name. You can run and study them here, but not reuse them in your own work without permission. To build on the engine, bring your own character.

## Contributing

Issues and pull requests are welcome. Before opening a PR:

- run `npx tsc --noEmit` and `npx tsx scripts/keyart-rig.ts` (it must print `pixel-identical`);
- keep drawings in the house style described in `.claude/skills/narrator-notes/SKILL.md` (merged hand silhouettes with soft joints, tapered strands, the line hierarchy);
- never add a hand pose that could read as a rude gesture, since the stream is public and unmoderated;
- only add motion or voice data that passes the licensing rules above, logged in the provenance manifest.
