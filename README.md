# FALL VIDEO STUDIO

Editor video profesional berbasis web dengan asisten AI, dibangun di atas **Spacefast Zero** (database, auth, storage, realtime) dan berjalan sepenuhnya di browser: desktop, tablet, dan ponsel.

> A professional, AI-assisted browser video editor built on Spacefast Zero. English technical documentation lives in [`docs/`](docs/).

## Sorotan

| Area | Isi |
| --- | --- |
| Timeline | Multi-track dengan **layer fleksibel** (klip apa pun boleh di track mana pun; tipe track hanya label/warna yang bisa diganti), split/trim/ripple/duplicate/move antar-track, snap, magnetic, multi-select + marquee, grup, compound clip, freeze frame, lock/hide/mute/solo, zoom (Ctrl+scroll / pinch), marker, waveform, filmstrip, keyframe |
| Render | Compositor **WebGL2** yang sama untuk preview dan ekspor: 13 blend mode, transform/crop/flip/mask, chroma key, color grading, LUT 3D, efek & transisi GPU |
| Preset | **120 transisi**, **107 efek**, **91 animasi teks**, **55 template teks**, **58 preset gerak**, **51 efek audio**, **30 template video**, **33 preset warna**, **32 latar belakang**, **43 SFX + 15 musik** hasil sintesis (bebas lisensi), **51 Google Fonts** |
| Teks | Animasi per huruf/kata/baris (in/out/loop), gradient, stroke, shadow, glow, blur, kotak latar, efek 3D, subtitle karaoke / highlight kata |
| Audio | Web Audio + AudioWorklet: volume keyframe, fade, pan, pitch independen, reverse, EQ, kompresor, limiter, reverb, echo, noise gate, noise reduction, auto-ducking, normalisasi, deteksi beat/BPM |
| Warna | Exposure → curves → LUT, color wheels lift/gamma/gain, histogram, waveform, vectorscope, before/after |
| Animasi | Keyframe semua properti transform, graph editor dengan easing + kurva bezier, konversi preset gerak ke keyframe, motion tracking titik, stabilisasi |
| AI | Prompt editing (rencana → pratinjau → persetujuan), Text-to-Video, Script-to-Video (storyboard), Auto Edit, Auto Subtitle (ID/EN), hapus hening, deteksi adegan, beat sync, auto reframe/smart crop, auto color, audio cleanup. Memakai Claude lewat server (kunci tidak pernah ke browser) **atau** perencana lokal berbasis aturan saat kunci tidak ada |
| Aset online | Pexels, Pixabay, Unsplash, Freesound lewat API resmi (proxy server), favorit, terakhir dipakai, download manager, **License Manager**; Mixkit/Videvo/Coverr/LottieFiles/SVG Repo sebagai direktori |
| Ekspor | **MP4 (H.264)**, **WebM (VP9)**, **GIF**, **WAV**, **MP3**; 480p–4K, 24–60 fps, bitrate, rentang, antrean render dengan pause/batal/ETA |
| Cloud (Spacefast) | Autosave lokal (IndexedDB/OPFS), sinkronisasi cloud dengan deteksi konflik, riwayat versi, pemulihan, buka di perangkat lain, upload media berpotongan & dapat dilanjutkan, tautan berbagi read-only |

Status lengkap tiap fitur (selesai / parsial / belum) ada di [`docs/FEATURES.md`](docs/FEATURES.md). Fitur yang belum bisa dikerjakan dengan benar di browser dicatat terus terang di sana dan tidak ditampilkan sebagai tombol palsu.

## Mulai cepat

```bash
npm install -g spacefast        # CLI Spacefast (Node.js ≥ 22.19)
npm install                     # dependensi proyek
npm run dev                     # sf dev --port 4173
```

`sf dev` mencetak URL privat (dengan token `#zero-dev-capability=…`). Buka URL itu di Chrome/Edge/Safari/Firefox terbaru.

Publikasi ke Spacefast:

```bash
sf login
sf publish                      # membangun & menerbitkan Space
```

Kunci API (opsional: AI, speech-to-text, stok) diatur **di server**. Lihat [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md).

## Dokumentasi

- [Instalasi & deploy](docs/INSTALL.md)
- [Konfigurasi API & variabel lingkungan](docs/CONFIGURATION.md)
- [Database & sinkronisasi Spacefast](docs/DATABASE.md)
- [Arsitektur](docs/ARCHITECTURE.md)
- [Panduan penggunaan](docs/USAGE.md)
- [Status fitur](docs/FEATURES.md)
- [Pengujian](docs/TESTING.md)

## Struktur

```text
server/index.ts        Capsule Spacefast Zero: skema, query, mutation, endpoint (AI, stok, STT)
server/ai.ts           Klien Claude Messages API (fetch, structured output)
server/providers.ts    Pexels / Pixabay / Freesound / Unsplash
server/stt.ts          Speech-to-text (Deepgram / Whisper-compatible)
shared/                Model proyek, operasi edit, keyframe, subtitle, validasi, semua preset
client/engine/         WebGL2 renderer, shader, teks, audio, ekspor, analisis video
client/state/          Store + undo/redo, autosave, sinkronisasi cloud, aksi editor
client/ai/             Perencana AI lokal, eksekutor rencana, smart tools
client/ui/             Antarmuka (Preact): timeline, preview, inspector, panel, dialog
pages/index.tsx        Halaman editor ("use client")
tests/  e2e/           Unit test, self-test GPU, uji end-to-end Playwright
```

## Lisensi

Kode FALL VIDEO STUDIO berada di repositori ini. Aset pihak ketiga yang diunduh lewat Online Asset Library mengikuti lisensi penyedianya masing-masing, yang dicatat otomatis di License Manager.
