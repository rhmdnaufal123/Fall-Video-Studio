# Feature status

Legend: ✅ implemented and exercised by tests or manual verification · 🟡 implemented with a documented limitation · ⛔ not implemented (no button is shown for it).

"Verified" columns refer to the automated suites in [TESTING.md](TESTING.md): **U** unit tests, **G** GPU self-test, **E** end-to-end (Playwright against `sf dev`).

## Editing

| Feature | Status | Notes |
| --- | --- | --- |
| Multi-track timeline with flexible layers | ✅ E | Any clip (video, image, text, shape, audio…) can go on any track. Track type (Layer, Video, Overlay, Text, Music, SFX, Voice, …) is only a label/colour and default destination for new media; change it from the track's colour bar, which also moves the layer up/down. Every track has hide (visuals), mute and solo (audio) |
| Drag & drop (asset → timeline, files → timeline, transition → cut) | ✅ E | HTML5 DnD on desktop; on touch devices use the + buttons |
| Split, trim, ripple delete, duplicate, move (incl. across tracks) | ✅ U E | Frame-snapped |
| Snap (playhead, clip edges, markers) & magnetic main track | ✅ U | |
| Multi-select (shift/ctrl, marquee), group/ungroup, compound clips | ✅ U | |
| Lock / hide / mute / solo tracks | ✅ | |
| Timeline zoom (buttons, slider, Ctrl+wheel, pinch) & virtualisation | ✅ | |
| Keyframes on all transform props + volume + blur; copy/paste | ✅ E | |
| Audio waveform & video filmstrip on clips | ✅ | Filmstrip repeats the asset thumbnail |
| Crop, rotate, flip, resize, opacity, anchor, skew | ✅ | |
| Speed (0.1–8×), reverse, freeze frame | ✅ U | Reverse preview plays by seeking (can be choppy); export is frame-accurate |
| Blend modes (13) | ✅ G | |
| Masks (rectangle, ellipse, linear, heart, star; feather, invert) | ✅ | |
| Chroma key / green screen with spill removal | ✅ | |
| Picture-in-picture (overlay tracks + transform) | ✅ | |
| Video fade in/out | ✅ | |
| Adjustment layers | ✅ G | |
| Motion tracking (point) → layer follows | 🟡 | Block-matching tracker on downscaled frames; no object/face/mask tracking |
| Stabilisation | 🟡 | Translation-only (counter-motion keyframes + 8% zoom) |
| Scene detection | ✅ | Histogram difference |
| Audio synchronisation | 🟡 | Beat sync and voice ducking; no waveform-based multi-cam sync |
| Proxy editing | ⛔ | Preview resolution scaling + adaptive quality are used instead |
| Frame interpolation, AI upscaling, background removal (ML), face tracking | ⛔ | Need ML models not bundled; use Chroma/Luma key for keying |

## Creative libraries

| Library | Count | Status |
| --- | --- | --- |
| Transitions | 120 | ✅ G E — thumbnails + live hover preview rendered by the real compositor; direction/intensity/speed/blur/motion/colour/easing |
| Video effects | 107 | ✅ G E — clips and adjustment layers, parameter controls, GPU |
| Text animations | 91 | ✅ G — per char/word/line, in/out/loop, duration/delay/stagger/intensity/easing |
| Text templates | 55 | ✅ U E |
| Motion presets | 58 | ✅ U — bake to keyframes |
| Audio effects | 51 | ✅ — Web Audio + AudioWorklet |
| Video templates | 30 | ✅ U E — open as editable projects; generated music & SFX |
| Colour presets | 33 | ✅ |
| Backgrounds | 32 | ✅ G — procedural, animated |
| Sound effects / music beds | 43 / 15 | ✅ E — synthesised in the browser, no licence restrictions |
| Fonts | 51 Google Fonts | ✅ |
| Stickers & shapes | 38 emoji, 8 vector icons, 8 shapes | ✅ |

## Text & subtitles

