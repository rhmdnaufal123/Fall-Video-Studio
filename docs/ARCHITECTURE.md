# Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│ UI (Preact)  TopBar · AssetPanel · Preview · Inspector · Timeline│
│      │                                                          │
│ client/state  store (+undo/redo) ─ autosave (IndexedDB/OPFS)     │
│      │            └─ cloud sync (gzip snapshots, media parts)    │
│ client/engine                                                    │
│   Renderer (WebGL2)  ← same code for preview & export            │
│   Player (clock ↔ <video> elements ↔ Web Audio)                  │
│   AudioEngine (AudioContext / OfflineAudioContext + Worklets)    │
│   Exporter (WebCodecs → mp4-muxer / webm-muxer, gifenc, lamejs)  │
│   video-analysis (scenes, auto colour, smart crop, tracking)     │
│ client/ai  local planner · plan executor · smart tools           │
└───────────────────────────────┬──────────────────────────────────┘
                                │ Zero realtime (queries/mutations) + HTTPS endpoints
┌───────────────────────────────┴──────────── Spacefast Zero ──────┐
│ server/index.ts  schema · queries · mutations · endpoints        │
│ server/ai.ts (Claude) · providers.ts (stock) · stt.ts (speech)   │
│ Spacefast DB (MySQL) · Spacefast Storage · Spacefast Auth        │
└──────────────────────────────────────────────────────────────────┘
```

## Non-destructive project model

`shared/model.ts` defines the project as an edit decision list. Source files are never modified. A clip references an asset and stores timing (`start`, `duration`, `sourceIn`, `speed`, `reverse`, `freezeAt`), transform, keyframes, effects, colour grade, chroma key, mask, audio settings, text/shape/background data, motion preset and group/compound info. All edits are pure functions in `shared/edits.ts` (unit-tested), and the store keeps immutable snapshots for undo/redo, with drags and slider moves coalesced into one undo step.

## Rendering pipeline (`client/engine/renderer.ts`)

For time `t`, every non-hidden track is composited bottom-up (track order = layer order; the track type is only a label) into a premultiplied RGBA accumulator; audio clips are skipped by the renderer and played by the audio engine whatever track they are on:

1. **Source** → texture: `<video>` frame, decoded image, text canvas (`text.ts`), shape canvas (`shapes.ts`), procedural background shader, or a nested compound composite.
2. **Processing chain** at display resolution: chroma key → effect passes (one GLSL program per effect shader, parameters in a uniform array) → keyframed blur → colour grade (exposure/tone/WB/saturation/wheels/curves via 256×1 LUT/3D LUT/vignette).
3. **Placement**: a transformed quad (anchor, scale, skew, rotation, crop, flip, opacity, fades, motion preset, tracking offset) with an SDF mask, drawn into a full-frame layer.
4. **Compositing**: W3C separable blend modes (normal … exclusion, add). Adjustment layers process the accumulator itself. Transitions render both clips (with source handles past their edges) and mix them with a transition shader.
5. Present (flatten over the project background) to the preview canvas or to a `VideoFrame` for export.

The GPU self-test (`npm run test:gpu`) compiles every shader and renders every transition, effect, background and text animation.

## Audio (`client/engine/audio/`)

One scheduling routine builds the same graph in a live `AudioContext` and an `OfflineAudioContext`: `BufferSource (speed)` → pitch-shift worklet (user pitch + speed compensation) → effect chain (`fx.ts`) → gain automation (volume keyframes × fades × track volume × normalise × voice ducking) → pan → master limiter. Worklets (pitch shifter, gate, bitcrusher) are loaded from a Blob URL into both contexts. The built-in music/SFX library is synthesised in `generate.ts`.

## Playback

`Player` keeps a single clock (the audio clock while sound plays). Each video clip has its own `<video>` element. While playing, elements play at `speed × rate` and are re-synced on drift > 200 ms. When paused, scrubbing seeks frame-accurately. Reverse and freeze clips use seek mode. Adaptive quality lowers the preview scale when frames take > 28 ms.

## Export

A separate `MediaManager` + `Renderer` (so the preview keeps working) seeks every video to the exact source time of each frame, renders, wraps the canvas in a `VideoFrame`, and encodes with `VideoEncoder` (H.264 High profile with a level chosen by size, or VP9) with back-pressure on `encodeQueueSize`. Audio is mixed offline and encoded with `AudioEncoder` (AAC when available, Opus otherwise). The work yields to the event loop between frames, supports pause/cancel/range, and reports ETA. GIF uses `gifenc` with per-frame palettes; MP3 uses `lamejs`.

## AI

- `server/ai.ts` calls the Messages API with plain `fetch` (Zero server code cannot import npm packages) and a strict JSON schema. Edit plans only use operation names and preset ids from the catalog; `client/ai/plan.ts` re-validates them (`sanitizePlan`).
- Plans are previewed and applied only after the user approves (`applyPlan` → `store.commit`, so Ctrl+Z works). Work needing the engine (STT, beat detection, silence removal, scene detection, generation) runs as follow-ups.
- Without a key the local planner understands common English/Indonesian instructions, and `localStoryboard` splits scripts into timed scenes.

## Security notes

- No API keys in the client; all third-party calls with secrets go through authenticated, rate-limited endpoints.
- Imported SVGs are rasterised through `<img>` (no script execution); SVGs containing `<script>`, event handlers or `javascript:` are rejected. Sticker SVGs only accept sanitised path data.
- Project JSON from import/cloud is schema-validated: unknown fields are dropped, colours are restricted to hex/rgb/hsl, and ids and sizes are bounded.
- HTTP security headers (including CSP) are served by the Spacefast platform for the Space.
