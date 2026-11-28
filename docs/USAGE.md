# Using FALL VIDEO STUDIO

## Layout

- **Top bar**: project name, New, Open (projects & cloud library), Undo/Redo, Save, autosave + cloud status, preview quality, shortcuts, settings, sign-in, **Export**.
- **Left — assets**: Media, Stock Video/Images, Audio, Sound FX, Transitions, Effects, Text, Motion, Stickers, Shapes, Backgrounds, LUT & Filters, Templates, AI Tools, Licenses.
- **Centre — preview**: transport (start, frame back, play, stop, frame forward, end, loop), timecode, audio meter, playback speed, aspect ratio, zoom, safe areas, snapshot (PNG), fullscreen. Drag the selected layer to move it, drag a corner to scale, drag the top handle to rotate, and scroll to scale.
- **Right — inspector**: tabs for the selection (Video/Layout, Text, Audio, Effects, Color, Animation) or Transition properties.
- **Bottom — timeline**: tools, tracks, ruler, clips, transitions, markers. Drag its top edge to resize.

On phones, the bottom tab bar switches between **Assets**, **Preview** and **Inspector**, and the timeline stays visible.

## Typical workflow

1. **Import**: Media → *Import media*, or drop files on the panel or the timeline.
2. **Arrange**: double-click or drag assets onto tracks. Move with drag (to any track — tracks are generic layers; higher tracks are drawn on top), trim with clip edges, split with **S** (or razor tool **C**). Click a track's colour bar to change its label/colour or move it up/down.
3. **Transitions**: select a clip that touches the next one and click a transition, drag a transition onto a cut, or use *All* to apply to every cut.
4. **Effects / colour**: select clips and click an effect, or click with nothing selected to create an adjustment layer. Grade in the Color tab.
5. **Text**: Text → template or *+ Text*; style and animate in the Text tab.
6. **Animate**: click ◆ next to a property to keyframe it at the playhead, then shape easing in Animation → Graph editor.
7. **Audio**: Audio/Sound FX libraries, then volume, fades, pitch, effects, ducking in the Audio tab.
8. **Export**: choose format, resolution, fps and quality, then add to the render queue. The file downloads when it finishes.

## AI tools

- **Prompt editing**: e.g. *"Tambahkan efek cinematic pada semua klip"*, *"Make the colours darker and more dramatic"*, *"Sinkronkan transisi dengan beat musik"*. Review the plan, then **Approve & apply**. Undo with Ctrl+Z.
- **Text to video / Script to video**: produce a storyboard (scenes, durations, visual queries, text, transitions, SFX, music), then **Build timeline**.
- **Auto edit**: pick source videos and a target length.
- **Subtitles**: auto subtitle (needs a server STT key) or import SRT/VTT; export SRT/VTT.
- **Smart tools**: silence removal, scene detection, beat sync, auto colour, auto reframe (9:16, 1:1, 4:5, 16:9), audio cleanup, voice enhancement, suggested transitions/SFX.

## Projects & cloud

- Everything autosaves locally. Cloud sync starts automatically (as a guest, or after *Sign in with Spacefast*).
- **Open → Cloud library** lists cloud projects; open one on another device to download the project and its media.
- **Version history** (clock icon): open or restore any of the last 25 revisions.
- **Share** (link icon): copies a read-only link; recipients open a copy.
- **Import/Export JSON**: portable project files (media is referenced by id; keep the media or use the cloud).
- If two devices edit the same project, a **conflict dialog** asks which version to keep.

## Keyboard shortcuts

Space play/pause · ←/→ frame · Shift+←/→ 1 s · Home/End · S split · Del delete · Shift+Del ripple delete · Ctrl+D duplicate · Ctrl+G / Ctrl+Shift+G group/ungroup · Ctrl+Z / Ctrl+Shift+Z undo/redo · Ctrl+S save · Ctrl+A select all · V/C select/razor · M marker · +/- zoom.
