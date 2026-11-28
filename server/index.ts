// FALL VIDEO STUDIO — Spacefast Zero capsule (server).
//
// Every handler resolves the caller with ctx.auth.requireIdentity() (guests are
// allowed and keep their data when they sign in, because owner fields are
// userId()). Every read is filtered by owner and every write re-checks
// ownership of caller-supplied ids before touching a row.
import { boolean, capsule, endpoint, id, json, mutation, number, query, string, table, text, userId, type MutationDbContext } from "@spacefast/zero/server";

import { AiError, runAi, type AiMode } from "./ai";
import { PROVIDERS, ProviderError, parseSearchRequest } from "./providers";
import { SttError, transcribe } from "./stt";

// ---------------------------------------------------------------------------
// Limits & validation helpers
// ---------------------------------------------------------------------------

const CHUNK_MAX = 48_000; // characters (gzip+base64 ASCII) per snapshot chunk
const MAX_CHUNKS = 400; // ~19 MB compressed project JSON
const MAX_VERSIONS = 25;
const INLINE_MAX = 40_000;
const B64_RE = /^[A-Za-z0-9+/=]*$/;
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

function clip(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}
function finite(v: unknown, def = 0, min = -1e12, max = 1e12): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;
}
function requireId(v: unknown, what: string): string {
  if (typeof v !== "string" || !CLIENT_ID_RE.test(v)) throw new Error(`Invalid ${what}.`);
  return v;
}
function safeThumb(v: unknown): string {
  return typeof v === "string" && v.length < 60_000 && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : "";
}
function randomToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

interface ProjectMeta {
  clientId?: string;
  projectName?: string;
  description?: string;
  thumbnail?: string;
  aspectRatio?: string;
  resolution?: string;
  frameRate?: number;
  duration?: number;
}

function cleanMeta(m: ProjectMeta) {
  return {
    projectName: clip(m.projectName, 200) || "Untitled Project",
    description: clip(m.description, 2000),
    thumbnail: safeThumb(m.thumbnail),
    aspectRatio: clip(m.aspectRatio, 12) || "16:9",
    resolution: clip(m.resolution, 12) || "1080p",
    frameRate: [24, 25, 30, 50, 60].includes(m.frameRate as number) ? (m.frameRate as number) : 30,
    duration: finite(m.duration, 0, 0, 24 * 3600),
  };
}

const INDEX_TABLES = ["timeline_tracks", "timeline_clips", "transitions", "text_layers", "audio_layers"] as const;
type IndexTable = (typeof INDEX_TABLES)[number];

const RATE_LIMITS: Record<string, { limit: number; windowMs: number }> = {
  ai: { limit: 30, windowMs: 60 * 60 * 1000 },
  search: { limit: 120, windowMs: 60 * 60 * 1000 },
  stt: { limit: 240, windowMs: 60 * 60 * 1000 },
};

function httpError(status: number, code: string, message: string) {
  return json({ error: code, message }, { status, headers: { "cache-control": "no-store" } });
}

