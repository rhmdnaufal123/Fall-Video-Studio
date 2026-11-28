// FALL VIDEO STUDIO visual identity: graphite surfaces, ember accent.
export const CSS = `
:root {
  --bg: #0d0e11; --panel: #15171c; --panel2: #1b1e24; --panel3: #23272f; --line: #2b2f38; --line2: #383d48;
  --ink: #e9ebf0; --ink2: #a9aebb; --ink3: #737a89; --accent: #ff5a1f; --accent2: #ff8a3d; --accent-ink: #1a0a03;
  --ok: #3ddc97; --warn: #ffb020; --err: #ff4d5e; --info: #4da3ff;
  --v: #3d7aff; --vi: #7b5cff; --tx: #ff5a8a; --au: #22c58b; --sfx: #19b3c9; --vo: #e0a526; --adj: #9aa3b5; --anim: #c86bff;
  --r: 8px; --rs: 5px; --h-top: 48px; --font: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--ink); font: 13px/1.4 var(--font); overscroll-behavior: none; }
body { -webkit-font-smoothing: antialiased; touch-action: manipulation; }
button, input, select, textarea { font: inherit; color: inherit; }
::-webkit-scrollbar { width: 10px; height: 10px; } ::-webkit-scrollbar-thumb { background: #2f3440; border-radius: 10px; border: 2px solid transparent; background-clip: padding-box; }
.fvs { position: fixed; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: var(--h-top) minmax(0, 1fr) var(--tl-h, 300px); background: var(--bg); }
.fvs-main { display: grid; grid-template-columns: var(--left-w, 340px) minmax(0, 1fr) var(--right-w, 320px); min-height: 0; border-bottom: 1px solid var(--line); }
.top { display: flex; align-items: center; gap: 6px; padding: 0 10px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; background: var(--panel); border-bottom: 1px solid var(--line); min-width: 0; }
.logo { display: flex; align-items: center; gap: 8px; font-weight: 800; letter-spacing: .14em; font-size: 12px; white-space: nowrap; margin-right: 6px; }
.logo-mark { width: 26px; height: 26px; border-radius: 7px; background: linear-gradient(135deg, #ff8a3d, #ff3d1f 55%, #8a1d00); display: grid; place-items: center; box-shadow: 0 0 18px rgba(255,90,31,.35); }
.logo small { color: var(--ink3); font-weight: 600; letter-spacing: .08em; }
.pname { background: transparent; border: 1px solid transparent; border-radius: var(--rs); padding: 5px 8px; min-width: 80px; max-width: 240px; font-weight: 600; }
.pname:hover, .pname:focus { border-color: var(--line2); background: var(--panel2); outline: none; }
.sep { width: 1px; height: 22px; background: var(--line); margin: 0 4px; }
.grow { flex: 1; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 30px; padding: 0 10px; border-radius: var(--rs); border: 1px solid var(--line2); background: var(--panel2); cursor: pointer; white-space: nowrap; user-select: none; }
.btn:hover { background: var(--panel3); } .btn:disabled { opacity: .4; cursor: default; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); font-weight: 700; } .btn.primary:hover { background: var(--accent2); }
.btn.ghost { background: transparent; border-color: transparent; } .btn.ghost:hover { background: var(--panel3); }
.btn.icon { width: 30px; padding: 0; } .btn.sm { height: 26px; padding: 0 8px; font-size: 12px; } .btn.sm.icon { width: 26px; }
.btn.active { background: rgba(255,90,31,.16); border-color: rgba(255,90,31,.6); color: #ffb08a; }
.btn.danger { color: #ff8a95; } .btn.full { width: 100%; }
.status { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--ink2); padding: 0 6px; white-space: nowrap; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ink3); } .dot.ok { background: var(--ok); } .dot.warn { background: var(--warn); } .dot.err { background: var(--err); } .dot.busy { background: var(--info); animation: pulse 1s infinite; }
@keyframes pulse { 50% { opacity: .35; } }
.panel { background: var(--panel); min-height: 0; min-width: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
.panel.right { border-right: 0; border-left: 1px solid var(--line); }
.left { display: grid; grid-template-columns: 64px minmax(0, 1fr); min-height: 0; }
.rail { background: #111317; border-right: 1px solid var(--line); overflow-y: auto; padding: 6px 4px; display: flex; flex-direction: column; gap: 2px; }
.rail button { border: 0; background: transparent; color: var(--ink3); border-radius: 7px; padding: 7px 2px 5px; display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 9.5px; cursor: pointer; line-height: 1.1; text-align: center; }
.rail button:hover { color: var(--ink); background: var(--panel2); } .rail button.on { color: #ffb08a; background: rgba(255,90,31,.12); }
.pbody { overflow: auto; min-height: 0; padding: 10px; flex: 1; }
.phead { display: flex; align-items: center; gap: 6px; padding: 10px 10px 0; } .phead h3 { margin: 0; font-size: 13px; font-weight: 700; flex: 1; }
.muted { color: var(--ink3); } .small { font-size: 11px; } .tiny { font-size: 10px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
.grid.wide { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
.card { position: relative; background: var(--panel2); border: 1px solid var(--line); border-radius: var(--r); overflow: hidden; cursor: pointer; display: flex; flex-direction: column; min-width: 0; }
.card:hover { border-color: var(--line2); } .card.sel { border-color: var(--accent); }
.card .th { aspect-ratio: 16/9; background: #0a0b0d center/cover no-repeat; display: grid; place-items: center; color: var(--ink3); position: relative; overflow: hidden; }
.card .th canvas, .card .th img { width: 100%; height: 100%; object-fit: cover; display: block; }
.card .nm { padding: 5px 7px 6px; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card .meta { padding: 0 7px 6px; font-size: 10px; color: var(--ink3); display: flex; gap: 6px; flex-wrap: wrap; }
.card .acts { position: absolute; top: 4px; right: 4px; display: flex; gap: 3px; opacity: 0; transition: opacity .12s; }
.card:hover .acts, .card:focus-within .acts { opacity: 1; }
.badge { display: inline-flex; align-items: center; height: 17px; padding: 0 6px; border-radius: 9px; font-size: 10px; background: var(--panel3); color: var(--ink2); white-space: nowrap; }
.badge.ok { background: rgba(61,220,151,.14); color: #7ff0bf; } .badge.warn { background: rgba(255,176,32,.14); color: #ffc960; } .badge.err { background: rgba(255,77,94,.14); color: #ff8a95; } .badge.acc { background: rgba(255,90,31,.16); color: #ffb08a; }
.chips { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 8px; }
.chip { border: 1px solid var(--line2); background: transparent; border-radius: 14px; height: 24px; padding: 0 9px; font-size: 11px; cursor: pointer; color: var(--ink2); }
.chip.on { background: var(--ink); color: #111; border-color: var(--ink); }
.field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; min-width: 0; }
.field > label, .lbl { font-size: 11px; color: var(--ink2); display: flex; justify-content: space-between; gap: 6px; }
.input, select.input, textarea.input { width: 100%; height: 30px; background: #0f1114; border: 1px solid var(--line2); border-radius: var(--rs); padding: 0 8px; outline: none; min-width: 0; }
textarea.input { height: auto; padding: 7px 8px; resize: vertical; line-height: 1.45; }
.input:focus { border-color: var(--accent); }
.row { display: flex; gap: 6px; align-items: center; min-width: 0; } .row > * { min-width: 0; } .row.wrap { flex-wrap: wrap; }
.cols2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .cols3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
.slider { display: grid; grid-template-columns: minmax(70px, 38%) 1fr 54px; gap: 6px; align-items: center; margin-bottom: 6px; }
.slider span { font-size: 11px; color: var(--ink2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slider input[type=range] { width: 100%; accent-color: var(--accent); height: 22px; }
.slider input[type=number] { width: 100%; height: 24px; background: #0f1114; border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; font-size: 11px; text-align: right; }
.kfbtn { width: 18px; height: 18px; border: 0; background: transparent; color: var(--ink3); cursor: pointer; padding: 0; display: grid; place-items: center; }
.kfbtn.on { color: var(--warn); }
.sec { border-top: 1px solid var(--line); padding: 10px 0 4px; } .sec:first-child { border-top: 0; padding-top: 0; }
.sec h4 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: var(--ink3); display: flex; align-items: center; gap: 6px; }
.tabs { display: flex; gap: 2px; padding: 6px 6px 0; border-bottom: 1px solid var(--line); overflow-x: auto; flex-shrink: 0; }
.tabs button { border: 0; background: transparent; padding: 7px 9px; border-radius: 6px 6px 0 0; color: var(--ink3); cursor: pointer; font-size: 12px; white-space: nowrap; border-bottom: 2px solid transparent; }
.tabs button.on { color: var(--ink); border-bottom-color: var(--accent); }
.toggle { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; font-size: 12px; user-select: none; }
.toggle i { width: 30px; height: 17px; border-radius: 10px; background: var(--line2); position: relative; transition: .15s; flex-shrink: 0; }
.toggle i::after { content: ""; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%; background: #fff; transition: .15s; }
.toggle.on i { background: var(--accent); } .toggle.on i::after { left: 15px; }
.color { width: 30px; height: 26px; border: 1px solid var(--line2); border-radius: 4px; padding: 0; background: none; cursor: pointer; }
.preview { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: #08090b; }
.stage { flex: 1; min-height: 0; position: relative; display: grid; place-items: center; overflow: hidden; touch-action: none; }
.stage canvas.out { max-width: 100%; max-height: 100%; background: #000; box-shadow: 0 8px 40px rgba(0,0,0,.6); }
.stage .overlay { position: absolute; pointer-events: none; }
.safe { position: absolute; inset: 5%; border: 1px dashed rgba(255,255,255,.35); } .safe::after { content: ""; position: absolute; inset: 5.5%; border: 1px dashed rgba(255,200,0,.35); }
.selbox { position: absolute; border: 1.5px solid var(--accent); box-shadow: 0 0 0 1px rgba(0,0,0,.5); pointer-events: auto; cursor: move; touch-action: none; }
.selbox .hd { position: absolute; width: 12px; height: 12px; background: #fff; border: 2px solid var(--accent); border-radius: 3px; }
.transport { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-top: 1px solid var(--line); background: var(--panel); flex-wrap: wrap; }
.tc { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 12px; padding: 0 8px; color: var(--ink); min-width: 92px; } .tc.dim { color: var(--ink3); }
.meter { width: 6px; height: 26px; background: #0f1114; border-radius: 3px; position: relative; overflow: hidden; }
.meter i { position: absolute; left: 0; right: 0; bottom: 0; background: linear-gradient(#ff4d5e, #ffb020 25%, #3ddc97 50%); }
.timeline { display: flex; flex-direction: column; background: var(--panel); min-height: 0; position: relative; }
.tl-tools { display: flex; align-items: center; gap: 3px; padding: 4px 8px; border-bottom: 1px solid var(--line); flex-wrap: nowrap; overflow-x: auto; flex-shrink: 0; }
.tl-body { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--head-w, 184px) minmax(0, 1fr); overflow: hidden; }
.tl-heads { overflow: hidden; border-right: 1px solid var(--line); background: #13151a; }
.tl-heads .ruler-pad { height: 26px; border-bottom: 1px solid var(--line); display: flex; align-items: center; padding: 0 6px; gap: 4px; }
.th-row { display: flex; align-items: center; gap: 2px; padding: 0 4px 0 8px; border-bottom: 1px solid var(--line); position: relative; }
.th-row .tname { flex: 1; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: transparent; border: 0; padding: 2px; min-width: 0; }
.th-row .swatch { width: 6px; position: absolute; left: 0; top: 4px; bottom: 4px; border-radius: 2px; border: 0; padding: 0; cursor: pointer; }
.th-row .swatch:hover { width: 9px; }
.track-menu { position: fixed; z-index: 60; background: var(--panel3); border: 1px solid var(--line2); border-radius: 8px; padding: 4px; min-width: 190px; box-shadow: 0 12px 30px rgba(0,0,0,.5); display: flex; flex-direction: column; }
.track-menu button { display: flex; align-items: center; gap: 8px; border: 0; background: transparent; padding: 6px 8px; border-radius: 5px; font-size: 12px; text-align: left; cursor: pointer; }
.track-menu button:hover { background: var(--panel2); } .track-menu button.on { color: #ffb08a; } .track-menu button:disabled { opacity: .4; cursor: default; }
.track-menu button i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.track-menu hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; width: 100%; }
.th-row .btn { height: 22px; width: 22px; }
.tl-scroll { overflow: auto; position: relative; touch-action: none; }
.ruler { position: sticky; top: 0; height: 26px; background: #13151a; border-bottom: 1px solid var(--line); z-index: 5; cursor: pointer; }
.ruler .tick { position: absolute; bottom: 0; width: 1px; background: #3a3f4a; } .ruler .lab { position: absolute; top: 3px; font-size: 10px; color: var(--ink3); transform: translateX(3px); white-space: nowrap; }
.lane { position: relative; border-bottom: 1px solid var(--line); background: repeating-linear-gradient(90deg, transparent 0 79px, rgba(255,255,255,.02) 79px 80px); }
.lane.locked { background-color: rgba(255,255,255,.015); background-image: repeating-linear-gradient(45deg, transparent 0 8px, rgba(255,255,255,.03) 8px 9px); }
.lane.drop { background-color: rgba(255,90,31,.08); }
.clip { position: absolute; top: 3px; bottom: 3px; border-radius: 6px; overflow: hidden; cursor: grab; user-select: none; touch-action: none; border: 1px solid rgba(255,255,255,.12); display: flex; flex-direction: column; }
.clip.sel { outline: 2px solid #fff; outline-offset: -1px; z-index: 2; }
.clip .cl { font-size: 10.5px; padding: 2px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: rgba(255,255,255,.92); text-shadow: 0 1px 2px rgba(0,0,0,.6); position: relative; z-index: 1; display: flex; gap: 4px; align-items: center; }
.clip .strip { position: absolute; inset: 0; display: flex; opacity: .55; pointer-events: none; }
.clip .strip img { height: 100%; flex-shrink: 0; object-fit: cover; }
.clip canvas.wave { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; pointer-events: none; opacity: .85; }
.clip .trim { position: absolute; top: 0; bottom: 0; width: 9px; cursor: ew-resize; z-index: 3; }
.clip .trim.l { left: 0; } .clip .trim.r { right: 0; } .clip:hover .trim, .clip.sel .trim { background: rgba(255,255,255,.18); }
.clip .kf { position: absolute; bottom: 3px; width: 8px; height: 8px; background: var(--warn); transform: translateX(-4px) rotate(45deg); border: 1px solid #000; z-index: 2; }
.clip .fx { font-size: 9px; background: rgba(0,0,0,.45); padding: 0 4px; border-radius: 3px; }
.k-video { background: linear-gradient(#2f5fcc, #24479a); } .k-image { background: linear-gradient(#6b4fe0, #4d37a8); } .k-text { background: linear-gradient(#d9437a, #a3305b); }
.k-shape { background: linear-gradient(#b558e8, #8738b0); } .k-background { background: linear-gradient(#3a4458, #2a3140); } .k-adjustment { background: repeating-linear-gradient(135deg, #4b5263 0 6px, #3e4453 6px 12px); }
.k-audio { background: linear-gradient(#139568, #0d6b4b); } .k-sfx { background: linear-gradient(#138fa1, #0c6573); } .k-voice { background: linear-gradient(#b5841a, #82600f); }
.trans { position: absolute; top: 8px; bottom: 8px; border-radius: 5px; background: rgba(255,255,255,.88); color: #111; font-size: 9px; display: grid; place-items: center; cursor: pointer; z-index: 3; border: 1px solid #000; overflow: hidden; font-weight: 700; }
.trans.sel { background: var(--accent); }
.playhead { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--accent); z-index: 8; pointer-events: none; }
.playhead::before { content: ""; position: absolute; top: 0; left: -6px; border: 6px solid transparent; border-top: 9px solid var(--accent); }
.marquee { position: absolute; background: rgba(255,90,31,.1); border: 1px solid rgba(255,90,31,.6); z-index: 7; pointer-events: none; }
.marker { position: absolute; top: 0; width: 2px; height: 26px; z-index: 6; cursor: pointer; } .marker::after { content: ""; position: absolute; top: 0; left: -4px; border: 5px solid transparent; border-top-color: inherit; }
.snapline { position: absolute; top: 0; bottom: 0; width: 1px; background: #ffd400; z-index: 9; pointer-events: none; }
.resizer { position: absolute; left: 0; right: 0; top: -3px; height: 6px; cursor: ns-resize; z-index: 20; touch-action: none; }
.modal-bg { position: fixed; inset: 0; background: rgba(0,0,0,.6); display: grid; place-items: center; z-index: 100; padding: 16px; }
.modal { background: var(--panel); border: 1px solid var(--line2); border-radius: 12px; width: min(920px, 100%); max-height: min(88vh, 900px); display: flex; flex-direction: column; box-shadow: 0 30px 80px rgba(0,0,0,.6); }
.modal.sm { width: min(520px, 100%); }
.modal header { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-bottom: 1px solid var(--line); } .modal header h2 { margin: 0; font-size: 15px; flex: 1; }
.modal .mbody { padding: 16px; overflow: auto; } .modal footer { padding: 12px 16px; border-top: 1px solid var(--line); display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.toasts { position: fixed; right: 14px; bottom: 14px; display: flex; flex-direction: column; gap: 8px; z-index: 200; max-width: min(420px, calc(100vw - 28px)); }
.toast { background: var(--panel3); border: 1px solid var(--line2); border-left: 3px solid var(--info); padding: 10px 12px; border-radius: 8px; box-shadow: 0 10px 30px rgba(0,0,0,.4); font-size: 12px; }
.toast.success { border-left-color: var(--ok); } .toast.error { border-left-color: var(--err); } .toast.warning { border-left-color: var(--warn); }
.busy { position: fixed; left: 50%; top: 60px; transform: translateX(-50%); background: var(--panel3); border: 1px solid var(--line2); padding: 8px 14px; border-radius: 20px; z-index: 150; display: flex; gap: 10px; align-items: center; font-size: 12px; box-shadow: 0 8px 24px rgba(0,0,0,.4); }
.bar { height: 6px; border-radius: 3px; background: #0f1114; overflow: hidden; } .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent2)); transition: width .2s; }
.drop-overlay { position: absolute; inset: 0; background: rgba(255,90,31,.08); border: 2px dashed var(--accent); border-radius: 10px; display: grid; place-items: center; pointer-events: none; z-index: 30; font-weight: 700; color: #ffb08a; }
.empty { text-align: center; padding: 26px 12px; color: var(--ink3); font-size: 12px; } .empty b { display: block; color: var(--ink2); margin-bottom: 4px; }
.table { width: 100%; border-collapse: collapse; font-size: 11.5px; } .table th, .table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; } .table th { color: var(--ink3); font-weight: 600; }
.graph { width: 100%; height: 160px; background: #0f1114; border: 1px solid var(--line); border-radius: 6px; touch-action: none; display: block; }
.scope { width: 100%; height: 110px; background: #07080a; border: 1px solid var(--line); border-radius: 6px; display: block; }
.wheel { width: 100%; aspect-ratio: 1; border-radius: 50%; touch-action: none; cursor: crosshair; display: block; }
.plan-op { background: var(--panel2); border: 1px solid var(--line); border-radius: 7px; padding: 8px 10px; margin-bottom: 6px; font-size: 12px; }
.plan-op code { background: #0f1114; padding: 1px 5px; border-radius: 4px; font-size: 11px; }
.kbd { font-family: ui-monospace, monospace; background: var(--panel3); border: 1px solid var(--line2); border-bottom-width: 2px; border-radius: 4px; padding: 0 5px; font-size: 11px; }
.mobile-tabs { display: none; }
.hide-sm { }
@media (max-width: 1100px) { :root { --left-w: 290px; --right-w: 280px; } }
@media (max-width: 860px) {
  .fvs { grid-template-rows: var(--h-top) minmax(0, 1fr) auto var(--tl-h, 42vh); }
  .fvs-main { grid-template-columns: 1fr; position: relative; }
  .fvs-main > .panel.leftp, .fvs-main > .panel.right { position: absolute; inset: 0; z-index: 20; display: none; }
  .fvs-main[data-pane=assets] > .panel.leftp { display: flex; } .fvs-main[data-pane=inspector] > .panel.right { display: flex; }
  .mobile-tabs { display: flex; border-bottom: 1px solid var(--line); background: var(--panel); }
  .mobile-tabs button { flex: 1; height: 40px; border: 0; background: transparent; color: var(--ink3); font-size: 12px; }
  .mobile-tabs button.on { color: var(--ink); box-shadow: inset 0 -2px var(--accent); }
  .hide-sm { display: none !important; }
  .logo > span { display: none; } .logo { margin-right: 0; }
  .top .input { max-width: 130px; }
  .left { grid-template-columns: 58px minmax(0, 1fr); }
  .tl-body { --head-w: 96px; }
  .btn { height: 34px; } .btn.icon { width: 34px; } .clip .trim { width: 14px; }
  .modal { max-height: 94vh; }
}
@media (pointer: coarse) { .slider input[type=range] { height: 30px; } .th-row .btn { height: 28px; width: 28px; } }
`;

let injected = false;
export function injectStyles(): void {
  if (injected || typeof document === "undefined") return;
  injected = true;
  const s = document.createElement("style");
  s.id = "fvs-styles";
  s.textContent = CSS;
  document.head.appendChild(s);
  const font = document.createElement("link");
  font.rel = "stylesheet";
  font.href = "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;700;900&display=swap";
  document.head.appendChild(font);
}
