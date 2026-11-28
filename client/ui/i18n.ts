// Interface language (English / Bahasa Indonesia).
import { store } from "../state/store";

const ID: Record<string, string> = {
  "New": "Baru", "Open": "Buka", "Save": "Simpan", "Export": "Ekspor", "Undo": "Urungkan", "Redo": "Ulangi", "Settings": "Pengaturan",
  "Media": "Media", "Stock Video": "Video Stok", "Stock Images": "Gambar Stok", "Audio": "Audio", "Sound FX": "Efek Suara", "Transitions": "Transisi",
  "Effects": "Efek", "Text": "Teks", "Motion": "Gerak", "Stickers": "Stiker", "Shapes": "Bentuk", "Backgrounds": "Latar", "LUT & Filters": "LUT & Filter",
  "Templates": "Template", "AI Tools": "Alat AI", "Licenses": "Lisensi", "Import media": "Impor media", "Saved": "Tersimpan", "Saving…": "Menyimpan…",
  "Unsaved": "Belum disimpan", "Cloud": "Cloud", "Local only": "Hanya lokal", "Synced": "Tersinkron", "Syncing…": "Sinkronisasi…", "Offline": "Luring",
  "Conflict": "Konflik", "Pending": "Tertunda", "Video": "Video", "Color": "Warna", "Animation": "Animasi", "Transition": "Transisi", "Split": "Potong",
  "Delete": "Hapus", "Ripple delete": "Hapus & rapatkan", "Duplicate": "Duplikat", "Group": "Grupkan", "Ungroup": "Lepas grup", "Snap": "Snap",
  "Magnetic": "Magnetis", "Add track": "Tambah trek", "Nothing selected": "Tidak ada yang dipilih", "Search": "Cari", "Add to project": "Tambah ke proyek",
  "Apply": "Terapkan", "Apply to all cuts": "Terapkan ke semua potongan", "Projects": "Proyek", "Preview quality": "Kualitas pratinjau",
  "Select a clip on the timeline to edit its properties.": "Pilih klip di timeline untuk mengedit propertinya.",
  "Drop media here or click Import": "Letakkan media di sini atau klik Impor", "Assets": "Aset", "Preview": "Pratinjau", "Inspector": "Properti",
};

export function t(key: string): string {
  return store.get().language === "id" ? ID[key] ?? key : key;
}
