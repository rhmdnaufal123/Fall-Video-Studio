// End-to-end test of FALL VIDEO STUDIO against a running `sf dev` server.
// Usage: npm run dev   (in another terminal)   then   node e2e/run-e2e.ts [port] [fixturesDir]
// Requires Playwright + Chromium and (for fixtures) ffmpeg.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
  throw new Error(`No sf dev server found on port ${port}`);
}

function ensureFixtures() {
  if (existsSync(join(fixtures, "clipA.webm"))) return;
  mkdirSync(fixtures, { recursive: true });
  const ff = (args) => execSync(`ffmpeg -loglevel error -y ${args}`, { cwd: fixtures });
  ff(`-f lavfi -i "testsrc2=size=640x360:rate=30:duration=4" -f lavfi -i "sine=frequency=440:duration=4" -c:v libvpx-vp9 -b:v 600k -c:a libopus -shortest clipA.webm`);
  ff(`-f lavfi -i "mandelbrot=size=640x360:rate=30" -t 4 -f lavfi -i "sine=frequency=660:duration=4" -c:v libvpx-vp9 -b:v 600k -c:a libopus -shortest clipB.webm`);
  ff(`-f lavfi -i "smptebars=size=800x600" -frames:v 1 still.png`);
  ff(`-f lavfi -i "sine=frequency=220:duration=6" voice.wav`);
}

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

ensureFixtures();
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => void d.accept());
await page.goto(devUrl());
await page.waitForSelector(".fvs", { timeout: 30000 });
await page.waitForTimeout(3000);

const previewStats = () => page.evaluate(() => {
  const c = document.querySelector("canvas.out");
  if (!c) return null;
  const t = document.createElement("canvas"); t.width = 64; t.height = 36;
  const g = t.getContext("2d"); g.drawImage(c, 0, 0, 64, 36);
  const d = g.getImageData(0, 0, 64, 36).data;
  let sum = 0, nonBlack = 0;
  for (let i = 0; i < d.length; i += 4) { const l = d[i] + d[i + 1] + d[i + 2]; sum += l; if (l > 30) nonBlack++; }
  return { mean: sum / (d.length / 4) / 3, nonBlack };
});

// 1. Template → project
await page.click(".rail button:has-text('Templates')");
await page.waitForTimeout(500);
await page.locator(".card").first().click();
await page.waitForTimeout(2500);
const clipsAfterTpl = await page.locator(".clip").count();
check("Video template loads as editable project", clipsAfterTpl >= 3, `${clipsAfterTpl} clips`);
await page.keyboard.press("Space");
await page.waitForTimeout(1500);
await page.keyboard.press("Space");
const s1 = await previewStats();
check("Preview renders template frame", !!s1 && s1.nonBlack > 200, JSON.stringify(s1));
const time1 = await page.locator(".tc").first().textContent();
check("Playback advances time", time1 !== "00:00:00:00", time1);

// 2. New empty project + import
await page.evaluate(() => { document.querySelector("button[title^='New']")?.click(); });
await page.waitForSelector(".modal");
await page.click(".modal footer button:has-text('Create')");
await page.waitForTimeout(800);
await page.click(".rail button:has-text('Media')");
const chooser = page.waitForEvent("filechooser");
await page.click("button:has-text('Import media')");
const fc = await chooser;
await fc.setFiles(["clipA.webm", "clipB.webm", "still.png", "voice.wav"].map((f) => join(fixtures, f)));
await page.waitForFunction(() => document.querySelectorAll(".pbody .card").length >= 4, null, { timeout: 30000 });
check("Import video, image and audio", true, `${await page.locator(".pbody .card").count()} assets`);

// 3. Add to timeline (double-click adds at end of the matching track)
for (const name of ["clipA.webm", "clipB.webm", "voice.wav"]) await page.locator(`.pbody .card:has-text('${name}')`).dblclick();
await page.waitForTimeout(1200);
const clipCount = await page.locator(".clip").count();
check("Clips added to multi-track timeline", clipCount >= 3, `${clipCount} clips`);

// 4. Transition between the two videos: select first video clip, apply Cross Dissolve.
await page.locator(".clip.k-video").first().click();
await page.click(".rail button:has-text('Transitions')");
await page.waitForTimeout(400);
await page.locator(".card:has-text('Cross Dissolve')").first().click();
await page.waitForTimeout(500);
check("Transition applied between clips", (await page.locator(".trans").count()) === 1);

// 5. Effect on selected clip
await page.locator(".clip.k-video").nth(1).click();
await page.click(".rail button:has-text('Effects')");
await page.waitForTimeout(300);
await page.locator(".card:has-text('Vintage')").first().click();
await page.waitForTimeout(500);
check("Effect added to clip", (await page.locator(".clip .fx:has-text('fx 1')").count()) >= 1);

