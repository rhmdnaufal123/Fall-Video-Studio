// AI Video Assistant — server side. Calls the Claude Messages API with plain
// fetch (Zero server code cannot import npm packages) and a strict JSON schema
// so the result is a machine-checkable plan. The key is read from ctx.env and
// never leaves the server. The browser previews every plan and asks the user
// to approve it before anything in the project changes.
import { EFFECTS } from "../shared/presets/effects";
import { TRANSITIONS } from "../shared/presets/transitions";
import { TEXT_TEMPLATES } from "../shared/presets/text-templates";
import { COLOR_PRESETS } from "../shared/presets/color-backgrounds";
import { MOTION_PRESETS } from "../shared/presets/motion";
import { MUSIC_CATEGORIES, SFX_CATEGORIES } from "../shared/presets/audio";

export const AI_OPERATIONS = [
  "add_effect", "remove_effects", "add_transition_all", "set_color_preset", "adjust_color", "auto_color",
  "add_text", "add_subtitles", "beat_sync_transitions", "add_music", "add_sfx", "set_speed", "apply_motion",
  "remove_silence", "detect_scenes", "trailer_opening", "set_volume", "fade_all",
] as const;

export type AiMode = "edit" | "script" | "text2video";

export class AiError extends Error {
  constructor(message: string, public status = 502, public code = "ai_error") {
    super(message);
  }
}

const EDIT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "operations"],
  properties: {
    summary: { type: "string" },
    operations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["op", "target", "args", "reason"],
        properties: {
          op: { type: "string", enum: [...AI_OPERATIONS] },
          target: { type: "string", enum: ["all", "selected", "video", "text", "audio", "first", "last"] },
          args: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["key", "value"], properties: { key: { type: "string" }, value: { type: "string" } } },
          },
          reason: { type: "string" },
        },
      },
    },
  },
};

const STORYBOARD_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "language", "music", "subtitleTemplate", "scenes"],
  properties: {
    title: { type: "string" },
    language: { type: "string", enum: ["id", "en"] },
    music: { type: "string", enum: MUSIC_CATEGORIES },
    subtitleTemplate: { type: "string" },
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["narration", "onScreenText", "duration", "visualQuery", "visualType", "textTemplate", "transition", "effect", "sfx", "motion"],
        properties: {
          narration: { type: "string" },
          onScreenText: { type: "string" },
          duration: { type: "number" },
          visualQuery: { type: "string" },
          visualType: { type: "string", enum: ["video", "image"] },
          textTemplate: { type: "string" },
          transition: { type: "string" },
          effect: { type: "string" },
          sfx: { type: "string" },
          motion: { type: "string" },
        },
      },
    },
  },
};

function catalog(): string {
  return [
    `Effects: ${EFFECTS.map((e) => e.id).join(", ")}`,
    `Transitions: ${TRANSITIONS.map((t) => t.id).join(", ")}`,
    `Text templates: ${TEXT_TEMPLATES.map((t) => t.id).join(", ")}`,
    `Color presets: ${COLOR_PRESETS.map((c) => c.id).join(", ")}`,
    `Motion presets: ${MOTION_PRESETS.map((m) => m.id).join(", ")}`,
    `Music categories: ${MUSIC_CATEGORIES.join(", ")}`,
    `SFX categories: ${SFX_CATEGORIES.join(", ")}`,
  ].join("\n");
}

