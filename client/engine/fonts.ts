// Google Fonts loader (fonts.googleapis.com CSS2 API — no API key required).
import type { Project } from "../../shared/model";
import { FONT_FAMILIES, googleFontCssUrl } from "../../shared/presets/fonts";
import { bumpFontsVersion } from "./text";

const requested = new Map<string, Promise<void>>();

export function loadFont(family: string): Promise<void> {
  if (!FONT_FAMILIES.includes(family)) return Promise.resolve();
  const hit = requested.get(family);
  if (hit) return hit;
  const p = new Promise<void>((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = googleFontCssUrl(family);
    link.onload = async () => {
      try { await document.fonts.load(`400 32px "${family}"`); await document.fonts.load(`700 32px "${family}"`); } catch { /* offline */ }
      bumpFontsVersion();
      resolve();
    };
    link.onerror = () => resolve(); // offline: fall back to system fonts
    document.head.appendChild(link);
  });
  requested.set(family, p);
  return p;
}

export async function ensureFontsForProject(p: Project): Promise<void> {
  const families = new Set<string>();
  for (const c of Object.values(p.clips)) if (c.text) families.add(c.text.style.fontFamily);
  await Promise.race([Promise.all([...families].map(loadFont)), new Promise((r) => setTimeout(r, 6000))]);
}