export default capsule({
  name: "FALL VIDEO STUDIO",
  // Zero adds id/createdAt/updatedAt to every row. Media bytes never live here:
  // rows hold Spacefast Storage references. (Declared inline: the compiler reads it statically.)
  schema: {
    /** Profile row for an app user (identity itself is managed by Spacefast). */
    users: table({
      owner: userId(),
      name: string(),
      email: string().default(""),
      avatar: string().default(""),
    }).index("by_owner", ["owner"]),

    /** Project head: metadata + pointer to the current snapshot. */
    projects: table({
      owner: userId(),
      clientId: string(),
      projectName: string(),
      description: string().default(""),
      thumbnail: string().default(""),
      aspectRatio: string(),
      resolution: string(),
      frameRate: number(),
      /** Small projects are stored inline (gzip+base64); larger ones in project_snapshots. */
      projectData: string().default(""),
      headSnapshotId: string().default(""),
      chunkCount: number().default(0),
      sizeBytes: number().default(0),
      revision: number().default(0),
      lastDevice: string().default(""),
      duration: number().default(0),
      deleted: boolean().default(false),
      /** Random token for an explicit read-only share link; "" = not shared. */
      shareToken: string().default(""),
    })
      .index("by_owner", ["owner"])
      .index("by_owner_client", ["owner", "clientId"])
      .index("by_share", ["shareToken"]),

    /** Chunked project JSON snapshots (each chunk ≤ 48 000 ASCII characters). */
    project_snapshots: table({
      projectId: id("projects"),
      owner: userId(),
      snapshotId: string(),
      part: number(),
      data: string(),
    })
      .index("by_snapshot", ["projectId", "snapshotId", "part"])
      .index("by_project", ["projectId"]),

    /** Version history: one row per committed snapshot. */
    project_versions: table({
      projectId: id("projects"),
      owner: userId(),
      snapshotId: string(),
      revision: number(),
      label: string().default(""),
      sizeBytes: number(),
      chunkCount: number(),
      device: string().default(""),
    }).index("by_project_rev", ["projectId", "revision"]),

    project_assets: table({
      projectId: id("projects"),
      owner: userId(),
      assetId: string(),
      assetName: string(),
      assetType: string(),
      sourceType: string(),
      sourceUrl: string().default(""),
      /** JSON array of Spacefast storage object ids (chunked upload parts). */
      storageId: string().default(""),
      originalFilename: string().default(""),
      licenseType: string().default(""),
      attribution: string().default(""),
      metadata: string().default("{}"),
    })
      .index("by_project", ["projectId"])
      .index("by_project_asset", ["projectId", "assetId"]),

    timeline_tracks: table({
      projectId: id("projects"),
      owner: userId(),
      trackId: string(),
      trackName: string(),
      trackType: string(),
      trackOrder: number(),
      isLocked: boolean(),
      isMuted: boolean(),
    }).index("by_project", ["projectId"]),

    timeline_clips: table({
      projectId: id("projects"),
      owner: userId(),
      clipId: string(),
      trackId: string(),
      assetId: string().default(""),
      clipType: string(),
      startTime: number(),
      endTime: number(),
      sourceIn: number(),
      sourceOut: number(),
      transformData: string(),
      effectData: string(),
      keyframeData: string(),
    })
      .index("by_project", ["projectId"])
      .index("by_project_track", ["projectId", "trackId"]),

    transitions: table({
      projectId: id("projects"),
      owner: userId(),
      transitionId: string(),
      clipFromId: string(),
      clipToId: string(),
      transitionType: string(),
      duration: number(),
      settings: string(),
    }).index("by_project", ["projectId"]),

    text_layers: table({
      projectId: id("projects"),
      owner: userId(),
      clipId: string(),
      trackId: string(),
      textContent: string(),
      fontFamily: string(),
      fontSize: number(),
      color: string(),
      animationData: string(),
      positionData: string(),
    }).index("by_project", ["projectId"]),

    audio_layers: table({
      projectId: id("projects"),
      owner: userId(),
      clipId: string(),
      trackId: string(),
      audioAssetId: string(),
      volume: number(),
      fadeIn: number(),
      fadeOut: number(),
      effectsData: string(),
    }).index("by_project", ["projectId"]),

    user_preferences: table({
      owner: userId(),
      theme: string().default("dark"),
      defaultResolution: string().default("1080p"),
      defaultFrameRate: number().default(30),
      language: string().default("en"),
      preferencesData: string().default("{}"),
    }).index("by_owner", ["owner"]),

    asset_favorites: table({
      owner: userId(),
      provider: string(),
      assetId: string(),
      assetType: string(),
      assetMetadata: string(),
    })
      .index("by_owner", ["owner"])
      .index("by_owner_asset", ["owner", "provider", "assetId"]),

    render_jobs: table({
      owner: userId(),
      projectId: string(),
      status: string(),
      progress: number().default(0),
      outputFormat: string(),
      outputResolution: string(),
      outputUrl: string().default(""),
      errorMessage: string().default(""),
      completedAt: string().default(""),
    }).index("by_owner", ["owner"]),

    asset_license_records: table({
      owner: userId(),
      projectId: string(),
      assetId: string(),
      provider: string(),
      creator: string(),
      licenseType: string(),
      sourceUrl: string(),
      attribution: string(),
      downloadedAt: string(),
    })
      .index("by_owner", ["owner"])
      .index("by_owner_project", ["owner", "projectId"]),

    /** Fixed-window rate limiting for AI, search and transcription calls. */
    rate_limits: table({
      owner: userId(),
      bucket: string(),
      windowStart: number(),
      count: number(),
    }).index("by_owner_bucket", ["owner", "bucket"]),

    /** Short-lived cache of normalised stock search results. */
    search_cache: table({
      cacheKey: string(),
      data: string(),
      expiresAt: number(),
    }).index("by_key", ["cacheKey"]),
  },
  auth: {
    requireSignIn: false,
    onGuestUpgrade(ctx, { guestUserId, userId }) {
      ctx.log.info("Guest signed in; userId() owner fields transfer automatically", { guestUserId, userId });
    },
  },

  queries: {
    me: query(async (ctx) => {
      const auth = ctx.auth;
      if (!auth.userId) return null;
      const profile = await ctx.db.users.withIndex("by_owner", (r) => r.eq("owner", auth.userId)).first();
      const prefs = await ctx.db.user_preferences.withIndex("by_owner", (r) => r.eq("owner", auth.userId)).first();
      return {
        userId: auth.userId,
        isGuest: auth.isGuest,
        isSignedIn: auth.isSignedIn,
        displayName: profile?.name || auth.displayName || (auth.isGuest ? "Guest" : "User"),
        email: auth.email ?? "",
        avatar: profile?.avatar || auth.picture || "",
        preferences: prefs ? { theme: prefs.theme, defaultResolution: prefs.defaultResolution, defaultFrameRate: prefs.defaultFrameRate, language: prefs.language, data: prefs.preferencesData } : null,
      };
    }),

    /** Server capability flags (never exposes key values). */
    capabilities: query(async (ctx) => ({
      ai: Boolean(ctx.env.ANTHROPIC_API_KEY),
      stt: Boolean(ctx.env.DEEPGRAM_API_KEY || ctx.env.OPENAI_API_KEY),
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, Boolean(ctx.env[v.envKey])])),
    })),

    myProjects: query(async (ctx) => {
      const { userId } = ctx.auth.requireIdentity();
      const rows = await ctx.db.projects.withIndex("by_owner", (r) => r.eq("owner", userId)).collect();
      return rows
        .filter((p) => !p.deleted)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        .map((p) => ({
          id: p.id, clientId: p.clientId, projectName: p.projectName, description: p.description, thumbnail: p.thumbnail,
          aspectRatio: p.aspectRatio, resolution: p.resolution, frameRate: p.frameRate, revision: p.revision,
          sizeBytes: p.sizeBytes, duration: p.duration, updatedAt: p.updatedAt, createdAt: p.createdAt, lastDevice: p.lastDevice,
          shared: p.shareToken !== "",
        }));
    }),

    projectHead: query(async (ctx, projectId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId || p.deleted) return null;
      return {
        id: p.id, clientId: p.clientId, projectName: p.projectName, revision: p.revision, headSnapshotId: p.headSnapshotId,
        chunkCount: p.chunkCount, updatedAt: p.updatedAt, lastDevice: p.lastDevice, shareToken: p.shareToken,
      };
    }),

    projectVersions: query(async (ctx, projectId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) return [];
      const rows = await ctx.db.project_versions.withIndex("by_project_rev", (r) => r.eq("projectId", projectId)).order("desc").take(MAX_VERSIONS);
      return rows.map((v) => ({ id: v.id, snapshotId: v.snapshotId, revision: v.revision, label: v.label, sizeBytes: v.sizeBytes, device: v.device, createdAt: v.createdAt }));
    }),

    projectAssets: query(async (ctx, projectId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) return [];
      const rows = await ctx.db.project_assets.withIndex("by_project", (r) => r.eq("projectId", projectId)).take(1000);
      return rows.map((a) => ({ assetId: a.assetId, assetName: a.assetName, assetType: a.assetType, storageId: a.storageId, sourceType: a.sourceType, licenseType: a.licenseType }));
    }),

    sharedProject: query(async (ctx, token: string) => {
      if (typeof token !== "string" || !/^[a-f0-9]{36}$/.test(token)) return null;
      const p = await ctx.db.projects.withIndex("by_share", (r) => r.eq("shareToken", token)).first();
      if (!p || p.deleted) return null;
      return { id: p.id, projectName: p.projectName, headSnapshotId: p.headSnapshotId, chunkCount: p.chunkCount, revision: p.revision, updatedAt: p.updatedAt };
    }),

    favorites: query(async (ctx) => {
      const { userId } = ctx.auth.requireIdentity();
      const rows = await ctx.db.asset_favorites.withIndex("by_owner", (r) => r.eq("owner", userId)).take(500);
      return rows.map((f) => ({ id: f.id, provider: f.provider, assetId: f.assetId, assetType: f.assetType, assetMetadata: f.assetMetadata }));
    }),

    licenseRecords: query(async (ctx, projectId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const rows = projectId
        ? await ctx.db.asset_license_records.withIndex("by_owner_project", (r) => r.eq("owner", userId).eq("projectId", projectId)).take(1000)
        : await ctx.db.asset_license_records.withIndex("by_owner", (r) => r.eq("owner", userId)).take(1000);
      return rows.map((l) => ({ id: l.id, projectId: l.projectId, assetId: l.assetId, provider: l.provider, creator: l.creator, licenseType: l.licenseType, sourceUrl: l.sourceUrl, attribution: l.attribution, downloadedAt: l.downloadedAt }));
    }),

    renderJobs: query(async (ctx) => {
      const { userId } = ctx.auth.requireIdentity();
      const rows = await ctx.db.render_jobs.withIndex("by_owner", (r) => r.eq("owner", userId)).order("desc").take(50);
      return rows.map((j) => ({ id: j.id, projectId: j.projectId, status: j.status, progress: j.progress, outputFormat: j.outputFormat, outputResolution: j.outputResolution, errorMessage: j.errorMessage, createdAt: j.createdAt, completedAt: j.completedAt }));
    }),
  },

  mutations: {
    upsertProfile: mutation(async (ctx, input: { name?: string; avatar?: string }) => {
      const { userId } = ctx.auth.requireIdentity();
      const name = clip(input?.name, 120);
      const avatar = typeof input?.avatar === "string" && /^https:\/\//.test(input.avatar) ? input.avatar.slice(0, 500) : "";
      const existing = await ctx.db.users.withIndex("by_owner", (r) => r.eq("owner", userId)).first();
      ctx.invalidate("me");
      if (existing) return ctx.db.users.update(existing.id, { name, avatar, email: ctx.auth.email ?? existing.email });
      return ctx.db.users.insert({ owner: userId, name, avatar, email: ctx.auth.email ?? "" });
    }),

    savePreferences: mutation(async (ctx, prefs: { theme?: string; defaultResolution?: string; defaultFrameRate?: number; language?: string; data?: string }) => {
      const { userId } = ctx.auth.requireIdentity();
      const values = {
        theme: prefs?.theme === "light" ? "light" : "dark",
        defaultResolution: ["480p", "720p", "1080p", "1440p", "4K"].includes(prefs?.defaultResolution ?? "") ? (prefs.defaultResolution as string) : "1080p",
        defaultFrameRate: [24, 25, 30, 50, 60].includes(prefs?.defaultFrameRate as number) ? (prefs.defaultFrameRate as number) : 30,
        language: prefs?.language === "id" ? "id" : "en",
        preferencesData: (() => { try { return JSON.stringify(JSON.parse(clip(prefs?.data, 8000) || "{}")); } catch { return "{}"; } })(),
      };
      const existing = await ctx.db.user_preferences.withIndex("by_owner", (r) => r.eq("owner", userId)).first();
      ctx.invalidate("me");
      if (existing) return ctx.db.user_preferences.update(existing.id, values);
      return ctx.db.user_preferences.insert({ owner: userId, ...values });
    }),

    /** Creates the cloud row for a local project (idempotent per clientId). */
    createProject: mutation(async (ctx, meta: ProjectMeta) => {
      const { userId } = ctx.auth.requireIdentity();
      const clientId = requireId(meta?.clientId, "project id");
      const existing = await ctx.db.projects.withIndex("by_owner_client", (r) => r.eq("owner", userId).eq("clientId", clientId)).first();
      ctx.invalidate("myProjects");
      if (existing && !existing.deleted) return { id: existing.id, revision: existing.revision, headSnapshotId: existing.headSnapshotId };
      if (existing) {
        await ctx.db.projects.update(existing.id, { deleted: false, ...cleanMeta(meta) });
        return { id: existing.id, revision: existing.revision, headSnapshotId: existing.headSnapshotId };
      }
      const count = await ctx.db.projects.withIndex("by_owner", (r) => r.eq("owner", userId)).count();
      if (count >= 500) throw new Error("Project limit reached (500). Delete old projects first.");
      const row = await ctx.db.projects.insert({ owner: userId, clientId, ...cleanMeta(meta) });
      return { id: row.id, revision: row.revision, headSnapshotId: "" };
    }),

    updateProjectMeta: mutation(async (ctx, projectId: string, meta: ProjectMeta) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      ctx.invalidate("myProjects", "projectHead");
      const m = cleanMeta({ ...p, ...meta, thumbnail: meta?.thumbnail ?? p.thumbnail });
      return ctx.db.projects.update(projectId, m);
    }),

    /** Uploads up to 2 chunks of a snapshot (gzip+base64 project JSON); realtime frames are ~100 KB max. */
    putSnapshotChunks: mutation(async (ctx, projectId: string, snapshotId: string, chunks: { part: number; data: string }[]) => {
      const { userId } = ctx.auth.requireIdentity();
      const sid = requireId(snapshotId, "snapshot id");
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      if (!Array.isArray(chunks) || chunks.length === 0 || chunks.length > 2) throw new Error("Send 1 or 2 chunks per call.");
      ctx.invalidate("__fvs_none__");
      for (const c of chunks) {
        const part = Math.floor(finite(c?.part, -1));
        if (part < 0 || part >= MAX_CHUNKS) throw new Error("Invalid chunk index.");
        if (typeof c.data !== "string" || c.data.length === 0 || c.data.length > CHUNK_MAX || !B64_RE.test(c.data)) throw new Error("Invalid chunk data.");
        const prev = await ctx.db.project_snapshots.withIndex("by_snapshot", (r) => r.eq("projectId", projectId).eq("snapshotId", sid).eq("part", part)).first();
        if (prev) await ctx.db.project_snapshots.update(prev.id, { data: c.data });
        else await ctx.db.project_snapshots.insert({ projectId, owner: userId, snapshotId: sid, part, data: c.data });
      }
      return { ok: true };
    }),

    /**
     * Makes a snapshot the project head. Detects conflicts: if the cloud
     * revision moved since `baseRevision` (another device saved), the commit is
     * refused unless `force` is set, and the client asks the user what to do.
     */
    commitSnapshot: mutation(async (ctx, projectId: string, input: { snapshotId: string; chunkCount: number; baseRevision: number; force?: boolean; label?: string; device?: string; inline?: string; sizeBytes?: number; meta?: ProjectMeta }) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId || p.deleted) throw new Error("Project not found.");
      const base = Math.floor(finite(input?.baseRevision, -1));
      if (!input?.force && base !== p.revision) {
        return { ok: false as const, conflict: true, serverRevision: p.revision, serverUpdatedAt: p.updatedAt, serverDevice: p.lastDevice };
      }
      const inline = typeof input.inline === "string" && input.inline.length <= INLINE_MAX && B64_RE.test(input.inline) ? input.inline : "";
      const sid = requireId(input.snapshotId, "snapshot id");
      const chunkCount = Math.floor(finite(input.chunkCount, 0, 0, MAX_CHUNKS));
      if (!inline) {
        if (chunkCount < 1) throw new Error("Snapshot has no data.");
        const stored = await ctx.db.project_snapshots.withIndex("by_snapshot", (r) => r.eq("projectId", projectId).eq("snapshotId", sid)).count();
        if (stored < chunkCount) throw new Error(`Snapshot incomplete (${stored}/${chunkCount} chunks). Retry the save.`);
      }
      const revision = p.revision + 1;
      const device = clip(input.device, 80);
      const sizeBytes = finite(input.sizeBytes, 0, 0, 1e9);
      const meta = input.meta ? cleanMeta({ ...p, ...input.meta, thumbnail: input.meta.thumbnail ?? p.thumbnail }) : {};
      await ctx.db.projects.update(projectId, {
        ...meta, projectData: inline, headSnapshotId: inline ? "" : sid, chunkCount: inline ? 0 : chunkCount,
        revision, lastDevice: device, sizeBytes,
      });
      await ctx.db.project_versions.insert({ projectId, owner: userId, snapshotId: inline ? `inline:${revision}` : sid, revision, label: clip(input.label, 120), sizeBytes, chunkCount, device });
      // Version history keeps the newest MAX_VERSIONS snapshots.
      const old = await ctx.db.project_versions.withIndex("by_project_rev", (r) => r.eq("projectId", projectId).lt("revision", revision - MAX_VERSIONS + 1)).take(5);
      for (const v of old) {
        if (!v.snapshotId.startsWith("inline:")) {
          const parts = await ctx.db.project_snapshots.withIndex("by_snapshot", (r) => r.eq("projectId", projectId).eq("snapshotId", v.snapshotId)).take(60);
          for (const part of parts) await ctx.db.project_snapshots.delete(part.id);
          if (parts.length === 60) continue; // finish on a later commit
        }
        await ctx.db.project_versions.delete(v.id);
      }
      if (inline) {
        // Keep inline versions restorable by storing them as a one-chunk snapshot.
        await ctx.db.project_snapshots.insert({ projectId, owner: userId, snapshotId: `inline-${revision}`, part: 0, data: inline });
        const lastVersion = await ctx.db.project_versions.withIndex("by_project_rev", (r) => r.eq("projectId", projectId).eq("revision", revision)).first();
        if (lastVersion) await ctx.db.project_versions.update(lastVersion.id, { snapshotId: `inline-${revision}`, chunkCount: 1 });
      }
      ctx.invalidate("myProjects", "projectHead", "projectVersions");
      return { ok: true as const, revision };
    }),

    /** Reads a snapshot (read-only; a mutation so large results stream over the realtime socket). */
    fetchSnapshot: mutation(async (ctx, projectId: string, snapshotId: string, fromPart: number, shareToken?: string) => {
      const { userId } = ctx.auth.requireIdentity();
      ctx.invalidate("__fvs_none__");
      const p = await ctx.db.projects.get(projectId);
      const allowed = p && !p.deleted && (p.owner === userId || (typeof shareToken === "string" && shareToken.length === 36 && p.shareToken === shareToken));
      if (!p || !allowed) throw new Error("Project not found.");
      if (snapshotId === "" || snapshotId === "inline") {
        return { parts: p.projectData ? [{ part: 0, data: p.projectData }] : [], done: true };
      }
      const sid = requireId(snapshotId, "snapshot id");
      const start = Math.max(0, Math.floor(finite(fromPart, 0)));
      const rows = await ctx.db.project_snapshots.withIndex("by_snapshot", (r) => r.eq("projectId", projectId).eq("snapshotId", sid).gte("part", start)).take(2);
      return { parts: rows.map((r) => ({ part: r.part, data: r.data })), done: rows.length < 2 };
    }),

    restoreVersion: mutation(async (ctx, projectId: string, snapshotId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      const sid = requireId(snapshotId, "snapshot id");
      const count = await ctx.db.project_snapshots.withIndex("by_snapshot", (r) => r.eq("projectId", projectId).eq("snapshotId", sid)).count();
      if (count === 0) throw new Error("That version is no longer available.");
      const revision = p.revision + 1;
      await ctx.db.projects.update(projectId, { headSnapshotId: sid, chunkCount: count, projectData: "", revision });
      await ctx.db.project_versions.insert({ projectId, owner: userId, snapshotId: sid, revision, label: "Restored version", sizeBytes: p.sizeBytes, chunkCount: count, device: "restore" });
      ctx.invalidate("myProjects", "projectHead", "projectVersions");
      return { revision };
    }),

    deleteProject: mutation(async (ctx, projectId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      await ctx.db.projects.update(projectId, { deleted: true, shareToken: "", projectData: "" });
      ctx.invalidate("myProjects", "projectHead");
      return { ok: true };
    }),

    /** Removes up to 200 rows of a deleted project's data per call. */
    purgeProjectRows: mutation(async (ctx, projectId: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      if (!p.deleted) throw new Error("Delete the project first.");
      ctx.invalidate("__fvs_none__");
      let budget = 200;
      const tables = ["project_snapshots", "project_versions", "project_assets", ...INDEX_TABLES] as const;
      for (const t of tables) {
        if (budget <= 0) break;
        const index = t === "project_versions" ? "by_project_rev" : "by_project";
        const rows = await ctx.db[t].withIndex(index, (r) => r.eq("projectId", projectId)).take(budget);
        for (const r of rows) await ctx.db[t].delete(r.id);
        budget -= rows.length;
      }
      if (budget > 0) await ctx.db.projects.delete(projectId);
      return { done: budget > 0 };
    }),

    setShare: mutation(async (ctx, projectId: string, enabled: boolean) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      const shareToken = enabled ? (p.shareToken || randomToken()) : "";
      await ctx.db.projects.update(projectId, { shareToken });
      ctx.invalidate("myProjects", "projectHead");
      return { shareToken };
    }),

    /**
     * Mirrors the timeline into the normalised tables (tracks, clips,
     * transitions, text and audio layers) so it can be queried server-side.
     * `reset` clears the table's rows for the project first (up to 300 per call).
     */
    syncIndex: mutation(async (ctx, projectId: string, table: string, reset: boolean, rows: Record<string, unknown>[]) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      if (!INDEX_TABLES.includes(table as IndexTable)) throw new Error("Unknown index table.");
      const t = table as IndexTable;
      ctx.invalidate("__fvs_none__");
      if (reset) {
        const existing = await ctx.db[t].withIndex("by_project", (r) => r.eq("projectId", projectId)).take(300);
        for (const r of existing) await ctx.db[t].delete(r.id);
        if (existing.length === 300) return { more: true };
      }
      if (!Array.isArray(rows) || rows.length > 80) throw new Error("Send at most 80 rows per call.");
      const S = (v: unknown, n = 200) => clip(v, n);
      const J = (v: unknown) => { const s = typeof v === "string" ? v : JSON.stringify(v ?? null); return s.length > 20000 ? s.slice(0, 20000) : s; };
      const N = (v: unknown) => finite(v, 0);
      for (const r of rows) {
        const base = { projectId, owner: userId };
        if (t === "timeline_tracks") await ctx.db.timeline_tracks.insert({ ...base, trackId: S(r.trackId, 80), trackName: S(r.trackName), trackType: S(r.trackType, 20), trackOrder: N(r.trackOrder), isLocked: r.isLocked === true, isMuted: r.isMuted === true });
        else if (t === "timeline_clips") await ctx.db.timeline_clips.insert({ ...base, clipId: S(r.clipId, 80), trackId: S(r.trackId, 80), assetId: S(r.assetId, 80), clipType: S(r.clipType, 20), startTime: N(r.startTime), endTime: N(r.endTime), sourceIn: N(r.sourceIn), sourceOut: N(r.sourceOut), transformData: J(r.transformData), effectData: J(r.effectData), keyframeData: J(r.keyframeData) });
        else if (t === "transitions") await ctx.db.transitions.insert({ ...base, transitionId: S(r.transitionId, 80), clipFromId: S(r.clipFromId, 80), clipToId: S(r.clipToId, 80), transitionType: S(r.transitionType, 60), duration: N(r.duration), settings: J(r.settings) });
        else if (t === "text_layers") await ctx.db.text_layers.insert({ ...base, clipId: S(r.clipId, 80), trackId: S(r.trackId, 80), textContent: S(r.textContent, 5000), fontFamily: S(r.fontFamily, 80), fontSize: N(r.fontSize), color: S(r.color, 40), animationData: J(r.animationData), positionData: J(r.positionData) });
        else await ctx.db.audio_layers.insert({ ...base, clipId: S(r.clipId, 80), trackId: S(r.trackId, 80), audioAssetId: S(r.audioAssetId, 80), volume: N(r.volume), fadeIn: N(r.fadeIn), fadeOut: N(r.fadeOut), effectsData: J(r.effectsData) });
      }
      return { more: false };
    }),

    upsertProjectAsset: mutation(async (ctx, projectId: string, a: Record<string, unknown>) => {
      const { userId } = ctx.auth.requireIdentity();
      const p = await ctx.db.projects.get(projectId);
      if (!p || p.owner !== userId) throw new Error("Project not found.");
      const assetId = requireId(a?.assetId, "asset id");
      const parts = Array.isArray(a?.storageParts) ? (a.storageParts as unknown[]).filter((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(x)).slice(0, 4000) : [];
      const values = {
        assetName: clip(a.assetName, 200) || "asset", assetType: clip(a.assetType, 20), sourceType: clip(a.sourceType, 20),
        sourceUrl: typeof a.sourceUrl === "string" && /^https:\/\//.test(a.sourceUrl) ? a.sourceUrl.slice(0, 2000) : "",
        storageId: JSON.stringify(parts), originalFilename: clip(a.originalFilename, 255), licenseType: clip(a.licenseType, 120),
        attribution: clip(a.attribution, 1000), metadata: (() => { try { return JSON.stringify(JSON.parse(clip(a.metadata, 8000) || "{}")); } catch { return "{}"; } })(),
      };
      const existing = await ctx.db.project_assets.withIndex("by_project_asset", (r) => r.eq("projectId", projectId).eq("assetId", assetId)).first();
      ctx.invalidate("projectAssets");
      if (existing) return ctx.db.project_assets.update(existing.id, values);
      return ctx.db.project_assets.insert({ projectId, owner: userId, assetId, ...values });
    }),

    toggleFavorite: mutation(async (ctx, provider: string, assetId: string, assetType: string, assetMetadata: string) => {
      const { userId } = ctx.auth.requireIdentity();
      const pv = clip(provider, 40);
      const aid = clip(assetId, 120);
      if (!pv || !aid) throw new Error("Invalid favourite.");
      const existing = await ctx.db.asset_favorites.withIndex("by_owner_asset", (r) => r.eq("owner", userId).eq("provider", pv).eq("assetId", aid)).first();
      ctx.invalidate("favorites");
      if (existing) {
        await ctx.db.asset_favorites.delete(existing.id);
        return { favorite: false };
      }
      const count = await ctx.db.asset_favorites.withIndex("by_owner", (r) => r.eq("owner", userId)).count();
      if (count >= 500) throw new Error("You can keep up to 500 favourites.");
      await ctx.db.asset_favorites.insert({ owner: userId, provider: pv, assetId: aid, assetType: clip(assetType, 20), assetMetadata: clip(assetMetadata, 6000) });
      return { favorite: true };
    }),

    recordLicense: mutation(async (ctx, rec: Record<string, unknown>) => {
      const { userId } = ctx.auth.requireIdentity();
      const values = {
        projectId: clip(rec?.projectId, 80), assetId: clip(rec?.assetId, 120), provider: clip(rec?.provider, 60), creator: clip(rec?.creator, 200),
        licenseType: clip(rec?.licenseType, 200), sourceUrl: typeof rec?.sourceUrl === "string" && /^https:\/\//.test(rec.sourceUrl) ? rec.sourceUrl.slice(0, 2000) : "",
        attribution: clip(rec?.attribution, 1000), downloadedAt: clip(rec?.downloadedAt, 40) || new Date().toISOString(),
      };
      if (!values.assetId) throw new Error("Invalid licence record.");
      const existing = await ctx.db.asset_license_records.withIndex("by_owner_project", (r) => r.eq("owner", userId).eq("projectId", values.projectId)).take(1000);
      const dup = existing.find((e) => e.assetId === values.assetId);
      ctx.invalidate("licenseRecords");
      if (dup) return ctx.db.asset_license_records.update(dup.id, values);
      return ctx.db.asset_license_records.insert({ owner: userId, ...values });
    }),

    createRenderJob: mutation(async (ctx, job: { projectId: string; outputFormat: string; outputResolution: string }) => {
      const { userId } = ctx.auth.requireIdentity();
      ctx.invalidate("renderJobs");
      return ctx.db.render_jobs.insert({ owner: userId, projectId: clip(job?.projectId, 80), status: "queued", outputFormat: clip(job?.outputFormat, 20), outputResolution: clip(job?.outputResolution, 20) });
    }),

    updateRenderJob: mutation(async (ctx, jobId: string, patch: { status?: string; progress?: number; errorMessage?: string; outputUrl?: string }) => {
      const { userId } = ctx.auth.requireIdentity();
      const job = await ctx.db.render_jobs.get(jobId);
      if (!job || job.owner !== userId) throw new Error("Render job not found.");
      const status = ["queued", "rendering", "paused", "completed", "failed", "cancelled"].includes(patch?.status ?? "") ? (patch.status as string) : job.status;
      ctx.invalidate("renderJobs");
      return ctx.db.render_jobs.update(jobId, {
        status, progress: finite(patch?.progress, job.progress, 0, 1), errorMessage: clip(patch?.errorMessage, 500),
        outputUrl: clip(patch?.outputUrl, 500), completedAt: ["completed", "failed", "cancelled"].includes(status) ? new Date().toISOString() : "",
      });
    }),

    clearRenderJobs: mutation(async (ctx) => {
      const { userId } = ctx.auth.requireIdentity();
      const rows = await ctx.db.render_jobs.withIndex("by_owner", (r) => r.eq("owner", userId)).take(200);
      for (const r of rows) if (r.status !== "rendering" && r.status !== "queued") await ctx.db.render_jobs.delete(r.id);
      ctx.invalidate("renderJobs");
      return { ok: true };
    }),
  },

  endpoints: {
    health: endpoint({ method: "GET", path: "/api/health" }, () => text("ok")),

    whoami: endpoint({ method: "GET", path: "/api/whoami" }, (ctx) => json({ userId: ctx.auth.userId, isGuest: ctx.auth.isGuest, isSignedIn: ctx.auth.isSignedIn }, { headers: { "cache-control": "no-store" } })),

    aiPlan: endpoint({ method: "POST", path: "/api/ai/plan" }, async (ctx, req) => {
      const userId = ctx.auth.userId;
      if (!userId) return httpError(401, "unauthorized", "Open the editor before using the AI assistant.");
      let body: { mode?: string; prompt?: string; context?: string };
      try { body = await req.json(); } catch { return httpError(400, "bad_request", "Invalid JSON body."); }
      const mode = (["edit", "script", "text2video"].includes(body.mode ?? "") ? body.mode : "edit") as AiMode;
      const prompt = clip(body.prompt, 12000).trim();
      if (!prompt) return httpError(400, "bad_request", "Write an instruction first.");
      if (!(await consumeRate(ctx, userId, "ai"))) return httpError(429, "rate_limited", "AI limit reached for this hour.");
      try {
        const plan = await runAi(ctx.env, mode, prompt, clip(body.context, 12000));
        return json({ plan }, { headers: { "cache-control": "no-store" } });
      } catch (e) {
        if (e instanceof AiError) return httpError(e.status, e.code, e.message);
        ctx.log.error("AI plan failed", { error: String(e) });
        return httpError(500, "ai_error", "The AI request failed.");
      }
    }),

    assetSearch: endpoint({ method: "POST", path: "/api/assets/search" }, async (ctx, req) => {
      const userId = ctx.auth.userId;
      if (!userId) return httpError(401, "unauthorized", "Open the editor before searching.");
      let sreq;
      try { sreq = parseSearchRequest(await req.json()); } catch (e) {
        return httpError(400, "bad_request", e instanceof Error ? e.message : "Invalid request.");
      }
      const key = `${sreq.provider}|${sreq.type}|${sreq.query.toLowerCase()}|${sreq.page}|${sreq.orientation}|${sreq.minWidth}`;
      const now = Date.now();
      const cached = (await ctx.db.search_cache.withIndex("by_key", (r) => r.eq("cacheKey", key)).first()) as { id: string; data: string; expiresAt: number } | null;
      if (cached && cached.expiresAt > now) return json({ items: JSON.parse(cached.data), cached: true });
      if (!(await consumeRate(ctx, userId, "search"))) return httpError(429, "rate_limited", "Search limit reached for this hour.");
      try {
        const items = await PROVIDERS[sreq.provider].run(ctx.env, sreq);
        const data = JSON.stringify(items);
        if (data.length < 60000) {
          if (cached) await ctx.db.search_cache.update(cached.id, { data, expiresAt: now + 3600_000 });
          else await ctx.db.search_cache.insert({ cacheKey: key, data, expiresAt: now + 3600_000 });
        }
        return json({ items, cached: false });
      } catch (e) {
        if (e instanceof ProviderError) return httpError(e.status, e.code, e.message);
        ctx.log.error("Asset search failed", { error: String(e) });
        return httpError(502, "provider_error", "The asset provider could not be reached.");
      }
    }),

    transcribe: endpoint({ method: "POST", path: "/api/transcribe" }, async (ctx, req) => {
      const userId = ctx.auth.userId;
      if (!userId) return httpError(401, "unauthorized", "Open the editor before transcribing.");
      const lang = req.query.get("lang") === "id" ? "id" : "en";
      const mime = (req.headers.get("content-type") ?? "audio/webm").split(";")[0].trim();
      if (!/^audio\/(webm|ogg|wav|x-wav|mpeg|mp4)$/.test(mime)) return httpError(415, "unsupported_media", "Send audio/webm, audio/ogg or audio/wav.");
      const bytes = await req.bytes();
      if (bytes.length < 100) return httpError(400, "bad_request", "Audio chunk is empty.");
      if (!(await consumeRate(ctx, userId, "stt"))) return httpError(429, "rate_limited", "Transcription limit reached for this hour.");
      try {
        const words = await transcribe(ctx.env, bytes, mime, lang);
        return json({ words }, { headers: { "cache-control": "no-store" } });
      } catch (e) {
        if (e instanceof SttError) return httpError(e.status, e.code, e.message);
        ctx.log.error("Transcription failed", { error: String(e) });
        return httpError(502, "stt_error", "Transcription failed.");
      }
    }),
  },
});

/** Fixed-window rate limiter stored in the database (write endpoints only). */
async function consumeRate(ctx: { db: MutationDbContext }, owner: string, bucket: string): Promise<boolean> {
  const rule = RATE_LIMITS[bucket];
  const now = Date.now();
  const row = (await ctx.db.rate_limits.withIndex("by_owner_bucket", (r) => r.eq("owner", owner).eq("bucket", bucket)).first()) as
    | { id: string; windowStart: number; count: number }
    | null;
  if (!row || now - row.windowStart > rule.windowMs) {
    if (row) await ctx.db.rate_limits.update(row.id, { windowStart: now, count: 1 });
    else await ctx.db.rate_limits.insert({ owner, bucket, windowStart: now, count: 1 });
    return true;
  }
  if (row.count >= rule.limit) return false;
  await ctx.db.rate_limits.update(row.id, { count: row.count + 1 });
  return true;
}