const EDIT_SYSTEM = `You are the editing assistant inside FALL VIDEO STUDIO, a browser video editor.
Turn the user's instruction into a short list of editing operations. Only use ids that appear in the catalog.
Operation arguments (all values are strings):
- add_effect: effect=<effect id>, mix=<0..1>
- remove_effects: (none)
- add_transition_all: transition=<transition id>, duration=<seconds>
- set_color_preset: preset=<color preset id>
- adjust_color: exposure=<-2..2>, contrast=<-1..1>, saturation=<-1..1>, temperature=<-1..1>, vignette=<0..1>
- auto_color: (none)
- add_text: text=<content>, template=<text template id>, start=<seconds>, duration=<seconds>
- add_subtitles: template=<text template id>, language=<id|en>
- beat_sync_transitions: transition=<transition id>
- add_music: category=<music category>, volume=<0..1>
- add_sfx: category=<sfx category>, at=<"cuts"|seconds>
- set_speed: speed=<0.25..4>
- apply_motion: preset=<motion preset id>, intensity=<0..2>
- remove_silence: threshold_db=<-60..-20>
- detect_scenes: (none)
- trailer_opening: title=<text>
- set_volume: volume=<0..2>
- fade_all: seconds=<0.1..3>
Targets: "all" (every visual clip), "selected", "video", "text", "audio", "first", "last".
Write the summary and reasons in the same language as the user's instruction. Prefer few, high-impact operations.`;

const STORY_SYSTEM = `You are the storyboard writer inside FALL VIDEO STUDIO, a browser video editor.
Break the request into scenes for a short video. For each scene give the narration (what a voice-over or subtitle says),
short on-screen text (may be empty), a duration in seconds (about 2.6 spoken words per second, minimum 2 seconds),
an English stock footage search query (visualQuery, 2-4 words, concrete and filmable), and choose textTemplate,
transition, effect ("" for none), sfx (an SFX category or ""), and motion (a motion preset id or "") from the catalog only.
Match the requested total duration when one is given. Use the user's language (Indonesian = "id", English = "en") for narration and on-screen text.`;

interface AiEnv {
  ANTHROPIC_API_KEY?: string;
  FVS_AI_MODEL?: string;
  FVS_AI_EFFORT?: string;
}

/** Calls the Messages API and returns the parsed JSON object. */
export async function runAi(env: Record<string, string | undefined>, mode: AiMode, prompt: string, context: string): Promise<unknown> {
  const e = env as AiEnv;
  if (!e.ANTHROPIC_API_KEY) throw new AiError("The AI assistant is not configured on this server (ANTHROPIC_API_KEY is not set).", 503, "ai_not_configured");
  const model = e.FVS_AI_MODEL || "claude-opus-5-5";
  const effort = ["low", "medium", "high"].includes(e.FVS_AI_EFFORT ?? "") ? e.FVS_AI_EFFORT : "low";
  const system = (mode === "edit" ? EDIT_SYSTEM : STORY_SYSTEM) + "\n\nCatalog:\n" + catalog();
  const user = mode === "edit"
    ? `Current project:\n${context}\n\nInstruction:\n${prompt}`
    : mode === "script"
      ? `Turn this script into a storyboard. Keep the script's wording as narration.\n\nScript:\n${prompt}\n\nProject: ${context}`
      : `Write a storyboard for this video request.\n\nRequest:\n${prompt}\n\nProject: ${context}`;
  const body = {
    model,
    max_tokens: 8000,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { effort, format: { type: "json_schema", schema: mode === "edit" ? EDIT_SCHEMA : STORYBOARD_SCHEMA } },
    fallbacks: "default",
  };
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": e.ANTHROPIC_API_KEY,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiError("Could not reach the AI service. Check the Space's outbound network permissions.", 502, "ai_unreachable");
  }
  if (res.status === 429) throw new AiError("The AI service is busy (rate limited). Try again shortly.", 429, "ai_rate_limited");
  if (res.status === 401 || res.status === 403) throw new AiError("The AI service rejected the server's API key.", 502, "ai_auth");
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new AiError(`The AI service returned HTTP ${res.status}. ${detail}`, 502);
  }
  const msg = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
  if (msg.stop_reason === "refusal") throw new AiError("The AI declined this request. Try rephrasing it.", 422, "ai_refusal");
  if (msg.stop_reason === "max_tokens") throw new AiError("The AI response was too long. Try a shorter request.", 422, "ai_truncated");
  const text = (msg.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("The AI returned an unreadable plan.", 502, "ai_bad_output");
  }
}
