// Advanced end-to-end checks: extra export formats, AI planner, text-to-video,
// sound library, keyframes, cross-device cloud open and conflict detection.
// Usage: node e2e/run-e2e-advanced.mjs [port] [fixturesDir]   (sf dev must be running)
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const port = process.argv[2] ?? "4173";
const fixtures = process.argv[3] ?? join(tmpdir(), "fvs-fixtures");
const out = join(tmpdir(), "fvs-e2e-out");
mkdirSync(out, { recursive: true });

function devUrl() {
  const dir = join(tmpdir(), `spacefast-zero-dev-${process.getuid?.() ?? "user"}`);
  for (const f of readdirSync(dir)) {
    const j = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (j.origin.endsWith(`:${port}`)) return `${j.origin}/#zero-dev-capability=${j.capability}`;
  }
  throw new Error(`No sf dev server on port ${port}`);
}
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", (d) => void d.accept());
  await page.goto(devUrl());
  await page.waitForSelector(".fvs", { timeout: 30000 });
  await page.waitForTimeout(2500);
  return { ctx, page };
}

const { page } = await open();
// Fresh project + media.
await page.click("button[title^='New']");
await page.click(".modal footer button:has-text('Create')");
await page.waitForTimeout(600);
const name = `E2E ${Date.now()}`;
await page.fill(".top input.input", name);
await page.keyboard.press("Enter");
await page.click(".rail button:has-text('Media')");
const chooser = page.waitForEvent("filechooser");
await page.click("button:has-text('Import media')");
await (await chooser).setFiles(["clipA.webm", "clipB.webm", "voice.wav"].map((f) => join(fixtures, f)));
await page.waitForFunction(() => document.querySelectorAll(".pbody .card").length >= 3, null, { timeout: 30000 });
for (const n of ["clipA.webm", "clipB.webm"]) await page.locator(`.pbody .card:has-text('${n}')`).dblclick();
await page.waitForTimeout(800);

// AI prompt editing (local planner, Indonesian).
await page.click(".rail button:has-text('AI Tools')");
await page.fill(".pbody textarea", "Tambahkan efek cinematic pada semua klip dan buat warna lebih gelap dan dramatis");
await page.click(".pbody button:has-text('Preview changes')");
await page.waitForSelector(".pbody .plan-op code");
const ops = await page.locator(".pbody .plan-op code").count();
const fxBefore = await page.locator(".clip .fx").count();
await page.click(".pbody button:has-text('Approve')");
await page.waitForTimeout(800);
const fxAfter = await page.locator(".clip .fx").count();
check("AI prompt editing: plan previewed then applied", ops >= 2 && fxAfter > fxBefore, `${ops} ops; fx badges ${fxBefore}→${fxAfter}`);

// Sound library: add generated SFX.
await page.click(".rail button:has-text('Sound FX')");
await page.waitForTimeout(300);
const audioBefore = await page.locator(".clip.k-sfx, .clip.k-audio").count();
await page.locator(".pbody .row:has-text('Whoosh Fast') button[title='Add at playhead']").click();
await page.waitForFunction((n) => document.querySelectorAll(".clip.k-sfx, .clip.k-audio").length > n, audioBefore, { timeout: 20000 });
check("Generated sound effect added", true);

// Keyframes: select first video clip, add position keyframe, move playhead, change value.
await page.locator(".clip.k-video").first().click();
await page.click(".tabs button:has-text('Video')");
await page.locator(".slider:has-text('Opacity') .kfbtn").click();
await page.waitForTimeout(300);
const kf = await page.locator(".clip .kf").count();
check("Keyframe added from inspector", kf >= 1, `${kf} diamonds`);
await page.click(".tabs button:has-text('Animation')");
await page.waitForTimeout(300);
check("Graph editor shows keyframed property", (await page.locator("canvas.graph").count()) >= 1);

// Exports: GIF, WAV, MP3.
for (const fmt of ["gif", "wav", "mp3"]) {
  await page.click("button:has-text('Export')");
  await page.waitForSelector(".modal");
  await page.locator(".modal select").nth(0).selectOption(fmt);
  if (fmt === "gif") await page.locator(".modal select").nth(1).selectOption("480p");
  const dl = page.waitForEvent("download", { timeout: 300000 });
  await page.click(".modal footer button:has-text('Add to render queue')");
  const file = join(out, `export.${fmt}`);
  await (await dl).saveAs(file);
  let probe = "";
  try { probe = execSync(`ffprobe -v error -show_entries stream=codec_name,width,height,duration -of compact "${file}"`).toString().trim(); } catch (e) { probe = String(e).slice(0, 200); }
  const ok = fmt === "gif" ? /codec_name=gif/.test(probe) : fmt === "wav" ? /codec_name=pcm_s16le/.test(probe) : /codec_name=mp3/.test(probe);
  check(`Export ${fmt.toUpperCase()}`, ok, probe.replace(/\n/g, " | "));
  await page.click(".modal header button[aria-label='Close']");
}

