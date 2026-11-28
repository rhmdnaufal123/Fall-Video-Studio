// Small UI building blocks shared across the editor.
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Diamond, X } from "lucide-preact";
import { store } from "../state/store";

export function Btn(props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger"; icon?: boolean; sm?: boolean; active?: boolean; full?: boolean }) {
  const { variant, icon, sm, active, full, class: cls, ...rest } = props;
  const c = ["btn", variant, icon && "icon", sm && "sm", active && "active", full && "full", cls].filter(Boolean).join(" ");
  return <button type="button" {...rest} class={c} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ComponentChildren }) {
  return (
    <div class="field">
      <label>{label}{hint && <span class="muted">{hint}</span>}</label>
      {children}
    </div>
  );
}

/** Range + number input; wraps changes in an undo gesture. */
export function Slider(props: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  keyframed?: boolean; onKeyframe?: () => void; format?: (v: number) => string; disabled?: boolean;
}) {
  const { label, value, min, max, step = 0.01, onChange, keyframed, onKeyframe, disabled } = props;
  return (
    <div class="slider" style={onKeyframe ? { gridTemplateColumns: "18px minmax(60px, 34%) 1fr 54px" } : undefined}>
      {onKeyframe && (
        <button type="button" class={`kfbtn ${keyframed ? "on" : ""}`} title="Add/update keyframe at playhead" onClick={onKeyframe}>
          <Diamond size={12} fill={keyframed ? "currentColor" : "none"} />
        </button>
      )}
      <span title={label}>{label}</span>
      <input
        type="range" min={min} max={max} step={step} value={Number.isFinite(value) ? value : 0} disabled={disabled}
        onPointerDown={() => store.beginGesture()} onPointerUp={() => store.endGesture()} onPointerCancel={() => store.endGesture()}
        onInput={(e) => onChange(Number((e.currentTarget as HTMLInputElement).value))}
      />
      <input
        type="number" min={min} max={max} step={step} value={Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0} disabled={disabled}
        onChange={(e) => { const v = Number((e.currentTarget as HTMLInputElement).value); if (Number.isFinite(v)) onChange(v); }}
      />
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span class={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on} tabIndex={0}
      onClick={() => onChange(!on)} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onChange(!on); } }}>
      <i />{label}
    </span>
  );
}

export function Select<T extends string | number>({ value, options, onChange, title }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; title?: string }) {
  return (
    <select class="input" value={String(value)} title={title} onChange={(e) => {
      const raw = (e.currentTarget as HTMLSelectElement).value;
      const opt = options.find((o) => String(o.value) === raw);
      if (opt) onChange(opt.value);
    }}>
      {options.map((o) => <option value={String(o.value)}>{o.label}</option>)}
    </select>
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : /^#[0-9a-f]{3}$/i.test(value) ? `#${value.slice(1).split("").map((c) => c + c).join("")}` : "#ffffff";
  return <input type="color" class="color" value={hex} onPointerDown={() => store.beginGesture()} onChange={() => store.endGesture()} onInput={(e) => onChange((e.currentTarget as HTMLInputElement).value)} />;
}

export function Section({ title, children, right }: { title: string; children: ComponentChildren; right?: ComponentChildren }) {
  return (
    <div class="sec">
      <h4><span style={{ flex: 1 }}>{title}</span>{right}</h4>
      {children}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div class="tabs" role="tablist">
      {tabs.map((t) => <button type="button" role="tab" aria-selected={t.id === value} class={t.id === value ? "on" : ""} onClick={() => onChange(t.id)}>{t.label}</button>)}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, small }: { title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren; small?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div class="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={`modal ${small ? "sm" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><Btn icon variant="ghost" aria-label="Close" onClick={onClose}><X size={16} /></Btn></header>
        <div class="mbody">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  return <div class="bar"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} /></div>;
}

export function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return <div class="chips">{items.map((i) => <button type="button" class={`chip ${i.id === value ? "on" : ""}`} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>;
}

/** Text input that commits on blur/enter (avoids an undo step per keystroke). */
export function TextField({ value, onCommit, placeholder, multiline }: { value: string; onCommit: (v: string) => void; placeholder?: string; multiline?: boolean }) {
  const [v, setV] = useState(value);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setV(value); }, [value]);
  const common = {
    class: "input", value: v, placeholder,
    onFocus: () => { editing.current = true; },
    onInput: (e: Event) => setV((e.currentTarget as HTMLInputElement).value),
    onBlur: () => { editing.current = false; if (v !== value) onCommit(v); },
  };
  if (multiline) return <textarea {...common} rows={3} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) (e.currentTarget as HTMLTextAreaElement).blur(); }} />;
  return <input {...common} onKeyDown={(e) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtDur(s: number): string {
  if (!Number.isFinite(s) || s <= 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

/** setPointerCapture that tolerates synthetic or already-released pointers. */
export function capture(e: PointerEvent): void {
  try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ }
}
