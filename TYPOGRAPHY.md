# LokiDocument Typography & Spacing Reference

Panduan resmi sistem tipografi, skala ukuran huruf, ritme jarak 4px, dan strategi pemuatan fon untuk **LokiDocument**, mengadopsi sistem desain **NoUploadPDF** (`https://designmd.ai/laxmimerit/nouploadpdf`) berbasis sans-serif modern tanpa serif klasik.

---

## 1. Keluarga Fon

Seluruh deklarasi `font-family` terpusat pada `src/presentation/styles/tokens.css`. Tidak ada deklarasi `font-family` literal di luar `tokens.css`.

| Token | Keluarga Fon | Peran |
| :--- | :--- | :--- |
| `--font-display` | `'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` | Judul utama (hero), judul ruang kerja, judul kartu alat, judul bagian |
| `--font-sans` | `'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` | Antarmuka pengguna, paragraf, label kontrol, tombol, menu |
| `--font-mono` | `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` | Angka tabular (`tabular-nums`), persentase progres, rasio kompresi, ukuran berkas, DPI, ID tiket, status antrean |

---

## 2. Skala Modular Tipografi (`--text-*`)

Didefinisikan di `:root` pada `src/presentation/styles/tokens.css` menggunakan satuan `rem` agar menghormati pengaturan aksesibilitas ukuran huruf peramban pengguna.

| Token | Nilai | Ukuran Dasar (16px root) | Line-Height | Letter-Spacing | Penggunaan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--text-xs` | `0.75rem` | 12px | `1.4` | `0` | Teks bantuan, metadata sekunder, status antrean, badge |
| `--text-sm` | `0.8125rem` | 13px | `1.45` | `0` | Tab navigasi, tombol sekunder, label kontrol, deskripsi kartu |
| `--text-base` | `0.875rem` | 14px | `1.5` | `0` | Isi paragraf utama, input formulir, tombol primer |
| `--text-md` | `0.9375rem` | 15px | `1.5` | `-0.005em` | Subjudul hero, ringkasan status konfirmasi |
| `--text-lg` | `1.125rem` | 18px | `1.25` | `-0.015em` | Judul kartu alat di beranda, judul panel status |
| `--text-xl` | `1.375rem` | 22px | `1.2` | `-0.02em` | Judul bagian halaman (`h2`), judul kartu hasil |
| `--text-2xl` | `1.75rem` | 28px | `1.18` | `-0.03em` | Judul `<h1>` ruang kerja (Konversi, Kompresi, Editor, Gabung/Pisah, YouTube, Bantuan) |
| `--text-hero` | `clamp(1.875rem, 1.35rem + 2vw, 2.75rem)` | 30px - 44px | `1.1` | `-0.03em` | Judul `<h1>` utama Beranda (fluid responsif) |

---

## 3. Hierarki Ketebalan (Weight) & Keterbacaan

### Ketebalan Fon (`Instrument Sans` + `JetBrains Mono`)
- **400 (Regular)**: Paragraf deskripsi, input teks, teks bantuan, isi FAQ, nilai teknis mono.
- **500 (Medium)**: Tab navigasi, tombol sekunder, tombol tersegmentasi, chip kategori, metrik mono.
- **600 (SemiBold)**: Judul `<h1>` ruang kerja, judul `<h2>` bagian, judul kartu alat, label kontrol (`control-label`), tombol primer dan CTA unduhan.
- **700 (Bold)**: Judul hero utama pada beranda (`--text-hero`, tracking `-0.03em`).

### Panjang Baris (Measure) & Pembungkusan
- Paragraf deskripsi dan bantuan dibatasi pada **`58ch` hingga `64ch`** agar nyaman dipindai mata tanpa kelelahan horizontal.
- `h1` dan `h2` memakai `text-wrap: balance` pada `base.css` untuk mencegah kata yatim (*orphan*) pada baris terakhir.
- Seluruh paragraf (`p`) memakai `text-wrap: pretty` untuk pemerataan baris yang lebih bersih.
- Seluruh angka dinamis (persentase progres, penghematan kompresi, ukuran KB/MB, jumlah halaman, tingkat zoom) menggunakan `font-variant-numeric: tabular-nums` agar tata letak tidak bergeser saat angka berubah.

---

## 4. Sistem Jarak 4px & Aturan Padding

Seluruh margin, padding, dan gap mengikuti kelipatan **4px** melalui token `--space-*`:

| Token | Nilai | Penggunaan Utama |
| :--- | :--- | :--- |
| `--space-1` | `4px` | Jarak mikro antar label dan sub-teks, padding wadah segmented |
| `--space-2` | `8px` | Jarak ikon dan teks tombol, gap antar pill kecil |
| `--space-3` | `12px` | Padding vertikal tombol primer, padding atas/bawah topbar, gap grid preset |
| `--space-4` | `16px` | Padding kartu kecil/mobile, gap antar kolom input, padding kartu preset kompresi |
| `--space-5` | `20px` | Gap grid katalog alat beranda, padding panel kontrol samping |
| `--space-6` | `24px` | Padding kartu alat beranda, padding panel utama, padding `main-stage` |
| `--space-7` | `28px` | Padding tahap unggah terpusat |
| `--space-8` | `32px` | Jarak antar bagian besar beranda dan kartu hasil konfirmasi |
| `--space-12` | `48px` | Jarak vertikal hero dan tahap fokus |

### Aturan Padding & Interaksi Komponen
- **Kartu Alat Beranda**: Flat `#FFFFFF` / `#1A1A1E` dengan `1px solid var(--border-hairline)`, `padding: var(--space-6)` (24px) di desktop dan `var(--space-5)` (20px) di mobile. Hover mengubah border ke `var(--ink-primary)` dengan angkatan `translateY(-2px)` selama `150ms`.
- **Tombol Primer**: Latar tinta penuh (`var(--cta-primary-bg)` / `var(--cta-primary-ink)`), `padding: var(--space-3) var(--space-5)` (12px 20px), tinggi sentuh minimal `44px` pada mobile.
- **CTA Unduh & Sukses**: Latar hijau zamrud (`var(--accent-vermilion)` `#007D50` + `#FFFFFF`, rasio `5.19:1`).
- **Dropzone**: `1.5px dashed var(--border-strong)` yang beralih ke `var(--accent-soft-bg)` dan `var(--accent-vermilion)` saat `dragover`.

---

## 5. Performa Fon (Zero FOIT / Zero CLS)

Diterapkan pada `index.html`:

1. **Preconnect awal** ke `https://fonts.googleapis.com` dan `https://fonts.gstatic.com` (dengan `crossorigin`) untuk memangkas latensi DNS + TLS.
2. **Subset bobot terukur**: hanya memuat `Instrument Sans` (`400;500;600;700`) dan `JetBrains Mono` (`400;500`) tanpa keluarga serif tambahan.
3. **`display=swap`** pada URL Google Fonts mencegah *Flash of Invisible Text* (FOIT) sehingga teks langsung terbaca memakai fon sistem cadangan (`-apple-system`, `Segoe UI`, `ui-monospace`) sambil menunggu fon web siap.
4. **Anti-aliasing konsisten**: `-webkit-font-smoothing: antialiased` dan `-moz-osx-font-smoothing: grayscale` pada `body`.