// Unconfigured server keys produce clear messages (not crashes).
const sttMsg = await page.evaluate(async () => { const r = await fetch("/api/transcribe?lang=id", { method: "POST", headers: { "content-type": "audio/wav" }, body: new Uint8Array(2000) }); return `${r.status} ${(await r.json()).error}`; });
check("Auto subtitle without STT key reports configuration", /503 stt_not_configured/.test(sttMsg), sttMsg);
const searchMsg = await page.evaluate(async () => { const r = await fetch("/api/assets/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "pixabay", query: "ocean", type: "video" }) }); return `${r.status} ${(await r.json()).error}`; });
check("Stock search without key reports configuration", /503 provider_not_configured/.test(searchMsg), searchMsg);

// Text to video with the local storyboard (placeholders when stock is not configured).
await page.click(".rail button:has-text('AI Tools')");
await page.click(".pbody .chip:has-text('Text to video')");
await page.fill(".pbody textarea", "Jantung manusia bekerja tanpa henti. Setiap detak memompa darah ke seluruh tubuh. Jaga kesehatan jantung Anda.");
await page.click(".pbody button:has-text('Create storyboard')");
await page.waitForSelector(".pbody .plan-op:has-text('#1')");
const scenes = await page.locator(".pbody .plan-op:has-text('#')").count();
const clipsBefore = await page.locator(".clip").count();
await page.click(".pbody button:has-text('Build timeline')");
await page.waitForFunction((n) => document.querySelectorAll(".clip").length > n + 3, clipsBefore, { timeout: 60000 });
await page.waitForTimeout(4000);
const captions = await page.evaluate(() => Object.values(window.__fvs.store.project.clips).filter((c) => c.kind === "text").length);
check("Text to video builds storyboard timeline with captions", scenes >= 3 && captions >= 3, `${scenes} scenes, ${captions} text clips`);

// Save to cloud explicitly and wait.
await page.keyboard.press("Control+s");
await page.waitForFunction(() => document.querySelector(".top")?.textContent?.includes("Synced"), null, { timeout: 30000 });
await page.waitForTimeout(6000); // background media upload
const localClipCount = await page.evaluate(() => Object.keys(window.__fvs.store.project.clips).length);
check("Cloud sync status reaches Synced", true);

// Cross-device: a fresh browser profile (empty IndexedDB) opens the project from the cloud.
const dev2 = await open();
await dev2.page.click("button[title^='Open']");
await dev2.page.click(".modal button:has-text('Cloud library')");
await dev2.page.waitForSelector(`.modal .card:has-text('${name}')`, { timeout: 20000 });
await dev2.page.locator(`.modal .card:has-text('${name}')`).click();
await dev2.page.waitForFunction((n) => Object.keys(window.__fvs.store.project.clips).length === n, localClipCount, { timeout: 60000 }).catch(() => undefined);
const remoteClips = await dev2.page.evaluate(() => Object.keys(window.__fvs.store.project.clips).length);
check("Cross-device: project opened from cloud with same timeline", remoteClips === localClipCount, `${remoteClips}/${localClipCount} clips`);
await dev2.page.waitForTimeout(5000);
const missing = await dev2.page.evaluate(() => [...document.querySelectorAll(".badge")].filter((b) => b.textContent === "missing").length);
await dev2.page.click(".rail button:has-text('Media')");
await dev2.page.waitForTimeout(500);
const missing2 = await dev2.page.locator(".pbody .badge.err:has-text('missing')").count();
check("Cross-device: media downloaded from Spacefast Storage", missing2 === 0, `missing badges: ${missing2 || missing}`);

// Conflict: device 2 edits and saves, device 1 (stale revision) saves → conflict dialog.
await dev2.page.fill(".top input.input", `${name} (edited on device 2)`);
await dev2.page.keyboard.press("Enter");
await dev2.page.keyboard.press("Control+s");
await dev2.page.waitForFunction(() => document.querySelector(".top")?.textContent?.includes("Synced"), null, { timeout: 30000 });
await page.locator(".clip.k-video").first().click();
await page.keyboard.press("Control+d");
await page.keyboard.press("Control+s");
await page.waitForSelector(".modal:has-text('Sync conflict')", { timeout: 30000 }).catch(() => undefined);
check("Conflict detected between devices", await page.locator(".modal:has-text('Sync conflict')").isVisible());
if (await page.locator(".modal:has-text('Sync conflict')").isVisible()) {
  await page.click(".modal footer button:has-text('Keep my version')");
  await page.waitForFunction(() => document.querySelector(".top")?.textContent?.includes("Synced"), null, { timeout: 30000 }).catch(() => undefined);
  check("Conflict resolved (keep mine)", (await page.locator(".top").textContent()).includes("Synced"));
}

check("No uncaught page errors", page.errors.length === 0 && dev2.page.errors.length === 0, [...page.errors, ...dev2.page.errors].slice(0, 3).join(" | "));
await page.screenshot({ path: join(out, "advanced.png") });
writeFileSync(join(out, "results-advanced.json"), JSON.stringify(results, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
