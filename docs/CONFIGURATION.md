# API configuration

All keys are **server-side** environment variables of the Spacefast Space. They are read through `ctx.env` inside Zero endpoints and are never included in the browser bundle or any response. The in-app **Settings → API configuration** page shows which integrations are configured (booleans only).

Set a secret without putting it in shell history:

```bash
printf %s "$PEXELS_API_KEY" | sf env set PEXELS_API_KEY --value-from-stdin
sf publish
```

For local development put them in `.env.server` (git-ignored):

```dotenv
ANTHROPIC_API_KEY=...
PEXELS_API_KEY=...
```

| Variable | Used for | Notes |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | AI prompt editing, Text-to-Video, Script-to-Video storyboards | Calls `POST https://api.anthropic.com/v1/messages` with a strict JSON schema (`output_config.format`) and server-side fallbacks. Without it, the built-in local planner is used. |
| `FVS_AI_MODEL` | Override the Claude model | Default `claude-opus-5-5`. |
| `FVS_AI_EFFORT` | `low` / `medium` / `high` | Default `low` (faster responses). |
| `STT_PROVIDER` | `deepgram` or `openai` | Auto-detected from which key is present. |
| `DEEPGRAM_API_KEY` | Auto Subtitle (speech-to-text, word timings) | Model `nova-2`, languages `id` / `en`. |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `STT_MODEL` | Whisper-compatible transcription | `verbose_json` with word timestamps; `OPENAI_BASE_URL` may point at any compatible server. |
| `PEXELS_API_KEY` | Stock videos and photos | https://www.pexels.com/api/ — Pexels License. |
| `PIXABAY_API_KEY` | Stock videos, photos, illustrations | https://pixabay.com/api/docs/ — Pixabay Content License. |
| `FREESOUND_API_KEY` | Sound effects / ambience search | Token auth; downloads use the HQ MP3 preview (original files need OAuth2 per Freesound terms). Licence (CC0 / CC BY / CC BY-NC…) is recorded per sound. |
| `UNSPLASH_ACCESS_KEY` | Photos | Unsplash License. |

## Sources without a public search API

Mixkit, Videvo, Coverr, LottieFiles and SVG Repo are listed under **Stock → More sources** as directories that open the official site (with the search query). They are not scraped. Download from the site, then import the file.

Google Fonts are loaded from `fonts.googleapis.com` (no key). 51 curated families are available in the Text inspector.

## Rate limits

Server endpoints are rate limited per user (fixed one-hour window, stored in the `rate_limits` table):

| Bucket | Limit |
| --- | --- |
| AI plans | 30 / hour |
| Stock searches | 120 / hour (results cached for 1 hour in `search_cache`) |
| Transcription chunks (30 s each) | 240 / hour |

Change them in `RATE_LIMITS` in `server/index.ts`.

## Limits to know

- Spacefast Storage: **5 MiB per object**. Media is uploaded in ≤ 4 MiB parts (≤ 900 KiB in local dev); the part ids are stored in the project and `project_assets.storageId`.
- Zero action handlers are limited to 5 s; AI/STT/search therefore run as **endpoints**. If your plan times out long AI calls, lower `FVS_AI_EFFORT` or switch to a faster model.
- Realtime frames are ~1 MiB; project snapshots are gzip+base64 and sent in 48 000-character chunks, two per mutation.
