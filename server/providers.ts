// Online asset providers. Runs on the server so API keys stay in ctx.env and
// never reach the browser. Only official, documented APIs are called:
//   Pexels   https://www.pexels.com/api/documentation/
//   Pixabay  https://pixabay.com/api/docs/
//   Freesound https://freesound.org/docs/api/
//   Unsplash https://unsplash.com/documentation
// Providers without a public search API (Mixkit, Videvo, Coverr, LottieFiles,
// SVG Repo) are offered as directory links in the client instead.

export interface StockItem {
  id: string;
  provider: string;
  type: "video" | "image" | "audio";
  title: string;
  thumb: string;
  previewUrl: string;
  downloadUrl: string;
  width: number;
  height: number;
  duration: number;
  format: string;
  creator: string;
  creatorUrl: string;
  pageUrl: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  commercialUse: "allowed" | "restricted" | "unknown";
  tags: string;
}

export interface SearchRequest {
  provider: string;
  query: string;
  type: "video" | "image" | "audio";
  page: number;
  orientation: "" | "landscape" | "portrait" | "square";
  minWidth: number;
}

export class ProviderError extends Error {
  constructor(message: string, public status = 502, public code = "provider_error") {
    super(message);
  }
}

type Env = Record<string, string | undefined>;

const PER_PAGE = 20;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", ...headers } });
  if (res.status === 401 || res.status === 403) throw new ProviderError("The provider rejected the API key. Check the key in the server environment.", 502, "provider_auth");
  if (res.status === 429) throw new ProviderError("The provider rate limit was reached. Try again in a minute.", 429, "provider_rate_limited");
  if (!res.ok) throw new ProviderError(`The provider returned HTTP ${res.status}.`, 502);
  return res.json();
}

function need(env: Env, key: string, provider: string): string {
  const v = env[key];
  if (!v) throw new ProviderError(`${provider} is not configured. Set ${key} on the server (sf env set ${key} --value-from-stdin).`, 503, "provider_not_configured");
  return v;
}

const s = (v: unknown, max = 500): string => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "");
const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

async function pexels(env: Env, r: SearchRequest): Promise<StockItem[]> {
  const key = need(env, "PEXELS_API_KEY", "Pexels");
  const params = new URLSearchParams({ query: r.query, per_page: String(PER_PAGE), page: String(r.page) });
  if (r.orientation) params.set("orientation", r.orientation);
  const auth = { authorization: key };
  if (r.type === "video") {
    const j = (await getJson(`https://api.pexels.com/videos/search?${params}`, auth)) as { videos?: Record<string, unknown>[] };
    return (j.videos ?? []).map((v) => {
      const files = ((v.video_files as Record<string, unknown>[]) ?? []).filter((f) => s(f.file_type) === "video/mp4");
      files.sort((a, b) => n(a.width) - n(b.width));
      const target = files.find((f) => n(f.width) >= Math.max(r.minWidth, 1280)) ?? files[files.length - 1] ?? {};
      const preview = files.find((f) => n(f.width) >= 480) ?? target;
      const user = (v.user as Record<string, unknown>) ?? {};
      return {
        id: `pexels-v-${s(v.id)}`, provider: "pexels", type: "video", title: s(v.url).split("/").filter(Boolean).pop()?.replace(/-\d+$/, "").replace(/-/g, " ") || "Pexels video",
        thumb: s(v.image, 2000), previewUrl: s(preview.link, 2000), downloadUrl: s(target.link, 2000), width: n(target.width), height: n(target.height),
        duration: n(v.duration), format: "MP4", creator: s(user.name), creatorUrl: s(user.url, 2000), pageUrl: s(v.url, 2000),
        license: "Pexels License", licenseUrl: "https://www.pexels.com/license/", attribution: `Video by ${s(user.name)} on Pexels`,
        commercialUse: "allowed", tags: "",
      } satisfies StockItem;
    });
  }
  const j = (await getJson(`https://api.pexels.com/v1/search?${params}`, auth)) as { photos?: Record<string, unknown>[] };
  return (j.photos ?? []).map((p) => {
    const src = (p.src as Record<string, unknown>) ?? {};
    return {
      id: `pexels-p-${s(p.id)}`, provider: "pexels", type: "image", title: s(p.alt) || "Pexels photo", thumb: s(src.medium, 2000),
      previewUrl: s(src.large, 2000), downloadUrl: s(src.large2x, 2000) || s(src.original, 2000), width: n(p.width), height: n(p.height), duration: 0,
      format: "JPEG", creator: s(p.photographer), creatorUrl: s(p.photographer_url, 2000), pageUrl: s(p.url, 2000),
      license: "Pexels License", licenseUrl: "https://www.pexels.com/license/", attribution: `Photo by ${s(p.photographer)} on Pexels`,
      commercialUse: "allowed", tags: "",
    } satisfies StockItem;
  });
}

