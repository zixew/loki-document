# LokiDocument Typography & Spacing Reference

Panduan resmi sistem tipografi, skala ukuran huruf, ritme jarak 4px, dan strategi pemuatan fon untuk **LokiDocument** (Editorial Print Studio).

---

## 1. Keluarga Fon

Seluruh deklarasi `font-family` terpusat pada `src/presentation/styles/tokens.css`. Tidak ada deklarasi `font-family` literal di luar `tokens.css`.

| Token | Keluarga Fon | Peran |
| :--- | :--- | :--- |
| `--font-display` | `'Fraunces', Georgia, serif` | Judul utama (hero), judul ruang kerja, judul kartu alat, judul status |
| `--font-sans` | `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif` | Antarmuka pengguna, paragraf, label kontrol, tombol, menu |
| `--font-mono` | `'JetBrains Mono', ui-monospace, monospace` | Angka tabular (`tabular-nums`), persentase progres, ukuran berkas, DPI, ID tiket, kode rentang halaman |

---

## 2. Skala Modular Tipografi (`--text-*`)

Didefinisikan di `:root` pada `src/presentation/styles/tokens.css` menggunakan satuan `rem` agar menghormati pengaturan aksesibilitas ukuran huruf peramban pengguna.

| Token | Nilai | Ukuran Dasar (16px root) | Line-Height | Letter-Spacing | Penggunaan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--text-xs` | `0.75rem` | 12px | `1.4` | `0` | Teks bantuan, metadata sekunder, keterangan kecil, badge |
| `--text-sm` | `0.8125rem` | 13px | `1.45` | `0` | Tab navigasi, tombol sekunder, label kontrol, deskripsi kartu |
| `--text-base` | `0.875rem` | 14px | `1.5` | `0` | Isi paragraf utama, input formulir, tombol primer |
| `--text-md` | `0.9375rem` | 15px | `1.5` | `-0.005em` | Subjudul hero, ringkasan status konfirmasi |
| `--text-lg` | `1.125rem` | 18px | `1.28` | `-0.015em` | Judul kartu alat di beranda, judul panel status |
| `--text-xl` | `1.375rem` | 22px | `1.22` | `-0.02em` | Judul bagian halaman, judul kartu konfirmasi hasil |
| `--text-2xl` | `1.75rem` | 28px | `1.18` | `-0.02em` | Judul `<h1>` ruang kerja (Konversi, Editor, Gabung/Pisah, Bantuan) |
| `--text-hero` | `clamp(1.875rem, 1.35rem + 2vw, 2.75rem)` | 30px - 44px | `1.12` | `-0.025em` | Judul `<h1>` utama Beranda (fluid responsif) |

---

## 3. Hierarki Ketebalan (Weight) & Keterbacaan

### Ketebalan Fon
- **400 (Regular)**: Paragraf deskripsi, input teks, teks bantuan, isi FAQ.
- **500 (Medium)**: Judul `<h1>` display (`Fraunces`), tab navigasi, tombol sekunder, tombol tersegmentasi.
- **600 (SemiBold)**: Judul kartu alat, label kontrol (`control-label`), tombol primer, persentase progres, ID tiket.
- **700 (Bold)**: Judul hero `Fraunces` pada beranda dan penekanan angka penting.

### Panjang Baris (Measure) & Pembungkusan
- Paragraf deskripsi dan bantuan dibatasi pada **`58ch` hingga `68ch`** (`max-width: 58ch` untuk subjudul ruang kerja, `max-width: 64ch` untuk subjudul hero) agar nyaman dipindai mata tanpa kelelahan horizontal.
- `h1` dan `h2` memakai `text-wrap: balance` (didefinisikan di `base.css`) untuk menghindari kata yatim (*orphan*) pada baris terakhir.
- Seluruh angka dinamis (persentase progres, ukuran KB/MB, jumlah halaman, tingkat zoom) menggunakan `font-variant-numeric: tabular-nums` agar tata letak tidak bergeser saat angka berubah.

---

## 4. Sistem Jarak 4px & Aturan Padding

Seluruh margin, padding, dan gap mengikuti kelipatan **4px** melalui token `--space-*`:

| Token | Nilai | Penggunaan Utama |
| :--- | :--- | :--- |
| `--space-1` | `4px` | Jarak mikro antar label dan sub-teks, padding wadah segmented |
| `--space-2` | `8px` | Jarak ikon dan teks tombol, gap antar pill kecil |
| `--space-3` | `12px` | Padding vertikal tombol primer, padding atas/bawah topbar |
| `--space-4` | `16px` | Padding kartu kecil/mobile, gap antar kolom input |
| `--space-5` | `20px` | Gap grid katalog alat beranda, padding panel kontrol samping |
| `--space-6` | `24px` | Padding kartu alat beranda, padding panel utama, padding `main-stage` |
| `--space-7` | `28px` | Padding tahap unggah terpusat |
| `--space-8` | `32px` | Jarak antar bagian besar beranda dan kartu hasil konfirmasi |
| `--space-12` | `48px` | Jarak vertikal hero dan tahap fokus |

### Aturan Padding Komponen
- **Kartu Alat Beranda**: `padding: var(--space-6)` (24px) di desktop, `var(--space-5)` (20px) di mobile, `gap: var(--space-3)` (12px).
- **Tombol Primer**: `padding: var(--space-3) var(--space-5)` (12px 20px), tinggi sentuh minimal `44px` pada mobile.
- **Tombol Sekunder & Pill Kategori**: `padding: var(--space-2) var(--space-4)` (8px 16px).
- **Panel Fokus & Dialog Konfirmasi**: `padding: var(--space-8)` (32px) di desktop, `var(--space-5)` (20px) di mobile.

---

## 5. Performa Fon (Zero FOIT / Zero CLS)

Diterapkan pada `index.html`:

1. **Preconnect awal** ke `https://fonts.googleapis.com` dan `https://fonts.gstatic.com` (dengan `crossorigin`) untuk memangkas latensi DNS + TLS.
2. **Subset bobot terukur**: hanya memuat bobot yang benar-benar dipakai (`Fraunces` 500/600/700, `Plus Jakarta Sans` 400/500/600/700, `JetBrains Mono` 400/500/600).
3. **`display=swap`** pada URL Google Fonts mencegah *Flash of Invisible Text* (FOIT) sehingga teks langsung terbaca memakai fon sistem cadangan (`Georgia`, `-apple-system`, `ui-monospace`) sambil menunggu fon web siap.
4. **Anti-aliasing konsisten**: `-webkit-font-smoothing: antialiased` dan `-moz-osx-font-smoothing: grayscale` pada `body`.
