---
name: narrator-notes
description: Work through the user's pinned notes on the key-art narrator (annotate.html → director/reviews/keyart/notes.json). Use when the user says they left notes/pins/annotations on the narrator, asks to "check my notes", "fix the pinned spots", or invokes /narrator-notes. Crops each spot, edits src/narrator/keyart/narrator.ts, verifies the rig still matches the key art, and answers each note with before/after crops.
---

# Narrator notes

The user pins notes on the live narrator drawing at **http://localhost:5173/annotate.html** (dev server: `npm run dev`). Click = pin, shift-drag = box; each note records the rig **state** it was made on (a `PRESETS` key in `src/annotate/presets.ts`), full-frame coordinates (1280×720), a category, severity and text. Notes live in `director/reviews/keyart/notes.json`; the page polls it, so your replies show up there automatically.

## Workflow

1. **List**: `npx tsx scripts/notes.ts list` (add `--all` to include done ones). Work major notes first, then minor.
2. **See each spot** before touching anything: `npx tsx scripts/notes.ts crop <n...>` writes `director/reviews/keyart/notes/<n>-before.png` and `<n>-before-grid.png` (3×, pin/box marked, 10 px grid labelled in full-frame coordinates). Read both images.
3. **Locate the code**: all art is in `src/narrator/keyart/narrator.ts`. Character parts use the CHARACTER frame: char = full + (42, 12) (`toCharFrame`); the list command prints both. The head is `head()`; hands `nearGripHand()` / `nearOpenHand()` / `bookAndHands()`; arms `nearUpperArm()` / `nearArm()` / `farArm()`; `legs()`, `torso()`, `chairBack()`. Room: `src/narrator/room.ts`.
4. **Back up, then edit**: `cp src/narrator/keyart/narrator.ts .cache/narrator.before-notes.ts`. Make the smallest edit that answers the note; when a note is ambiguous, pick the most likely reading and say which in the reply.
5. **Verify**:
   - `npx tsc --noEmit` (noUnusedLocals is on: remove helpers you orphan)
   - `npx tsx scripts/keyart-rig.ts` must print `pixel-identical` (the rig at rest must equal the key art)
   - `npx tsx scripts/notes.ts crop <n...> --after` and compare with the before crops. If it got worse, restore the backup and try another way.
   - for notes on a non-rest state, also eyeball the other states the edit touches (mouths, blink, gestures): `npx tsx scripts/keyart-rig.ts` writes `director/reviews/keyart/rig-poses.png`
6. **Answer**: `npx tsx scripts/notes.ts done <n> "<what you changed, one or two sentences>"` (or `--wontfix` with the reason). Never delete the user's notes.
7. **Finish**: re-render the animation if the user wants to see it in motion:
   `npx tsx scripts/keyart-video.ts .cache/mocap/nasa-expert,.cache/mocap/weekly-2016-03-12 .cache/narration/elves.wav narrator-keyart`
   Then tell the user which notes are done, with the before/after paths, and what you couldn't do.

## House rules (do not break)

- **Broadcast safety**: no hand drawing may ever show a single extended digit (a lone thumb on the page read as a middle finger). The stream is public and unmoderated.
- **Original IP**: references in `.cache/refs/` are for measuring proportions only, never for copying a design or style.
- **Rig contract**: keep group ids, the pivots (neck 582,338; shoulder 492,370; elbow 446,456 in the character frame), the open hand's wrist at (552,458), the grip hand drawn before the forearm (sleeve over wrist), and the KeyState wiring: `eye()` lid/look, the `by`/`brw()` brow offset, the mouth keys (smile, rest, A, E, O, M, F). Every new effect must be zero at REST so the rest pose stays pixel-identical.
- **Drawing language**: hands are one merged silhouette (`merged()`) with soft joints (`joint()`: crease + warm highlight), never bold cut lines; hair and fine interior lines use the tapered `strand()` helper; line hierarchy is character outer 4 px / interior 1.5 px, furniture 2 px in its own dark shade, background 1 px; no outline may cross an eye (the far lens breaks the face outline instead).
- The user wants the work iterative without being asked at every step: work through all open notes in one go, then report.

## Bigger asks

If a note asks for something broad ("the face still feels off"), run the review loop instead of guessing: build a packet with `npx tsx scripts/keyart-packet.ts <round>` (full frame + 3× face/hands crops with a grid) and give one fresh reviewer agent the packet, the source path and the note text, asking for exact old/new edits written to a JSON file in the scratchpad; apply, verify as above, and answer the note with the result.
