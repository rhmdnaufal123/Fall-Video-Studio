# Testing

| Suite | Command | What it covers |
| --- | --- | --- |
| Type check | `npm run typecheck` | Server, shared, client |
| Unit tests | `npm test` | Preset counts & integrity, every video/text template builds a valid project, motion presets, split/trim/ripple/move/snap/group/compound/freeze/speed, keyframes/easing, SRT/VTT, project validation & sanitising |
| GPU self-test | `npm run test:gpu` | Compiles every shader; renders all 120 transitions, 107 effects, 32 backgrounds and 91 text animations in headless Chromium; checks GL errors and pixel output |
| End-to-end | `npm run dev` then `npm run e2e` | Template → playback, import video/image/audio, multi-track timeline, transition, effect, split + undo, text template, preview pixels, **MP4 and WebM export verified with ffprobe**, autosave reload, cloud library, phone layout, no uncaught errors |
| Advanced E2E | `npm run e2e:advanced` | AI prompt editing (Indonesian), generated SFX, keyframes + graph editor, GIF/WAV/MP3 export (ffprobe), STT/stock endpoints without keys, text-to-video storyboard → timeline with captions, cloud sync, **cross-device open with media download**, **conflict detection & resolution** |

E2E scripts read the private `sf dev` URL from the local dev credential file and generate media fixtures with `ffmpeg` on first run (`node e2e/run-e2e.ts [port] [fixturesDir]`).

Last results in development: unit 15/15, GPU self-test 0 errors, E2E 20/20 (incl. flexible layers: video on a Music track renders, track relabel), advanced E2E 16/16 (Chromium, Linux).

Not covered automatically: live calls to Claude, Deepgram/OpenAI, Pexels/Pixabay/Unsplash/Freesound (need keys), Safari/Firefox, real touch hardware.
