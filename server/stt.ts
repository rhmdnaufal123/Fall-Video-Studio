// Speech-to-text for Auto Subtitle. The browser extracts and compresses the
// audio, sends it in ≤ ~45 s chunks, and this module forwards each chunk to the
// configured provider using a server-side key:
//   STT_PROVIDER=deepgram  + DEEPGRAM_API_KEY  (https://developers.deepgram.com)
//   STT_PROVIDER=openai    + OPENAI_API_KEY    (Whisper-compatible /audio/transcriptions;
//                                               OPENAI_BASE_URL may point at a compatible server)

export interface SttWord {
  text: string;
  start: number;
  end: number;
}

export class SttError extends Error {
  constructor(message: string, public status = 502, public code = "stt_error") {
    super(message);
  }
}

export async function transcribe(env: Record<string, string | undefined>, input: Uint8Array, mime: string, language: string): Promise<SttWord[]> {
  const audio = new Uint8Array(input).buffer as ArrayBuffer;
  const provider = env.STT_PROVIDER || (env.DEEPGRAM_API_KEY ? "deepgram" : env.OPENAI_API_KEY ? "openai" : "");
  const lang = language === "id" ? "id" : "en";
  if (provider === "deepgram") {
    const key = env.DEEPGRAM_API_KEY;
    if (!key) throw new SttError("DEEPGRAM_API_KEY is not set on the server.", 503, "stt_not_configured");
    const params = new URLSearchParams({ model: "nova-2", language: lang, punctuate: "true", smart_format: "true" });
    const res = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
      method: "POST",
      headers: { authorization: `Token ${key}`, "content-type": mime },
      body: audio,
    });
    if (!res.ok) throw new SttError(`Transcription failed (Deepgram HTTP ${res.status}).`, 502);
    const j = (await res.json()) as { results?: { channels?: { alternatives?: { words?: { word: string; punctuated_word?: string; start: number; end: number }[] }[] }[] } };
    const words = j.results?.channels?.[0]?.alternatives?.[0]?.words ?? [];
    return words.map((w) => ({ text: w.punctuated_word ?? w.word, start: w.start, end: w.end }));
  }
  if (provider === "openai") {
    const key = env.OPENAI_API_KEY;
    if (!key) throw new SttError("OPENAI_API_KEY is not set on the server.", 503, "stt_not_configured");
    const base = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
    const form = new FormData();
    const ext = mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : "webm";
    form.append("file", new Blob([audio], { type: mime }), `audio.${ext}`);
    form.append("model", env.STT_MODEL || "whisper-1");
    form.append("language", lang);
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    const res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form });
    if (!res.ok) throw new SttError(`Transcription failed (HTTP ${res.status}).`, 502);
    const j = (await res.json()) as { words?: { word: string; start: number; end: number }[]; text?: string; duration?: number };
    if (j.words && j.words.length) return j.words.map((w) => ({ text: w.word.trim(), start: w.start, end: w.end }));
    // Fallback: no word timings — spread the text across the chunk.
    const parts = (j.text ?? "").split(/\s+/).filter(Boolean);
    const dur = j.duration ?? parts.length * 0.4;
    return parts.map((t, i) => ({ text: t, start: (i / parts.length) * dur, end: ((i + 1) / parts.length) * dur }));
  }
  throw new SttError("Auto Subtitle needs a speech-to-text provider. Set STT_PROVIDER and its API key on the server.", 503, "stt_not_configured");
}
