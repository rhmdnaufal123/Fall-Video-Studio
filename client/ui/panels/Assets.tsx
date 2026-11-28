import { useEffect, useMemo, useState } from "preact/hooks";
import { Download, ExternalLink, FileAudio, FileVideo, Image as ImageIcon, Plus, Star, Trash2, Upload, Wand2, Pause, Play } from "lucide-preact";
import { createClient } from "@spacefast/zero/client";
import type app from "../../../server/index";
import { removeAsset } from "../../../shared/edits";
import { type AssetRef, uid } from "../../../shared/model";
import { GENERATED_SOUNDS, MUSIC_CATEGORIES, SFX_CATEGORIES } from "../../../shared/presets/audio";
import { TEXT_TEMPLATES } from "../../../shared/presets/text-templates";
import { TRANSITIONS } from "../../../shared/presets/transitions";
import { generateSound } from "../../engine/audio/generate";
import { addAssetToTimeline, addGeneratedSound, audio, importFiles, media } from "../../state/editor";
import { cloudApi } from "../../state/cloud";
import { store, useStore } from "../../state/store";
import { idb } from "../../storage/idb";
import { type StockHit, audioCleanup, autoColorClips, autoEdit, autoReframe, autoSubtitle, beatSync, buildFromStoryboard, detectScenesAndSplit, downloadStock, exportSubtitles, importSubtitleFile, removeSilence, runFollowUps, searchStock, suggestTransitions, addSfxCategory } from "../../ai/tools";
import { type EditPlan, type Storyboard, applyPlan, localPlan, localStoryboard, projectContext, sanitizePlan, sanitizeStoryboard } from "../../ai/plan";
import { authenticatedFetch } from "@spacefast/zero/client";
import { t } from "../i18n";
import { Btn, Chips, Field, Progress, Select, Toggle, download, fmtBytes, fmtDur, pickFiles } from "../primitives";

const api = createClient<typeof app>();