// 6. Split at playhead (S) and undo
const ruler = await page.locator(".ruler").boundingBox();
await page.mouse.click(ruler.x + 120, ruler.y + 8);
const before = await page.locator(".clip").count();
await page.locator(".clip.k-video").first().click();
await page.keyboard.press("s");
await page.waitForTimeout(300);
const afterSplit = await page.locator(".clip").count();
check("Split clip", afterSplit === before + 1, `${before} → ${afterSplit}`);
await page.keyboard.press("Control+z");
await page.waitForTimeout(300);
check("Undo restores", (await page.locator(".clip").count()) === before);

// 7. Text template
await page.click(".rail button:has-text('Text')");
await page.waitForTimeout(400);
await page.locator(".card:has-text('Cinematic Title')").first().click();
await page.waitForTimeout(800);
check("Text template added", (await page.locator(".clip.k-text").count()) >= 2);

// 8. Preview at a frame with video
await page.mouse.click(ruler.x + 160, ruler.y + 8);
await page.waitForTimeout(1500);
const s2 = await previewStats();
check("Preview shows imported video frame", !!s2 && s2.nonBlack > 400, JSON.stringify(s2));
await page.screenshot({ path: join(out, "editor.png") });

// 8b. Flexible layers: drag a video clip onto the Music track; it must still render.
{
  const clip = page.locator(".clip.k-video").first();
  const box = await clip.boundingBox();
  const musicIdx = await page.evaluate(() => window.__fvs.store.project.tracks.findIndex((t) => t.name === "Music"));
  const musicRow = await page.locator(".th-row").nth(musicIdx).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, musicRow.y + musicRow.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const onMusic = await page.evaluate(() => {
    const s = window.__fvs.store.project;
    const music = s.tracks.find((t) => t.name === "Music");
    return Object.values(s.clips).some((c) => c.kind === "video" && c.trackId === music.id);
  });
  check("Video clip can be placed on the Music track", onMusic);
  await page.mouse.click(ruler.x + 40, ruler.y + 8);
  await page.waitForTimeout(1200);
  const s3 = await previewStats();
  check("Clip on a non-video track still renders", !!s3 && s3.nonBlack > 400, JSON.stringify(s3));
  await page.locator(".th-row").nth(musicIdx).locator(".swatch").click();
  await page.getByRole("menuitem", { name: "Layer", exact: true }).click();
  await page.waitForTimeout(300);
  const relabeled = await page.evaluate(() => window.__fvs.store.project.tracks.some((t) => t.type === "layer" && t.name === "Layer"));
  check("Track label/colour can be changed", relabeled);
}

// 9. Export MP4 (480p) and WebM
for (const fmt of ["mp4", "webm"]) {
  await page.click("button:has-text('Export')");
  await page.waitForSelector(".modal");
  const selects = page.locator(".modal select");
  await selects.nth(0).selectOption(fmt);
  await selects.nth(1).selectOption("480p");
  const dl = page.waitForEvent("download", { timeout: 300000 });
  await page.click(".modal footer button:has-text('Add to render queue')");
  const d = await dl;
  const file = join(out, `export.${fmt}`);
  await d.saveAs(file);
  let probe = "";
  try { probe = execSync(`ffprobe -v error -show_entries stream=codec_name,width,height,duration -of compact "${file}"`).toString().trim(); } catch (e) { probe = String(e); }
  const hasVideo = /codec_name=(h264|vp9)/.test(probe);
  const hasAudio = /codec_name=(aac|opus)/.test(probe);
  check(`Export ${fmt.toUpperCase()} is playable (ffprobe)`, hasVideo && hasAudio, probe.replace(/\n/g, " | "));
  await page.click(".modal header button[aria-label='Close']");
  await page.waitForTimeout(300);
}

// 10. Save / reload persistence
await page.keyboard.press("Control+s");
await page.waitForTimeout(2500);
const clipsBeforeReload = await page.locator(".clip").count();
await page.reload();
await page.waitForSelector(".fvs");
await page.waitForTimeout(4000);
check("Project restored after reload (autosave)", (await page.locator(".clip").count()) === clipsBeforeReload, `${clipsBeforeReload} clips`);

// 11. Cloud library lists the project
await page.click("button[title^='Open']");
await page.waitForSelector(".modal");
await page.click(".modal button:has-text('Cloud library')");
await page.waitForTimeout(2000);
check("Cloud library lists synced projects", (await page.locator(".modal .card").count()) >= 1);
await page.keyboard.press("Escape");

// 12. Mobile layout
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(800);
check("Mobile tab bar visible", await page.locator(".mobile-tabs").isVisible());
await page.screenshot({ path: join(out, "mobile.png") });

check("No uncaught page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed. Artifacts: ${out}`);
process.exit(failed ? 1 : 0);
