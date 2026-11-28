import { Bot, Clapperboard, Film, FolderOpen, Image, LayoutTemplate, Music, Palette, Scale, Shapes, Smile, Sparkles, Square, Type, Wand, Waves, Zap } from "lucide-preact";
import { store, useStore } from "../../state/store";
import { t } from "../i18n";
import { BackgroundsPanel, EffectsPanel, FiltersPanel, MotionPanel, ShapesPanel, StickersPanel, TemplatesPanel, TextPanel, TransitionsPanel } from "./Library";
import { AiPanel, LicensePanel, MediaPanel, SoundPanel, StockPanel } from "./Assets";

const ITEMS = [
  { id: "media", label: "Media", icon: FolderOpen },
  { id: "stock-video", label: "Stock Video", icon: Film },
  { id: "stock-image", label: "Stock Images", icon: Image },
  { id: "audio", label: "Audio", icon: Music },
  { id: "sfx", label: "Sound FX", icon: Waves },
  { id: "transitions", label: "Transitions", icon: Zap },
  { id: "effects", label: "Effects", icon: Sparkles },
  { id: "text", label: "Text", icon: Type },
  { id: "motion", label: "Motion", icon: Wand },
  { id: "stickers", label: "Stickers", icon: Smile },
  { id: "shapes", label: "Shapes", icon: Shapes },
  { id: "backgrounds", label: "Backgrounds", icon: Square },
  { id: "filters", label: "LUT & Filters", icon: Palette },
  { id: "templates", label: "Templates", icon: LayoutTemplate },
  { id: "ai", label: "AI Tools", icon: Bot },
  { id: "licenses", label: "Licenses", icon: Scale },
];

export function AssetPanel() {
  const panel = useStore((s) => s.leftPanel);
  useStore((s) => s.language);
  const item = ITEMS.find((i) => i.id === panel) ?? ITEMS[0];
  return (
    <aside class="panel leftp" aria-label="Asset panel">
      <div class="left" style={{ height: "100%" }}>
        <nav class="rail" aria-label="Asset categories">
          {ITEMS.map((i) => { const I = i.icon; return <button type="button" class={i.id === item.id ? "on" : ""} title={t(i.label)} onClick={() => store.set({ leftPanel: i.id })}><I size={18} />{t(i.label)}</button>; })}
        </nav>
        <div style={{ display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }}>
          <div class="phead"><h3><Clapperboard size={13} style={{ marginRight: "6px", verticalAlign: "-2px" }} />{t(item.label)}</h3></div>
          <div class="pbody">
            {item.id === "media" && <MediaPanel />}
            {item.id === "stock-video" && <StockPanel initialType="video" />}
            {item.id === "stock-image" && <StockPanel initialType="image" />}
            {item.id === "audio" && <SoundPanel kind="music" />}
            {item.id === "sfx" && <SoundPanel kind="sfx" />}
            {item.id === "transitions" && <TransitionsPanel />}
            {item.id === "effects" && <EffectsPanel />}
            {item.id === "text" && <TextPanel />}
            {item.id === "motion" && <MotionPanel />}
            {item.id === "stickers" && <StickersPanel />}
            {item.id === "shapes" && <ShapesPanel />}
            {item.id === "backgrounds" && <BackgroundsPanel />}
            {item.id === "filters" && <FiltersPanel />}
            {item.id === "templates" && <TemplatesPanel />}
            {item.id === "ai" && <AiPanel />}
            {item.id === "licenses" && <LicensePanel />}
          </div>
        </div>
      </div>
    </aside>
  );
}
