// SRT / WebVTT parsing and export.
import type { CaptionWord } from "./model";

export interface Cue {
  start: number;
  end: number;
  text: string;
  words?: CaptionWord[];
}

function parseTimestamp(s: string): number {
  const m = s.trim().replace(",", ".").match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!m) throw new Error(`Invalid timestamp "${s}"`);
  const h = m[1] ? Number(m[1]) : 0;
  const ms = m[4] ? Number(m[4].padEnd(3, "0")) : 0;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + ms / 1000;
}

function stripTags(text: string): string {
  return text.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "");
}

/** Parses SRT or WebVTT content into cues. Throws with a readable message on malformed input. */
export function parseSubtitles(content: string): Cue[] {
  const text = content.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const blocks = text.split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    if (lines.length === 0) continue;
    if (/^WEBVTT/.test(lines[0]) || /^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx < 0) continue;
    const [a, bRaw] = lines[timingIdx].split("-->");
    const b = bRaw.trim().split(/\s+/)[0];
    const start = parseTimestamp(a);
    const end = parseTimestamp(b);
    const body = lines.slice(timingIdx + 1).map(stripTags).join("\n").trim();
    if (!body) continue;
    if (end <= start) continue;
    cues.push({ start, end, text: body });
  }
  if (cues.length === 0) throw new Error("No subtitle cues found. Expected SRT or WebVTT content.");
  return cues.sort((x, y) => x.start - y.start);
}

function fmt(t: number, sep: "," | "."): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(r, 3)}`;
}

export function toSRT(cues: Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${fmt(c.start, ",")} --> ${fmt(c.end, ",")}\n${c.text}\n`).join("\n");
}

export function toVTT(cues: Cue[]): string {
  return "WEBVTT\n\n" + cues.map((c) => `${fmt(c.start, ".")} --> ${fmt(c.end, ".")}\n${c.text}\n`).join("\n");
}

/** Distributes word timings evenly (weighted by word length) across a cue. */
export function estimateWordTimings(text: string, start: number, end: number): CaptionWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const weights = words.map((w) => Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, "").length) + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const span = end - start;
  const out: CaptionWord[] = [];
  let t = start;
  words.forEach((w, i) => {
    const d = (weights[i] / total) * span;
    out.push({ text: w, start: t, end: t + d });
    t += d;
  });
  return out;
}

/** Groups timed words into caption cues (max words / max duration per cue). */
export function wordsToCues(words: CaptionWord[], maxWords = 7, maxDuration = 3.2): Cue[] {
  const cues: Cue[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (cur.length === 0) return;
    cues.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(" "), words: cur });
    cur = [];
  };
  for (const w of words) {
    if (cur.length > 0) {
      const tooLong = w.end - cur[0].start > maxDuration;
      const gap = w.start - cur[cur.length - 1].end > 0.6;
      const sentenceEnd = /[.!?…]$/.test(cur[cur.length - 1].text);
      if (cur.length >= maxWords || tooLong || gap || sentenceEnd) flush();
    }
    cur.push(w);
  }
  flush();
  return cues;
}