| Feature | Status | Notes |
| --- | --- | --- |
| Font, size, weight, spacing, line height, align, colour, gradient, stroke, shadow, glow, blur, background box, 3D extrusion, position/scale/rotation/anchor | ✅ | |
| Text mask (video inside letters) | ⛔ | |
| Import SRT/VTT, export SRT/VTT | ✅ U | |
| Auto subtitle (ID/EN), word timing, word highlight / karaoke / word-pop captions | 🟡 | Needs a speech-to-text key on the server (Deepgram or Whisper-compatible) |

## Audio

| Feature | Status |
| --- | --- |
| Trim/split, volume (keyframes), fades, speed with pitch preservation, pitch shift, reverse, pan | ✅ |
| EQ (3/5-band), compressor, limiter, reverb (5), echo/ping-pong, chorus, flanger, tremolo, distortion, bitcrusher, telephone/radio/megaphone, de-esser, stereo widener | ✅ |
| Noise reduction | 🟡 Band-limit + downward expander (not spectral subtraction) |
| Normalisation, auto-ducking under voice, level meter, beat & BPM detection | ✅ |

## Colour

Exposure, contrast, highlights, shadows, whites, blacks, saturation, vibrance, temperature, tint, gamma, hue, sharpness, vignette, lift/gamma/gain wheels, RGB curves, .cube LUT import, before/after, histogram, waveform, vectorscope — ✅.

## AI assistant

| Feature | Status | Notes |
| --- | --- | --- |
| Prompt editing with preview & approval | ✅ E | Claude when `ANTHROPIC_API_KEY` is set; local EN/ID planner otherwise (verified) |
| Text to video / Script to video (storyboard → editable timeline) | ✅ E | With stock keys, scenes use downloaded footage; otherwise editable placeholders |
| Auto edit from several videos | ✅ | Scene detection + silence scoring + transitions + music (+ subtitles) |
| Silence removal, beat sync, auto reframe/smart crop, auto colour, audio cleanup, voice enhancement, suggested transitions/SFX | ✅ | |
| Live calls to Claude / STT / stock APIs | 🟡 | Implemented against the official APIs; not exercised in CI because no keys are available there |

## Online assets

Pexels, Pixabay, Unsplash, Freesound search through server proxy, filters (orientation, resolution, sort), preview, download, add to project, favourites (cloud), recently used, download manager, licence capture & License Manager, credits export — ✅ (live API calls need keys). Mixkit, Videvo, Coverr, LottieFiles and SVG Repo are offered as directory links, because they have no public search API. Some provider CDNs may block cross-origin downloads; the app then explains the problem and links to the source page.

## Export

| Format | Status |
| --- | --- |
| MP4 H.264 (+ AAC, or Opus when the browser lacks an AAC encoder) | ✅ E (ffprobe-verified) |
| WebM VP9 + Opus | ✅ E |
| GIF | ✅ E |
| WAV, MP3 | ✅ E |
| 480p–4K, 24–60 fps, bitrate, quality, range, filename, render queue, pause/resume/cancel, ETA, hardware warnings | ✅ |
| Background rendering in a Worker / server-side FFmpeg rendering | ⛔ Rendering runs in the page (yielding between frames, so the UI stays usable); `render_jobs` records status |

## Cloud & projects

New/open/save/duplicate/rename/delete/import/export JSON, autosave, crash recovery, cloud save/load, version history + restore, cross-device open with media download, conflict detection & resolution, offline queue, sync indicator, read-only share links — ✅ E.

Large media: chunked, resumable upload to Spacefast Storage (≤ 4 MiB parts). An external multipart object store (S3 etc.) is ⛔ not integrated.

## Platform

Responsive layouts (desktop, tablet ≥ 860 px landscape, phone with Assets/Preview/Inspector tabs), touch dragging/trimming, pinch zoom, touch-friendly controls — ✅ E (phone viewport). Tested in Chromium; WebCodecs-capable Safari/Firefox are supported targets but were not tested in this environment.
