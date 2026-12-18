import type { DocumentInput } from '@/domain/entities/Document';
import type { IPdfEngine } from '@/domain/ports/Engines';

export class CreateSamplePdfUseCase {
  private readonly pdfEngine: IPdfEngine;

  constructor(pdfEngine: IPdfEngine) {
    this.pdfEngine = pdfEngine;
  }

  public async execute(variant: 'laporan' | 'lampiran' = 'laporan'): Promise<DocumentInput> {
    if (variant === 'lampiran') {
      const title = 'Lampiran Ringkasan Studio LokiDocument';
      const paragraphs = [
        'LAMPIRAN A: DAFTAR PEMERIKSAAN CETAK DAN ARSIP',
        'Dokumen ini dibuat secara nyata di peramban menggunakan mesin PDF LokiDocument untuk menguji penggabungan berkas dan pemisahan halaman.',
        '1. Verifikasi margin halaman A4 dan nomor halaman berurutan.',
        '2. Pastikan resolusi gambar keluaran 150 DPI untuk pratinjau atau 300 DPI untuk cetak.',
        '3. Gunakan mode OCR otomatis saat mengekstrak teks dari dokumen hasil pindai.',
        'Catatan Editorial: Semua proses konversi dan penyuntingan dijalankan secara lokal tanpa mengunggah berkas ke server eksternal.',
      ];

      const bytes = await this.pdfEngine.textToPdf(title, paragraphs);
      return {
        id: `sample-lampiran-${Date.now()}`,
        name: 'Lampiran-Studio-LokiDocument.pdf',
        mimeType: 'application/pdf',
        bytes,
        sizeBytes: bytes.byteLength,
      };
    }

    const title = 'Laporan Editorial LokiDocument 2026';
    const fillerBlocks = [
      'RINGKASAN EKSEKUTIF STUDIO DOKUMEN',
      'LokiDocument adalah ruang kerja dokumen lokal bergaya Editorial Print Studio. Dokumen contoh tiga halaman ini dibuat secara langsung sebagai berkas PDF asli untuk menguji konversi DOCX, ekspor gambar PNG/JPG/WebP, pemindaian OCR, penyuntingan halaman, serta penggabungan dan pemisahan berkas.',
      'BAGIAN I: ARSITEKTUR PEMROSESAN LOKAL',
      'Seluruh alur kerja dokumen diproses di dalam peramban pengguna. Lapisan domain memisahkan aturan bisnis dari pustaka PDF, OCR, dan kompresi arsip sehingga setiap fitur dapat diuji dan dipelihara dengan konsisten.',
      'Kualitas tipografi dan keterbacaan dijaga melalui tata letak terstruktur, margin kertas A4 yang seimbang, serta pemetaan koordinat anotasi yang presisi saat diekspor kembali ke format PDF standar.',
      'Setiap halaman dalam dokumen contoh ini mengandung teks tertanam sehingga konversi ke Word (.docx) dapat langsung mengekstrak paragraf, sementara mode Paksa OCR akan merender halaman ke kanvas terlebih dahulu sebelum memindainya dengan mesin pengenalan karakter.',
      '\f',
      'BAGIAN II: PANDUAN PENGUJIAN EDITOR PDF',
      'Buka dokumen ini di tab Editor PDF untuk mencoba pemutaran halaman 90 derajat, pengurutan ulang posisi halaman, penyisipan halaman kosong, serta penambahan catatan teks, sorotan kuning, dan stempel tanda tangan.',
      'Saat tombol Ekspor PDF ditekan, seluruh perubahan urutan, rotasi, dan anotasi ditulis secara permanen ke dalam berkas PDF baru yang siap diunduh dan dibuka di pembaca PDF mana pun.',
      '\f',
      'BAGIAN III: PENGGABUNGAN DAN PEMISAHAN HALAMAN',
      'Pada tab Gabung & Pisah, Anda dapat menambahkan beberapa berkas PDF untuk digabungkan dalam urutan antrean, atau memasukkan rentang halaman seperti "1-2, 3" untuk memisahkan dokumen menjadi berkas terpisah atau arsip ZIP.',
      'Rincian Teknis Dokumen Contoh:',
      '- Ukuran kertas: A4 (595 x 842 pt)',
      '- Jumlah halaman target: 3 halaman penuh',
      '- Encoding karakter: WinAnsi tervalidasi untuk kompatibilitas pembaca PDF universal',
      '- Mode pemrosesan: 100% sisi klien tanpa unggahan jaringan',
      'PENUTUP DAN CATATAN REVISI',
      'Terima kasih telah menggunakan LokiDocument. Anda dapat mengganti dokumen contoh ini kapan saja dengan berkas PDF, DOCX, gambar, atau teks dari komputer Anda sendiri.',
      'Arsip ini disusun dengan kepadatan teks yang cukup agar terbentang rapi hingga halaman ketiga, memastikan fitur pemisahan rentang seperti 1-2 dan halaman 3 bekerja secara nyata.',
      'Paragraf tambahan untuk halaman kedua: Dalam praktik produksi cetak editorial, pemeriksaan bukti cetak (proofreading) dilakukan berlapis. Setiap anotasi sorotan dan catatan pinggir harus tetap sejajar dengan struktur halaman asli meski halaman diputar atau disusun ulang.',
      'Paragraf lanjutan mengenai akurasi OCR: Ketika dokumen berasal dari hasil pemindaian kamera atau mesin fotokopi, kepadatan piksel 300 DPI memberikan kontras huruf yang lebih tajam untuk bahasa Indonesia maupun bahasa Inggris.',
      'Paragraf penutup halaman ketiga: Dengan kombinasi konversi lintas format, penyuntingan halaman, dan manajemen berkas gabungan, seluruh kebutuhan pengolahan dokumen harian tersedia dalam satu ruang kerja terpadu.',
      'Daftar Periksa Akhir Produksi LokiDocument:',
      '1. Konversi PDF ke DOCX menghasilkan berkas Word yang dapat disunting ulang.',
      '2. Konversi PDF ke PNG, JPG, dan WebP menghasilkan gambar tajam sesuai DPI pilihan.',
      '3. Konversi Gambar ke PDF menyusun banyak foto menjadi satu berkas PDF rapi.',
      '4. Konversi Teks/DOCX ke PDF menata ulang naskah panjang ke beberapa halaman A4.',
      '5. Editor PDF menyimpan anotasi teks, sorotan, dan tanda tangan langsung ke berkas keluaran.',
      '6. Gabung & Pisah memproses antrean berkas serta validasi rentang halaman secara ketat.',
      'Akhir dokumen contoh LokiDocument. Halaman ini menandai bagian terakhir dari berkas uji tiga halaman.',
      'Lampiran Catatan Teknis Tambahan: Semua koordinat anotasi disimpan dalam rasio ternormalisasi (0 hingga 1) terhadap lebar dan tinggi halaman sehingga posisi catatan tetap akurat pada berbagai tingkat pembesaran layar.',
      'Lampiran Catatan Teknis Tambahan 2: Sistem manajemen memori secara otomatis membersihkan URL objek berkas setelah diunduh atau saat dokumen diganti agar penggunaan RAM peramban tetap efisien.',
      'Lampiran Catatan Teknis Tambahan 3: Validasi rentang halaman menolak format tidak sah seperti rentang terbalik (5-2), nomor halaman nol, atau angka yang melampaui total halaman dokumen.',
      'Lampiran Catatan Teknis Tambahan 4: Seluruh elemen antarmuka mendukung navigasi papan ketik, fokus terlihat jelas, kontras warna WCAG AA pada mode terang maupun gelap, serta pengaturan pengurangan gerak.',
    ];

    const bytes = await this.pdfEngine.textToPdf(title, fillerBlocks);
    return {
      id: `sample-laporan-${Date.now()}`,
      name: 'Laporan-Editorial-LokiDocument.pdf',
      mimeType: 'application/pdf',
      bytes,
      sizeBytes: bytes.byteLength,
    };
  }
}
