# The Night Keeper: character, voice and stories (all rights reserved)

Copyright © 2026 souhail louzi. All rights reserved.

The code and trained models in this repository are licensed under the Apache License 2.0 (see `LICENSE`), **except** the files and names listed below. These make up the original character **"The Night Keeper"** and his voice and stories. They are **not** licensed under Apache-2.0 or any other open license.

## Reserved

- **The character's design and artwork:** `src/narrator/keyart/` (the narrator drawing, its parts and its expressions) and everything rendered from it, including the images in `docs/images/`.
- **The narrator's voice:** the reference recordings `director/narrator/voice/*.wav` and the voice definition `director/narrator/voice/voice.json`.
- **The stories:** `director/narrator/stories/`.
- **The name and likeness:** "The Night Keeper" and any recognisable likeness of the character.

## What you may do

- Clone, run and study this repository, including rendering the character locally for learning, testing or contributing.
- Open issues and pull requests that change these files. By contributing to them, you agree that your changes are covered by this notice.

## What you may not do without written permission

- Use the character, his artwork, his voice or his name in your own projects, streams, videos or products, commercial or not.
- Redistribute the reserved files outside a fork of this repository, or present a modified version of the character as your own.

For permission requests, open an issue on the repository.

The code that animates the character (the rig in `keyArtRig()`, `src/skeleton/`, `src/engine/lipsync/` and the scripts) is Apache-2.0. You are free to use it with your own character art. The rig code sits in the same file as the drawing, `src/narrator/keyart/narrator.ts`, so reuse it by writing your own drawing functions in its place.
