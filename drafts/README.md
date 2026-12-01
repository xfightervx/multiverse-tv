# Drafts

Earlier ideas, kept for reference. Nothing here is built, typechecked or imported by the live project (`tsconfig.json` excludes `drafts/`). The files keep their original folder layout, so their imports still point at the paths they had when they were live.

## `cable-tv/`: the first idea

**Multiverse TV** as an absurd AI-generated cable channel streamed on Twitch. Chat typed a channel number, the number seeded a show (format, set, cast), an LLM (Gemini free tier) wrote each ~30 s episode as structured JSON, and a 2D SVG stage performed it with lip-sync.

- `src/director/`: channel identity, tune queue (Channel Points > bits > votes), Gemini script provider with model failover, clip builder, season pipeline, scene lab, storyboard writer, TTS voicing
- `src/scene/`, `src/rig/`: the scene engine (choreography, shot-list camera, room composer) and the bone rig (FK + IK, about 95 part drawings, acting layer, lighting)
- `src/components/`, `src/assets/`, `public/assets/`: puppet renderers, mouth styles, sprite sheets, asset manifest
- `src/player/` + `player.html`: the clip player
- `scripts/`: sprite builder, scene builder and recompiler, rig lab, video renderer, review packets
- `director/scenes|scripts|seasons|rigs`: scene specs, hand-written scripts, a generated season, rig sheets

Why it was dropped: the animation never got past "kids' TV" quality on a $0 budget, so the project pivoted to one carefully designed narrator (see `CLAUDE.md`).

## `narrator-early/`: narrator attempts before the key art

- `src/skeleton/torig.ts` + `scripts/narrator-video.ts`: the 3D vector skeleton mapped onto the cable-TV bone rig
- `src/narrator/body.ts`: the "one continuous body" renderer (SDF soft shapes traced into one outline)

Both were replaced by the hand-authored key art in `src/narrator/keyart/`, which reads as a designed character instead of generated shapes.
