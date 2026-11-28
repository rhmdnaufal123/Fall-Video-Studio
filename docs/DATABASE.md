# Database & sync (Spacefast Zero)

The schema is declared in `server/index.ts` with the Zero DSL (`table`, `string()`, `number()`, `boolean()`, `userId()`, `id("table")`, `.index()`). Zero adds `id`, `createdAt`, `updatedAt` to every row and generates migrations on publish (`sf db migrate` previews them). There are no hand-written SQL migrations, and Zero does not expose foreign-key cascades. References use `id("projects")`, and the handlers enforce integrity and ownership.

## Ownership & access control

- Every user-owned table has `owner: userId()`. Guest data is transferred automatically when a guest signs in.
- Every query filters by `ctx.auth.requireIdentity().userId`; every mutation re-reads the target row and checks `row.owner === userId` before writing.
- Shared projects are exposed only through an explicit random `shareToken` (read-only `sharedProject` query + token check in `fetchSnapshot`).
- Inputs are validated server-side (ids, lengths, base64 alphabet, enum values, URL schemes, numeric ranges). The full project JSON is validated client-side on every load/import by `shared/validate.ts`.

## Tables

| Table | Purpose | Key fields |
| --- | --- | --- |
| `users` | Profile for an app user | owner, name, email, avatar |
| `projects` | Project head | owner, clientId, projectName, description, thumbnail (small JPEG data URL), aspectRatio, resolution, frameRate, **projectData** (inline snapshot ≤ 40 KB), headSnapshotId, chunkCount, sizeBytes, **revision**, lastDevice, duration, deleted, shareToken |
| `project_snapshots` | Chunked project JSON (gzip + base64, ≤ 48 000 chars per row) | projectId, snapshotId, part, data |
| `project_versions` | Version history (newest 25 kept) | projectId, snapshotId, revision, label, sizeBytes, device |
| `project_assets` | Media references | projectId, assetId, assetName, assetType, sourceType, sourceUrl, **storageId** (JSON array of Spacefast Storage object ids), originalFilename, licenseType, attribution, metadata |
| `timeline_tracks` | Normalised mirror of tracks | trackId, trackName, trackType, trackOrder, isLocked, isMuted |
| `timeline_clips` | Normalised mirror of clips | clipId, trackId, assetId, clipType, startTime, endTime, sourceIn, sourceOut, transformData, effectData, keyframeData |
| `transitions` | Normalised mirror of transitions | transitionId, clipFromId, clipToId, transitionType, duration, settings |
| `text_layers` | Normalised text layers | clipId, trackId, textContent, fontFamily, fontSize, color, animationData, positionData |
| `audio_layers` | Normalised audio layers | clipId, trackId, audioAssetId, volume, fadeIn, fadeOut, effectsData |
| `user_preferences` | Preferences | theme, defaultResolution, defaultFrameRate, language, preferencesData |
| `asset_favorites` | Online-asset favourites (≤ 500) | provider, assetId, assetType, assetMetadata |
| `render_jobs` | Render history / queue status | projectId, status, progress, outputFormat, outputResolution, outputUrl, errorMessage, completedAt |
| `asset_license_records` | Licence ledger | projectId, assetId, provider, creator, licenseType, sourceUrl, attribution, downloadedAt |
| `rate_limits` | Per-user rate limiting | bucket, windowStart, count |
| `search_cache` | 1-hour cache of normalised search results | cacheKey, data, expiresAt |

JSON-like columns (`transformData`, `effectData`, …) are stored as strings because Zero fields are scalar.

## Why snapshots + normalised mirror

The editor needs atomic, versioned saves of the whole edit decision list (thousands of keyframes), which fit naturally in compressed snapshots. Zero mutations are limited by the realtime frame size (~1 MiB), so snapshots are chunked. The spec's relational tables (`timeline_tracks`, `timeline_clips`, …) are kept as a **queryable mirror**, refreshed by `syncIndex` at most every 2 minutes and on manual saves. The snapshot is the source of truth.

## Save protocol

1. `createProject(meta)` creates the cloud row once per local project (idempotent on `clientId`).
2. The client serialises the project: `JSON → gzip (CompressionStream) → base64`.
3. ≤ 40 KB is committed inline. Otherwise `putSnapshotChunks(projectId, snapshotId, [≤2 chunks])` is called repeatedly.
4. `commitSnapshot(projectId, { snapshotId, chunkCount, baseRevision, force?, label, device, meta })`:
   - if `baseRevision !== project.revision` and not `force`, it returns `{ conflict, serverRevision, serverUpdatedAt, serverDevice }`;
   - otherwise it verifies that all chunks exist, moves the head, increments `revision`, inserts a `project_versions` row and prunes versions beyond 25.
5. Media upload runs in the background: each asset is split into ≤ 4 MiB parts with `storage.upload()`. Progress is persisted after every part, so an interrupted upload resumes. Then `upsertProjectAsset` records the part ids.

Loading (`fetchSnapshot`, two chunks per call) reassembles, decompresses and validates the snapshot, then downloads missing media parts with `storage.get()` and stores them in OPFS/IndexedDB.

## Offline, autosave & recovery

- Every edit is debounced (900 ms) into IndexedDB; a backup copy is written at most once a minute. On abnormal shutdown the last project is reopened with a recovery notice.
- Cloud sync is debounced (6 s) and batched. Offline edits keep working locally; the sync status shows **Offline / Pending** and retries on the `online` event.
- Conflicts open a dialog: **Keep my version** (force), **Use cloud version**, or **Save mine as a copy**. Automatic syncs pause while a conflict is unresolved.

## Inspecting data

```bash
sf db                 # tables & migration status
sf db dump --table projects --limit 10
sf db export --output backup.json
```