export function MediaPanel() {
  const project = useStore((s) => s.project);
  const uploads = useStore((s) => s.uploads);
  const [drag, setDrag] = useState(false);
  const [filter, setFilter] = useState<"all" | "video" | "image" | "audio">("all");
  const assets = Object.values(project.assets).filter((a) => a.type !== "lut" && (filter === "all" || a.type === filter));
  const used = new Set(Object.values(project.clips).map((c) => c.assetId));
  const doImport = async () => { const files = await pickFiles("video/*,image/*,audio/*,.mkv,.mov,.cube"); if (files.length) await importFiles(files); };
  return (
    <div style={{ position: "relative", minHeight: "100%" }}
      onDragOver={(e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer?.files.length) void importFiles(Array.from(e.dataTransfer.files)); }}>
      <Btn variant="primary" full onClick={() => void doImport()}><Upload size={15} />{t("Import media")}</Btn>
      <div class="small muted" style={{ margin: "6px 0 8px" }}>MP4 · MOV · WebM · MKV* · JPG · PNG · WebP · SVG · MP3 · WAV · AAC · OGG · .cube LUT. Files stay on this device (IndexedDB/OPFS) and upload to Spacefast Storage in chunks when cloud sync runs.</div>
      <Chips items={[{ id: "all", label: "All" }, { id: "video", label: "Video" }, { id: "image", label: "Images" }, { id: "audio", label: "Audio" }]} value={filter} onChange={setFilter} />
      {assets.length === 0 && <div class="empty"><b>{t("Drop media here or click Import")}</b>Drag files from your computer onto this panel or directly onto the timeline.</div>}
      <div class="grid">
        {assets.map((a) => {
          const missing = media.missing.has(a.id);
          return (
            <div class="card" draggable title={`${a.name} — drag to the timeline or press +`} onDragStart={(e) => { e.dataTransfer?.setData("application/x-fvs-asset", a.id); }}
              onDblClick={() => addAssetToTimeline(a.id)}>
              <div class="th" style={a.thumb ? { backgroundImage: `url(${a.thumb})` } : undefined}>
                {!a.thumb && (a.type === "audio" ? <FileAudio size={22} /> : a.type === "video" ? <FileVideo size={22} /> : <ImageIcon size={22} />)}
                {a.duration > 0 && <span class="badge" style={{ position: "absolute", bottom: "4px", right: "4px" }}>{fmtDur(a.duration)}</span>}
              </div>
              <div class="nm">{a.name}</div>
              <div class="meta">
                {a.width > 0 && <span>{a.width}×{a.height}</span>}<span>{fmtBytes(a.size)}</span>
                {missing && <span class="badge err">missing</span>}
                {a.cloud?.complete && <span class="badge ok">cloud</span>}
                {uploads[a.id] !== undefined && <span class="badge acc">↑{Math.round(uploads[a.id] * 100)}%</span>}
                {a.license && <span class={`badge ${a.license.commercialUse === "allowed" ? "ok" : a.license.commercialUse === "restricted" ? "warn" : ""}`}>{a.license.provider}</span>}
                {used.has(a.id) && <span class="badge">in use</span>}
              </div>
              <div class="acts">
                <Btn icon sm title="Add to timeline at end" onClick={() => addAssetToTimeline(a.id)}><Plus size={13} /></Btn>
                {missing && <Btn icon sm title="Relink: choose the original file again" onClick={async () => { const [f] = await pickFiles("*/*", false); if (f) { await media.register(a, f); store.toast(`Relinked ${a.name}`, "success"); } }}><Upload size={12} /></Btn>}
                <Btn icon sm title="Remove from project" onClick={() => { if (!used.has(a.id) || confirm(`"${a.name}" is used on the timeline. Remove it and its clips?`)) store.commit((p) => removeAsset(p, a.id)); }}><Trash2 size={12} /></Btn>
              </div>
            </div>
          );
        })}
      </div>
      {drag && <div class="drop-overlay">{t("Drop media here or click Import")}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Online asset library
// ---------------------------------------------------------------------------

const PROVIDER_INFO: Record<string, { name: string; types: ("video" | "image" | "audio")[]; site: string }> = {
  pexels: { name: "Pexels", types: ["video", "image"], site: "https://www.pexels.com/" },
  pixabay: { name: "Pixabay", types: ["video", "image"], site: "https://pixabay.com/" },
  unsplash: { name: "Unsplash", types: ["image"], site: "https://unsplash.com/" },
  freesound: { name: "Freesound", types: ["audio"], site: "https://freesound.org/" },
};

const DIRECTORY: { name: string; url: string; search: string; kinds: string; note: string }[] = [
  { name: "Mixkit", url: "https://mixkit.co/", search: "https://mixkit.co/free-stock-video/?q=", kinds: "Videos · Music · SFX · Templates", note: "No public API — browse, download, then import." },
  { name: "Videvo", url: "https://www.videvo.net/", search: "https://www.videvo.net/search/?q=", kinds: "Videos · Motion graphics · Music", note: "Mixed free/premium licences — check each item." },
  { name: "Coverr", url: "https://coverr.co/", search: "https://coverr.co/s?q=", kinds: "Videos", note: "Free stock video; API requires a partner key." },
  { name: "LottieFiles", url: "https://lottiefiles.com/", search: "https://lottiefiles.com/search?q=", kinds: "Animated icons · Motion graphics", note: "Export as MP4/WebM/GIF from LottieFiles, then import." },
  { name: "SVG Repo", url: "https://www.svgrepo.com/", search: "https://www.svgrepo.com/vectors/", kinds: "Vector icons", note: "Download SVG and import; scripts in SVGs are rejected." },
  { name: "Google Fonts", url: "https://fonts.google.com/", search: "https://fonts.google.com/?query=", kinds: "Fonts", note: "51 families are built into the Text inspector." },
];

interface Download { id: string; title: string; progress: number; status: "downloading" | "done" | "error"; error?: string }

export function StockPanel({ initialType }: { initialType: "video" | "image" | "audio" }) {
  const caps = api.useQuery("capabilities");
  const favorites = api.useQuery("favorites");
  const [type, setType] = useState(initialType);
  const providers = Object.entries(PROVIDER_INFO).filter(([, v]) => v.types.includes(type));
  const [provider, setProvider] = useState(providers[0]?.[0] ?? "pexels");
  const [q, setQ] = useState("");
  const [orientation, setOrientation] = useState("");
  const [minWidth, setMinWidth] = useState(0);
  const [sort, setSort] = useState<"relevance" | "duration" | "resolution">("relevance");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<StockHit[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<"search" | "favorites" | "recent" | "downloads" | "directory">("search");
  const [recent, setRecent] = useState<StockHit[]>([]);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [preview, setPreview] = useState<StockHit | null>(null);
  useEffect(() => { setType(initialType); }, [initialType]);
  useEffect(() => { if (!PROVIDER_INFO[provider]?.types.includes(type)) setProvider(providers[0]?.[0] ?? "pexels"); }, [type]);
  useEffect(() => { void idb.get<StockHit[]>("kv", "stock-recent").then((r) => setRecent(r ?? [])); }, []);
  const configured = caps?.providers?.[provider as keyof typeof caps.providers];

  const run = async (pg = 1) => {
    if (!q.trim()) return;
    setLoading(true); setError(""); setPage(pg);
    try {
      const res = await searchStock(provider, q, type, { page: pg, orientation, minWidth });
      setItems(pg === 1 ? res : [...items, ...res]);
      if (!res.length && pg === 1) setError("No results.");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setLoading(false); }
  };
  const sorted = useMemo(() => {
    const list = [...items];
    if (sort === "duration") list.sort((a, b) => a.duration - b.duration);
    if (sort === "resolution") list.sort((a, b) => b.width * b.height - a.width * a.height);
    return list;
  }, [items, sort]);
  const fetchAsset = async (hit: StockHit, addToTimeline: boolean) => {
    const id = uid("dl");
    setDownloads((d) => [{ id, title: hit.title, progress: 0, status: "downloading" }, ...d]);
    try {
      const asset = await downloadStock(hit, (f) => setDownloads((d) => d.map((x) => (x.id === id ? { ...x, progress: f } : x))));
      setDownloads((d) => d.map((x) => (x.id === id ? { ...x, progress: 1, status: "done" } : x)));
      const next = [hit, ...recent.filter((r) => r.id !== hit.id)].slice(0, 30);
      setRecent(next);
      void idb.put("kv", "stock-recent", next);
      if (asset) {
        void cloudApi.current?.recordLicense({ projectId: store.project.id, assetId: asset.id, provider: hit.provider, creator: hit.creator, licenseType: hit.license, sourceUrl: hit.pageUrl, attribution: hit.attribution, downloadedAt: new Date().toISOString() }).catch(() => undefined);
        if (addToTimeline) addAssetToTimeline(asset.id);
        store.toast(`Added “${hit.title}” (${hit.license}). Attribution recorded in Licenses.`, "success");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setDownloads((d) => d.map((x) => (x.id === id ? { ...x, status: "error", error: msg } : x)));
      store.toast(msg, "error", 9000);
    }
  };
  const favIds = new Set((favorites ?? []).map((f) => `${f.provider}:${f.assetId}`));
  const Card = ({ hit }: { hit: StockHit }) => (
    <div class="card" title={`${hit.title} — ${hit.license}`}>
      <div class="th" style={{ backgroundImage: hit.thumb ? `url(${hit.thumb})` : undefined, backgroundSize: hit.type === "audio" ? "contain" : "cover" }} onClick={() => setPreview(hit)}>
        {hit.type === "audio" && !hit.thumb && <FileAudio size={22} />}
        {hit.duration > 0 && <span class="badge" style={{ position: "absolute", bottom: "4px", right: "4px" }}>{fmtDur(hit.duration)}</span>}
      </div>
      <div class="nm">{hit.title}</div>
      <div class="meta">
        <span>{PROVIDER_INFO[hit.provider]?.name}</span>{hit.width > 0 && <span>{hit.width}×{hit.height}</span>}
        <span class={`badge ${hit.commercialUse === "allowed" ? "ok" : hit.commercialUse === "restricted" ? "warn" : ""}`}>{hit.license}</span>
      </div>
      <div class="acts">
        <Btn icon sm title="Favourite" active={favIds.has(`${hit.provider}:${hit.id}`)} onClick={() => void cloudApi.current?.toggleFavorite(hit.provider, hit.id, hit.type, JSON.stringify(hit).slice(0, 5900))}><Star size={12} /></Btn>
        <Btn icon sm title="Download to project" onClick={() => void fetchAsset(hit, false)}><Download size={12} /></Btn>
        <Btn icon sm title="Add to timeline" onClick={() => void fetchAsset(hit, true)}><Plus size={12} /></Btn>
      </div>
    </div>
  );
  return (
    <>
      <Chips items={[{ id: "search", label: "Search" }, { id: "favorites", label: `Favourites${favorites?.length ? ` (${favorites.length})` : ""}` }, { id: "recent", label: "Recent" }, { id: "downloads", label: `Downloads${downloads.length ? ` (${downloads.length})` : ""}` }, { id: "directory", label: "More sources" }]} value={view} onChange={setView} />
      {view === "search" && (
        <>
          <div class="row" style={{ marginBottom: "6px" }}>
            <Select value={type} onChange={setType} options={[{ value: "video", label: "Videos" }, { value: "image", label: "Images" }, { value: "audio", label: "Audio / SFX" }]} />
            <Select value={provider} onChange={setProvider} options={providers.map(([k, v]) => ({ value: k, label: v.name }))} />
          </div>
          {caps && !configured && <div class="plan-op small">{PROVIDER_INFO[provider]?.name} is not configured on this server. The administrator sets the API key server-side (see Settings → API configuration). Keys are never sent to the browser.</div>}
          <form class="row" style={{ marginBottom: "6px" }} onSubmit={(e) => { e.preventDefault(); void run(1); }}>
            <input class="input" placeholder={type === "audio" ? "e.g. whoosh, horror ambience, rain" : "e.g. heart surgery, city night, ocean"} value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
            <Btn variant="primary" disabled={loading || !q.trim()} onClick={() => void run(1)}>{loading ? "…" : t("Search")}</Btn>
          </form>
          {type !== "audio" && (
            <div class="row" style={{ marginBottom: "8px" }}>
              <Select value={orientation} onChange={setOrientation} options={[{ value: "", label: "Any orientation" }, { value: "landscape", label: "Landscape" }, { value: "portrait", label: "Portrait" }, { value: "square", label: "Square" }]} />
              <Select value={minWidth} onChange={setMinWidth} options={[{ value: 0, label: "Any size" }, { value: 1280, label: "≥ 720p" }, { value: 1920, label: "≥ 1080p" }, { value: 3840, label: "4K" }]} />
              <Select value={sort} onChange={setSort} options={[{ value: "relevance", label: "Relevance" }, { value: "duration", label: "Duration" }, { value: "resolution", label: "Resolution" }]} />
            </div>
          )}
          {error && <div class="plan-op small" style={{ color: "#ff8a95" }}>{error}</div>}
          <div class="grid">{sorted.map((h) => <Card hit={h} />)}</div>
          {items.length > 0 && <Btn sm full variant="ghost" disabled={loading} onClick={() => void run(page + 1)}>Load more</Btn>}
          <div class="tiny muted" style={{ marginTop: "8px" }}>Results come from the providers' official APIs through this app's server. Check each item's licence before commercial use or redistribution.</div>
        </>
      )}
      {view === "favorites" && <div class="grid">{(favorites ?? []).map((f) => { try { return <Card hit={JSON.parse(f.assetMetadata) as StockHit} />; } catch { return null; } })}{!favorites?.length && <div class="empty">No favourites yet — use ☆ on a search result.</div>}</div>}
      {view === "recent" && <div class="grid">{recent.map((h) => <Card hit={h} />)}{!recent.length && <div class="empty">Downloaded assets appear here.</div>}</div>}
      {view === "downloads" && (
        <div>{downloads.map((d) => <div class="plan-op"><div class="row"><span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{d.title}</span><span class={`badge ${d.status === "done" ? "ok" : d.status === "error" ? "err" : "acc"}`}>{d.status}</span></div><Progress value={d.progress} />{d.error && <div class="tiny" style={{ color: "#ff8a95", marginTop: "4px" }}>{d.error}</div>}</div>)}{!downloads.length && <div class="empty">No downloads in this session.</div>}</div>
      )}
      {view === "directory" && (
        <div>
          {DIRECTORY.map((d) => (
            <div class="plan-op">
              <div class="row"><b style={{ flex: 1 }}>{d.name}</b><a class="btn sm" href={q ? d.search + encodeURIComponent(q) : d.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={12} />Open</a></div>
              <div class="small muted">{d.kinds} — {d.note}</div>
            </div>
          ))}
        </div>
      )}
      {preview && (
        <div class="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) setPreview(null); }}>
          <div class="modal sm"><header><h2>{preview.title}</h2><Btn sm variant="ghost" onClick={() => setPreview(null)}>Close</Btn></header>
            <div class="mbody">
              {preview.type === "video" ? <video src={preview.previewUrl} controls autoPlay muted playsInline style={{ width: "100%", borderRadius: "8px" }} /> : preview.type === "audio" ? <audio src={preview.previewUrl} controls autoPlay style={{ width: "100%" }} /> : <img src={preview.previewUrl} style={{ width: "100%", borderRadius: "8px" }} alt="" />}
              <table class="table" style={{ marginTop: "10px" }}><tbody>
                <tr><th>Provider</th><td>{PROVIDER_INFO[preview.provider]?.name}</td></tr><tr><th>Creator</th><td>{preview.creator}</td></tr>
                <tr><th>Licence</th><td>{preview.license} {preview.licenseUrl && <a href={preview.licenseUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#ffb08a" }}>terms</a>}</td></tr>
                <tr><th>Attribution</th><td>{preview.attribution}</td></tr><tr><th>Source</th><td><a href={preview.pageUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#ffb08a" }}>{preview.pageUrl}</a></td></tr>
                {preview.width > 0 && <tr><th>Resolution</th><td>{preview.width}×{preview.height}</td></tr>}
              </tbody></table>
            </div>
            <footer><Btn onClick={() => { void fetchAsset(preview, false); setPreview(null); }}><Download size={13} />Download</Btn><Btn variant="primary" onClick={() => { void fetchAsset(preview, true); setPreview(null); }}><Plus size={13} />{t("Add to project")}</Btn></footer>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Built-in sound library
// ---------------------------------------------------------------------------

export function SoundPanel({ kind }: { kind: "music" | "sfx" }) {
  const cats = kind === "music" ? MUSIC_CATEGORIES : SFX_CATEGORIES;
  const [cat, setCat] = useState("All");
  const [playing, setPlaying] = useState<string | null>(null);
  const [mode, setMode] = useState<"library" | "online">("library");
  const list = GENERATED_SOUNDS.filter((s) => s.kind === kind && (cat === "All" || s.category === cat));
  const preview = async (id: string) => {
    if (playing === id) { audio.stop(); setPlaying(null); return; }
    setPlaying(id);
    const buf = await generateSound(id);
    const ctx = audio.ensureContext();
    await ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => setPlaying((p) => (p === id ? null : p));
    src.start();
    setTimeout(() => { try { src.stop(); } catch { /* ended */ } }, Math.min(12, buf.duration) * 1000);
  };
  return (
    <>
      <Chips items={[{ id: "library", label: "Built-in library" }, { id: "online", label: "Freesound" }]} value={mode} onChange={setMode} />
      {mode === "online" ? <StockPanel initialType="audio" /> : (
        <>
          <div class="small muted" style={{ marginBottom: "8px" }}>{kind === "music" ? `${list.length} music beds in ${MUSIC_CATEGORIES.length} moods` : `${GENERATED_SOUNDS.filter((s) => s.kind === "sfx").length} sound effects`} synthesised in your browser — free for any use.</div>
          <Chips items={["All", ...cats].map((c) => ({ id: c, label: c }))} value={cat} onChange={setCat} />
          {list.map((s) => (
            <div class="row" style={{ padding: "6px 4px", borderBottom: "1px solid var(--line)" }}>
              <Btn icon sm onClick={() => void preview(s.id)} title="Preview">{playing === s.id ? <Pause size={13} /> : <Play size={13} />}</Btn>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div><div class="tiny muted">{s.category} · {fmtDur(s.seconds)}</div></div>
              <Btn icon sm title="Add at playhead" onClick={() => void addGeneratedSound(s.id)}><Plus size={13} /></Btn>
            </div>
          ))}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// AI tools
// ---------------------------------------------------------------------------

export function AiPanel() {
  const caps = api.useQuery("capabilities");
  const lang = useStore((s) => s.language);
  const project = useStore((s) => s.project);
  const [mode, setMode] = useState<"prompt" | "script" | "text2video" | "auto" | "smart" | "subtitles">("prompt");
  const [prompt, setPrompt] = useState("");
  const [plan, setPlan] = useState<EditPlan | null>(null);
  const [board, setBoard] = useState<Storyboard | null>(null);
  const [busy, setBusy] = useState(false);
  const [targetSec, setTargetSec] = useState(60);
  const [provider, setProvider] = useState("pexels");
  const [useStock, setUseStock] = useState(true);
  const [subLang, setSubLang] = useState<"id" | "en">(lang);
  const [subTpl, setSubTpl] = useState("clean-subtitle");
  const [subMode, setSubMode] = useState<"plain" | "word-highlight" | "karaoke" | "word-pop">("word-highlight");
  const [autoMusic, setAutoMusic] = useState("Cinematic");
  const [autoSubs, setAutoSubs] = useState(false);
  const videos = Object.values(project.assets).filter((a) => a.type === "video");
  const [autoSel, setAutoSel] = useState<string[]>([]);

  const callAi = async (m: "edit" | "script" | "text2video", text: string): Promise<unknown | null> => {
    if (!caps?.ai) return null;
    const res = await authenticatedFetch("/api/ai/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: m, prompt: text, context: projectContext(store.project, store.get().selection) }) });
    const j = (await res.json().catch(() => ({}))) as { plan?: unknown; message?: string };
    if (!res.ok) { store.toast(`AI service: ${j.message ?? res.status}. Using the local planner.`, "warning", 7000); return null; }
    return j.plan ?? null;
  };
  const makePlan = async () => {
    setBusy(true);
    try {
      const raw = await callAi("edit", prompt);
      setPlan(raw ? sanitizePlan(raw) : localPlan(prompt));
    } finally { setBusy(false); }
  };
  const approve = async () => {
    if (!plan) return;
    const r = applyPlan(store.project, plan, store.get().selection);
    store.commit(r.project);
    setPlan(null);
    store.toast(`Applied: ${r.applied.join(" · ")}`, "success", 8000);
    if (r.followUps.length) await runFollowUps(r.followUps);
  };
  const makeBoard = async (m: "script" | "text2video") => {
    setBusy(true);
    try {
      const raw = await callAi(m, m === "text2video" ? `${prompt}\nTarget duration: ${targetSec} seconds.` : prompt);
      setBoard(raw ? sanitizeStoryboard(raw, lang) : localStoryboard(prompt, { language: /\b(dan|yang|dengan|untuk|adalah|jantung)\b/i.test(prompt) ? "id" : lang, targetSeconds: m === "text2video" ? targetSec : undefined, mood: prompt }));
    } finally { setBusy(false); }
  };
  const run = async (fn: () => Promise<unknown> | unknown, ok: (r: unknown) => string) => {
    setBusy(true);
    try { const r = await fn(); store.toast(ok(r), "success", 6000); } catch (e) { store.toast(e instanceof Error ? e.message : String(e), "error", 8000); } finally { setBusy(false); store.set({ busy: null }); }
  };
  const examples = lang === "id"
    ? ["Tambahkan efek cinematic pada semua klip", "Buat transisi zoom pada setiap pergantian scene", "Tambahkan subtitle dengan gaya modern", "Buat warna video lebih gelap dan dramatis", "Sinkronkan transisi dengan beat musik", "Buat opening video seperti trailer film"]
    : ["Add a cinematic effect to all clips", "Add zoom transitions on every scene change", "Add modern-style subtitles", "Make the colours darker and more dramatic", "Sync transitions to the music beat", "Make the opening look like a movie trailer"];
  return (
    <>
      <div class="plan-op small">{caps?.ai ? <span class="badge ok">Claude connected</span> : <span class="badge warn">Local planner</span>} {caps?.ai ? "AI requests go through this app's server; the key never reaches the browser." : "No AI key on the server — the built-in rule-based planner handles common commands (English & Indonesian)."}</div>
      <Chips items={[{ id: "prompt", label: "Prompt editing" }, { id: "text2video", label: "Text to video" }, { id: "script", label: "Script to video" }, { id: "auto", label: "Auto edit" }, { id: "subtitles", label: "Subtitles" }, { id: "smart", label: "Smart tools" }]} value={mode} onChange={(m) => { setMode(m); setPlan(null); setBoard(null); }} />
      {(mode === "prompt" || mode === "script" || mode === "text2video") && (
        <>
          <textarea class="input" rows={mode === "script" ? 8 : 4} placeholder={mode === "prompt" ? examples[0] : mode === "script" ? (lang === "id" ? "Tempel naskah Anda di sini…" : "Paste your script here…") : (lang === "id" ? "Buat video cinematic 60 detik tentang jantung manusia, footage medis, teks animasi, transisi modern, musik suspense, subtitle bahasa Indonesia." : "A 60-second cinematic video about the human heart with medical footage, animated text, modern transitions, suspense music and subtitles.")}
            value={prompt} onInput={(e) => setPrompt((e.currentTarget as HTMLTextAreaElement).value)} />
          {mode === "prompt" && <div class="chips" style={{ marginTop: "6px" }}>{examples.map((ex) => <button type="button" class="chip" onClick={() => setPrompt(ex)}>{ex}</button>)}</div>}
          {mode === "text2video" && <div style={{ marginTop: "6px" }}><Field label={`Target duration: ${targetSec}s`}><input type="range" min={10} max={300} step={5} value={targetSec} onInput={(e) => setTargetSec(Number((e.currentTarget as HTMLInputElement).value))} /></Field></div>}
          {mode !== "prompt" && (
            <div class="row" style={{ margin: "6px 0" }}>
              <Toggle on={useStock} label="Search stock footage" onChange={setUseStock} />
              {useStock && <Select value={provider} onChange={setProvider} options={[{ value: "pexels", label: "Pexels" }, { value: "pixabay", label: "Pixabay" }]} />}
            </div>
          )}
          <Btn variant="primary" full disabled={busy || !prompt.trim()} onClick={() => void (mode === "prompt" ? makePlan() : makeBoard(mode))}><Wand2 size={14} />{busy ? "Working…" : mode === "prompt" ? "Preview changes" : "Create storyboard"}</Btn>
        </>
      )}
      {plan && (
        <div style={{ marginTop: "10px" }}>
          <div class="small" style={{ marginBottom: "6px" }}><b>{plan.source === "ai" ? "AI plan" : "Local plan"}:</b> {plan.summary}</div>
          {plan.operations.map((op) => <div class="plan-op"><code>{op.op}</code> → {op.target} {op.args.map((a) => <span class="badge" style={{ marginLeft: "4px" }}>{a.key}={a.value}</span>)}<div class="tiny muted">{op.reason}</div></div>)}
          <div class="row"><Btn full onClick={() => setPlan(null)}>Discard</Btn><Btn variant="primary" full disabled={!plan.operations.length} onClick={() => void approve()}>Approve & apply</Btn></div>
          <div class="tiny muted" style={{ marginTop: "4px" }}>Nothing changes until you approve. You can undo afterwards (Ctrl+Z).</div>
        </div>
      )}
      {board && (
        <div style={{ marginTop: "10px" }}>
          <div class="small" style={{ marginBottom: "6px" }}><b>Storyboard:</b> {board.title} · {board.scenes.length} scenes · {board.scenes.reduce((a, s) => a + s.duration, 0).toFixed(1)}s · music: {board.music}</div>
          {board.scenes.map((s, i) => (
            <div class="plan-op">
              <div class="row"><b>#{i + 1}</b><span class="badge">{s.duration}s</span><span class="badge acc">{s.visualQuery}</span>{s.transition && <span class="badge">{s.transition}</span>}{s.sfx && <span class="badge">{s.sfx}</span>}</div>
              <div class="small" style={{ marginTop: "4px" }}>{s.narration}</div>
              {s.onScreenText && <div class="tiny muted">On screen: “{s.onScreenText}” ({s.textTemplate})</div>}
            </div>
          ))}
          <div class="row"><Btn full onClick={() => setBoard(null)}>Discard</Btn><Btn variant="primary" full disabled={busy} onClick={() => void run(() => buildFromStoryboard(board, { provider, useStock: useStock && !!caps?.providers?.[provider as "pexels"] }), () => "Draft timeline created — every clip is editable.").then(() => setBoard(null))}>Build timeline</Btn></div>
          {useStock && caps && !caps.providers?.[provider as "pexels"] && <div class="tiny muted" style={{ marginTop: "4px" }}>Stock search is not configured on the server; scenes will use editable placeholders.</div>}
        </div>
      )}
      {mode === "auto" && (
        <>
          <div class="small muted" style={{ margin: "6px 0" }}>Select source videos. Auto edit detects scenes, skips silent/empty parts, keeps the strongest segments, orders them, adds transitions, music and optional subtitles.</div>
          {videos.length === 0 && <div class="empty">Import some videos in the Media panel first.</div>}
          {videos.map((v) => <div class="row" style={{ padding: "4px 0" }}><Toggle on={autoSel.includes(v.id)} label={`${v.name} (${fmtDur(v.duration)})`} onChange={(on) => setAutoSel(on ? [...autoSel, v.id] : autoSel.filter((x) => x !== v.id))} /></div>)}
          <Field label={`Target length: ${targetSec}s`}><input type="range" min={10} max={300} step={5} value={targetSec} onInput={(e) => setTargetSec(Number((e.currentTarget as HTMLInputElement).value))} /></Field>
          <div class="row" style={{ marginBottom: "8px" }}><Select value={autoMusic} onChange={setAutoMusic} options={[{ value: "", label: "No music" }, ...MUSIC_CATEGORIES.map((m) => ({ value: m, label: m }))]} /><Toggle on={autoSubs} label="Subtitles" onChange={setAutoSubs} /></div>
          <Btn variant="primary" full disabled={busy || !autoSel.length} onClick={() => void run(() => autoEdit(autoSel, { targetSeconds: targetSec, music: autoMusic, subtitles: autoSubs, language: lang }), () => "Auto edit draft created.")}><Wand2 size={14} />Create draft</Btn>
        </>
      )}
      {mode === "subtitles" && (
        <>
          <div class="cols2" style={{ marginTop: "6px" }}>
            <Field label="Language"><Select value={subLang} onChange={setSubLang} options={[{ value: "id", label: "Bahasa Indonesia" }, { value: "en", label: "English" }]} /></Field>
            <Field label="Style"><Select value={subMode} onChange={setSubMode} options={[{ value: "plain", label: "Plain" }, { value: "word-highlight", label: "Word highlight" }, { value: "karaoke", label: "Karaoke" }, { value: "word-pop", label: "Animated (word pop)" }]} /></Field>
          </div>
          <Field label="Template"><Select value={subTpl} onChange={setSubTpl} options={TEXT_TEMPLATES.filter((x) => /caption|subtitle/i.test(x.name) || x.category === "Social Media").map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Btn variant="primary" full disabled={busy || !caps?.stt} onClick={() => void run(() => autoSubtitle(subLang, subTpl, subMode), (n) => `${n} captions created with automatic timing.`)}><Wand2 size={14} />Auto subtitle</Btn>
          {!caps?.stt && <div class="tiny muted" style={{ marginTop: "4px" }}>Speech-to-text is not configured on the server (STT_PROVIDER + key). You can still import SRT/VTT below.</div>}
          <div class="row" style={{ marginTop: "8px" }}>
            <Btn sm full onClick={async () => { const [f] = await pickFiles(".srt,.vtt,text/vtt", false); if (f) await run(() => importSubtitleFile(f, subTpl), (n) => `${n} subtitle cues imported.`); }}>Import SRT/VTT</Btn>
            <Btn sm full onClick={() => { try { download(new Blob([exportSubtitles("srt")], { type: "text/plain" }), `${project.name}.srt`); } catch (e) { store.toast(String(e instanceof Error ? e.message : e), "warning"); } }}>Export SRT</Btn>
            <Btn sm full onClick={() => { try { download(new Blob([exportSubtitles("vtt")], { type: "text/vtt" }), `${project.name}.vtt`); } catch (e) { store.toast(String(e instanceof Error ? e.message : e), "warning"); } }}>Export VTT</Btn>
          </div>
        </>
      )}
      {mode === "smart" && (
        <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
          <Btn full disabled={busy} onClick={() => void run(() => removeSilence(-40), (n) => `${n} silent parts removed.`)}>Silence removal</Btn>
          <Btn full disabled={busy} onClick={() => void run(detectScenesAndSplit, (n) => `${n} scene cuts detected and split.`)}>Scene detection (split clips)</Btn>
          <Btn full disabled={busy} onClick={() => void run(() => beatSync("flash-cut"), () => "Beat sync done.")}>Beat sync (cut on the beat)</Btn>
          <Btn full disabled={busy} onClick={() => void run(() => autoColorClips(store.get().selection), (n) => `Auto colour corrected ${n} clip(s).`)}>Auto colour correction</Btn>
          <div class="row"><span class="lbl" style={{ flex: 1 }}>Auto reframe / smart crop</span>{["9:16", "1:1", "4:5", "16:9"].map((a) => <Btn sm disabled={busy} onClick={() => void run(() => autoReframe(a), () => `Reframed to ${a}.`)}>{a}</Btn>)}</div>
          <Btn full disabled={busy} onClick={() => void run(() => audioCleanup(store.get().selection), (n) => `Audio cleanup chain added to ${n} clip(s).`)}>Audio cleanup (noise, rumble, de-ess, level)</Btn>
          <Btn full disabled={busy} onClick={() => void run(() => audioCleanup(store.get().selection, true), (n) => `Voice enhancement on ${n} clip(s).`)}>Voice enhancement</Btn>
          <Btn full disabled={busy} onClick={() => void run(suggestTransitions, (n) => `Suggested transitions added on ${n} cut(s).`)}>Suggested transitions</Btn>
          <Btn full disabled={busy} onClick={() => void run(() => addSfxCategory("Whoosh", "cuts"), (n) => `Whoosh SFX added on ${n} transition(s).`)}>Suggested sound effects (whoosh on transitions)</Btn>
          <div class="tiny muted">Background removal needs a segmentation model and is not included; use Chroma Key (Video tab) or Luma Key (Effects) instead.</div>
          <div class="tiny muted">Transitions available: {TRANSITIONS.length}.</div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// License manager
// ---------------------------------------------------------------------------

export function LicensePanel() {
  const project = useStore((s) => s.project);
  const records = api.useQuery("licenseRecords", project.id);
  const local = Object.values(project.assets).filter((a) => a.license);
  const used = new Set(Object.values(project.clips).map((c) => c.assetId));
  const credits = local.filter((a) => used.has(a.id) && a.license?.attribution).map((a) => a.license!.attribution).join("\n");
  return (
    <>
      <div class="small muted" style={{ marginBottom: "8px" }}>Licence information for every external or generated asset. “Free” does not always mean free for commercial use or redistribution — check each licence.</div>
      <table class="table">
        <thead><tr><th>Asset</th><th>Provider / creator</th><th>Licence</th><th>Use</th></tr></thead>
        <tbody>
          {local.map((a) => (
            <tr>
              <td>{a.name}<div class="tiny muted">{new Date(a.license!.downloadedAt).toLocaleDateString()}{used.has(a.id) ? " · in project" : ""}</div></td>
              <td>{a.license!.provider}<div class="tiny muted">{a.license!.creator}</div></td>
              <td>{a.license!.licenseType}{a.license!.sourceUrl && <div><a class="tiny" href={a.license!.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#ffb08a" }}>source</a></div>}</td>
              <td><span class={`badge ${a.license!.commercialUse === "allowed" ? "ok" : a.license!.commercialUse === "restricted" ? "warn" : ""}`}>{a.license!.commercialUse}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {local.length === 0 && <div class="empty">No external assets yet.</div>}
      {records && records.length > 0 && <div class="tiny muted" style={{ marginTop: "8px" }}>{records.length} licence record(s) stored in your Spacefast account for this project.</div>}
      <div style={{ marginTop: "10px" }}>
        <div class="lbl" style={{ marginBottom: "4px" }}>Credits / attribution text</div>
        <textarea class="input" rows={5} readOnly value={credits || "No attribution required by the assets in use."} />
        <div class="row" style={{ marginTop: "6px" }}>
          <Btn sm onClick={() => void navigator.clipboard?.writeText(credits)}>Copy</Btn>
          <Btn sm onClick={() => download(new Blob([JSON.stringify(local.map((a) => ({ asset: a.name, ...a.license, usedInProject: used.has(a.id) })), null, 2)], { type: "application/json" }), `${project.name}-licenses.json`)}>Export licence report</Btn>
        </div>
      </div>
    </>
  );
}