async function pixabay(env: Env, r: SearchRequest): Promise<StockItem[]> {
  const key = need(env, "PIXABAY_API_KEY", "Pixabay");
  const params = new URLSearchParams({ key, q: r.query.slice(0, 100), per_page: String(PER_PAGE), page: String(r.page), safesearch: "true" });
  if (r.orientation === "landscape") params.set("orientation", "horizontal");
  if (r.orientation === "portrait") params.set("orientation", "vertical");
  if (r.minWidth) params.set("min_width", String(r.minWidth));
  if (r.type === "video") {
    const j = (await getJson(`https://pixabay.com/api/videos/?${params}`)) as { hits?: Record<string, unknown>[] };
    return (j.hits ?? []).map((h) => {
      const vids = (h.videos as Record<string, Record<string, unknown>>) ?? {};
      const best = vids.large?.url ? vids.large : vids.medium?.url ? vids.medium : vids.small ?? {};
      const small = vids.small ?? best;
      return {
        id: `pixabay-v-${s(h.id)}`, provider: "pixabay", type: "video", title: s(h.tags) || "Pixabay video",
        thumb: s(small.thumbnail, 2000) || s(best.thumbnail, 2000), previewUrl: s(small.url, 2000), downloadUrl: s(best.url, 2000),
        width: n(best.width), height: n(best.height), duration: n(h.duration), format: "MP4", creator: s(h.user),
        creatorUrl: `https://pixabay.com/users/${s(h.user)}-${s(h.user_id)}/`, pageUrl: s(h.pageURL, 2000),
        license: "Pixabay Content License", licenseUrl: "https://pixabay.com/service/license-summary/",
        attribution: `Video by ${s(h.user)} from Pixabay`, commercialUse: "allowed", tags: s(h.tags),
      } satisfies StockItem;
    });
  }
  params.set("image_type", "all");
  const j = (await getJson(`https://pixabay.com/api/?${params}`)) as { hits?: Record<string, unknown>[] };
  return (j.hits ?? []).map((h) => ({
    id: `pixabay-p-${s(h.id)}`, provider: "pixabay", type: "image", title: s(h.tags) || "Pixabay image", thumb: s(h.previewURL, 2000),
    previewUrl: s(h.webformatURL, 2000), downloadUrl: s(h.largeImageURL, 2000), width: n(h.imageWidth), height: n(h.imageHeight), duration: 0,
    format: s(h.largeImageURL).split(".").pop()?.toUpperCase() ?? "JPG", creator: s(h.user), creatorUrl: `https://pixabay.com/users/${s(h.user)}-${s(h.user_id)}/`,
    pageUrl: s(h.pageURL, 2000), license: "Pixabay Content License", licenseUrl: "https://pixabay.com/service/license-summary/",
    attribution: `Image by ${s(h.user)} from Pixabay`, commercialUse: "allowed", tags: s(h.tags),
  } satisfies StockItem));
}

function freesoundLicense(url: string): { name: string; commercial: StockItem["commercialUse"] } {
  if (url.includes("/zero/")) return { name: "CC0 1.0", commercial: "allowed" };
  if (url.includes("/by-nc/")) return { name: "CC BY-NC", commercial: "restricted" };
  if (url.includes("/by/")) return { name: "CC BY", commercial: "allowed" };
  if (url.includes("sampling+")) return { name: "Sampling+", commercial: "restricted" };
  return { name: url ? url : "See Freesound page", commercial: "unknown" };
}

