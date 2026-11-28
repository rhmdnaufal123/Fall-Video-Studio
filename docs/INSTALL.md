# Installation & deployment

## Requirements

- Node.js **22.19+** (the Spacefast CLI requirement)
- Spacefast CLI: `npm install -g spacefast` (installs `sf` and `spacefast`)
- A modern browser with **WebGL2** and **WebCodecs** (Chrome/Edge 94+, Safari 17+, Firefox 130+). Export without WebCodecs is not supported.
- Optional for tests: Playwright + Chromium, `ffmpeg`/`ffprobe`

## Local development

```bash
npm install
npm run dev            # sf dev --port 4173 (state in memory)
npm run dev:persist    # same, but keeps the local database in SQLite
```

`sf dev` serves the editor and a local Zero runtime (database, auth, realtime, storage). It prints a private URL containing a one-time capability (`/#zero-dev-capability=…`); open that URL. In local dev:

- everyone is the guest identity `guest:local` (use `sf auth as <name>` to switch),
- Spacefast Storage keeps uploads in memory with a 1 MiB object limit (the client automatically switches to smaller upload parts),
- environment variables come from `.env.server` (never committed).

## Production build & publish

```bash
sf login
npm run zero:build     # sf build — compiles the capsule locally (optional check)
npm run deploy         # sf publish — builds and publishes the Space
```

Publishing compiles the schema in `server/index.ts` into a migration plan and applies it (create table / add column / add index). Destructive changes require `sf db migrate --drop` or `--rename` explicitly.

After the first publish:

1. Enable **Users** in the Space dashboard if you want people to sign in (guests work without it; their data is kept when they sign in, because owner fields are `userId()`).
2. Set server secrets (see [CONFIGURATION.md](CONFIGURATION.md)) and publish again.
3. Make sure the Space's outbound network permissions allow the API hosts you configured (api.anthropic.com, api.pexels.com, pixabay.com, freesound.org, api.unsplash.com, api.deepgram.com / api.openai.com).

> Do not add `build` or `publish` scripts that call `sf build`/`sf publish` to `package.json`: `sf build` runs `npm run build` itself and would recurse. This repo uses `zero:build` and `deploy`.

## Updating

`git pull && npm install && npm run deploy`. Projects are versioned (`formatVersion`); the validator migrates/normalises older files on load.