async function freesound(env: Env, r: SearchRequest): Promise<StockItem[]> {
  const token = need(env, "FREESOUND_API_KEY", "Freesound");
  const params = new URLSearchParams({
    query: r.query, page: String(r.page), page_size: String(PER_PAGE), token,
    fields: "id,name,duration,username,license,previews,images,url,type,tags,samplerate,channels",
  });
  const j = (await getJson(`https://freesound.org/apiv2/search/text/?${params}`)) as { results?: Record<string, unknown>[] };
  return (j.results ?? []).map((x) => {
    const prev = (x.previews as Record<string, unknown>) ?? {};
    const img = (x.images as Record<string, unknown>) ?? {};
    const lic = freesoundLicense(s(x.license, 300));
    return {
      id: `freesound-${s(x.id)}`, provider: "freesound", type: "audio", title: s(x.name), thumb: s(img.waveform_m, 2000),
      // HQ previews are downloadable without OAuth; original files require OAuth2 per Freesound's API terms.
      previewUrl: s(prev["preview-hq-mp3"], 2000), downloadUrl: s(prev["preview-hq-mp3"], 2000), width: 0, height: 0, duration: n(x.duration),
      format: "MP3 (preview)", creator: s(x.username), creatorUrl: `https://freesound.org/people/${s(x.username)}/`, pageUrl: s(x.url, 2000),
      license: lic.name, licenseUrl: s(x.license, 300), attribution: `"${s(x.name)}" by ${s(x.username)} (freesound.org) — ${lic.name}`,
      commercialUse: lic.commercial, tags: Array.isArray(x.tags) ? (x.tags as unknown[]).slice(0, 8).join(", ") : "",
    } satisfies StockItem;
  });
}

async function unsplash(env: Env, r: SearchRequest): Promise<StockItem[]> {
  const key = need(env, "UNSPLASH_ACCESS_KEY", "Unsplash");
  const params = new URLSearchParams({ query: r.query, page: String(r.page), per_page: String(PER_PAGE) });
  if (r.orientation === "landscape" || r.orientation === "portrait") params.set("orientation", r.orientation);
  if (r.orientation === "square") params.set("orientation", "squarish");
  const j = (await getJson(`https://api.unsplash.com/search/photos?${params}`, { authorization: `Client-ID ${key}`, "accept-version": "v1" })) as { results?: Record<string, unknown>[] };
  return (j.results ?? []).map((p) => {
    const urls = (p.urls as Record<string, unknown>) ?? {};
    const user = (p.user as Record<string, unknown>) ?? {};
    const links = (p.links as Record<string, unknown>) ?? {};
    const ulinks = (user.links as Record<string, unknown>) ?? {};
    return {
      id: `unsplash-${s(p.id)}`, provider: "unsplash", type: "image", title: s(p.alt_description) || s(p.description) || "Unsplash photo",
      thumb: s(urls.small, 2000), previewUrl: s(urls.regular, 2000), downloadUrl: s(urls.full, 2000), width: n(p.width), height: n(p.height),
      duration: 0, format: "JPEG", creator: s(user.name), creatorUrl: s(ulinks.html, 2000), pageUrl: s(links.html, 2000),
      license: "Unsplash License", licenseUrl: "https://unsplash.com/license", attribution: `Photo by ${s(user.name)} on Unsplash`,
      commercialUse: "allowed", tags: s(links.download_location, 2000),
    } satisfies StockItem;
  });
}

export const PROVIDERS: Record<string, { types: StockItem["type"][]; envKey: string; run: (env: Env, r: SearchRequest) => Promise<StockItem[]> }> = {
  pexels: { types: ["video", "image"], envKey: "PEXELS_API_KEY", run: pexels },
  pixabay: { types: ["video", "image"], envKey: "PIXABAY_API_KEY", run: pixabay },
  freesound: { types: ["audio"], envKey: "FREESOUND_API_KEY", run: freesound },
  unsplash: { types: ["image"], envKey: "UNSPLASH_ACCESS_KEY", run: unsplash },
};

export function parseSearchRequest(body: unknown): SearchRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const provider = s(b.provider, 40);
  if (!PROVIDERS[provider]) throw new ProviderError(`Unknown provider "${provider}".`, 400, "bad_request");
  const query = s(b.query, 120).trim();
  if (!query) throw new ProviderError("Enter a search term.", 400, "bad_request");
  const type = (["video", "image", "audio"].includes(b.type as string) ? b.type : PROVIDERS[provider].types[0]) as SearchRequest["type"];
  if (!PROVIDERS[provider].types.includes(type)) throw new ProviderError(`${provider} does not provide ${type} assets.`, 400, "bad_request");
  const orientation = (["landscape", "portrait", "square"].includes(b.orientation as string) ? b.orientation : "") as SearchRequest["orientation"];
  return { provider, query, type, page: Math.max(1, Math.min(50, Math.floor(n(b.page) || 1))), orientation, minWidth: Math.max(0, Math.min(8000, Math.floor(n(b.minWidth)))) };
}
