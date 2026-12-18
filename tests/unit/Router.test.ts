import { describe, expect, it } from 'vitest';
import {
  normalizePathname,
  resolveRoute,
  ROUTES,
} from '@/presentation/routing/routes';

describe('Client-Side Route Resolution', () => {
  it('resolves every category route and dedicated tool route with its exact kind, format, and title', () => {
    expect(resolveRoute('/')).toEqual({
      path: '/',
      kind: 'dashboard',
      title: 'LokiDocument | Studio Dokumen Lokal',
    });

    expect(resolveRoute('/kategori/pdf')).toEqual({
      path: '/kategori/pdf',
      kind: 'category',
      categoryId: 'pdf',
      title: 'Kategori PDF | LokiDocument',
    });

    expect(resolveRoute('/kategori/word')).toEqual({
      path: '/kategori/word',
      kind: 'category',
      categoryId: 'word',
      title: 'Kategori Word & Teks | LokiDocument',
    });

    expect(resolveRoute('/kategori/excel')).toEqual({
      path: '/kategori/excel',
      kind: 'category',
      categoryId: 'excel',
      title: 'Kategori Excel | LokiDocument',
    });

    expect(resolveRoute('/kategori/gambar')).toEqual({
      path: '/kategori/gambar',
      kind: 'category',
      categoryId: 'gambar',
      title: 'Kategori Gambar | LokiDocument',
    });

    expect(resolveRoute('/kategori/video')).toEqual({
      path: '/kategori/video',
      kind: 'category',
      categoryId: 'video',
      title: 'Kategori Video & Audio | LokiDocument',
    });

    expect(resolveRoute('/kategori/youtube')).toEqual({
      path: '/kategori/youtube',
      kind: 'category',
      categoryId: 'youtube',
      title: 'Kategori YouTube | LokiDocument',
    });

    expect(resolveRoute('/pdf-to-word')).toEqual({
      path: '/pdf-to-word',
      kind: 'convert',
      format: 'pdf-to-docx',
      title: 'PDF ke Word | LokiDocument',
    });

    expect(resolveRoute('/pdf-to-excel')).toEqual({
      path: '/pdf-to-excel',
      kind: 'convert',
      format: 'pdf-to-xlsx',
      title: 'PDF ke Excel | LokiDocument',
    });

    expect(resolveRoute('/pdf-to-png')).toEqual({
      path: '/pdf-to-png',
      kind: 'convert',
      format: 'pdf-to-png',
      title: 'PDF ke PNG | LokiDocument',
    });

    expect(resolveRoute('/pdf-to-jpg')).toEqual({
      path: '/pdf-to-jpg',
      kind: 'convert',
      format: 'pdf-to-jpg',
      title: 'PDF ke JPG | LokiDocument',
    });

    expect(resolveRoute('/pdf-to-webp')).toEqual({
      path: '/pdf-to-webp',
      kind: 'convert',
      format: 'pdf-to-webp',
      title: 'PDF ke WebP | LokiDocument',
    });

    expect(resolveRoute('/images-to-pdf')).toEqual({
      path: '/images-to-pdf',
      kind: 'convert',
      format: 'images-to-pdf',
      title: 'Gambar ke PDF | LokiDocument',
    });

    expect(resolveRoute('/text-to-pdf')).toEqual({
      path: '/text-to-pdf',
      kind: 'convert',
      format: 'text-to-pdf',
      title: 'Word / RTF / TXT ke PDF | LokiDocument',
    });

    expect(resolveRoute('/editor-pdf')).toEqual({
      path: '/editor-pdf',
      kind: 'editor',
      title: 'Editor PDF | LokiDocument',
    });

    expect(resolveRoute('/gabung-pdf')).toEqual({
      path: '/gabung-pdf',
      kind: 'merge',
      title: 'Gabung PDF | LokiDocument',
    });

    expect(resolveRoute('/pisah-pdf')).toEqual({
      path: '/pisah-pdf',
      kind: 'split',
      title: 'Pisah Halaman PDF | LokiDocument',
    });

    expect(resolveRoute('/kompres-pdf')).toEqual({
      path: '/kompres-pdf',
      kind: 'compress',
      mode: 'pdf',
      title: 'Kompres PDF | LokiDocument',
    });

    expect(resolveRoute('/kompres-gambar')).toEqual({
      path: '/kompres-gambar',
      kind: 'compress',
      mode: 'image',
      title: 'Kompres Gambar | LokiDocument',
    });

    expect(resolveRoute('/kompres-word')).toEqual({
      path: '/kompres-word',
      kind: 'compress',
      mode: 'word',
      title: 'Kompres Word (.docx) | LokiDocument',
    });

    expect(resolveRoute('/kompres-excel')).toEqual({
      path: '/kompres-excel',
      kind: 'compress',
      mode: 'excel',
      title: 'Kompres Excel (.xlsx) | LokiDocument',
    });

    expect(resolveRoute('/youtube-to-mp3')).toEqual({
      path: '/youtube-to-mp3',
      kind: 'youtube',
      mode: 'mp3',
      title: 'YouTube ke MP3 | LokiDocument',
    });

    expect(resolveRoute('/youtube-to-mp4')).toEqual({
      path: '/youtube-to-mp4',
      kind: 'youtube',
      mode: 'mp4',
      title: 'YouTube ke MP4 | LokiDocument',
    });

    expect(resolveRoute('/gabung-word')).toEqual({
      path: '/gabung-word',
      kind: 'word-tool',
      mode: 'merge',
      title: 'Gabung Word (.docx) | LokiDocument',
    });

    expect(resolveRoute('/word-to-text')).toEqual({
      path: '/word-to-text',
      kind: 'word-tool',
      mode: 'to-text',
      title: 'Word ke Teks & Markdown | LokiDocument',
    });

    expect(resolveRoute('/word-to-html')).toEqual({
      path: '/word-to-html',
      kind: 'word-tool',
      mode: 'to-html',
      title: 'Word ke HTML | LokiDocument',
    });

    expect(resolveRoute('/text-to-word')).toEqual({
      path: '/text-to-word',
      kind: 'word-tool',
      mode: 'from-markdown',
      title: 'Teks / Markdown ke Word | LokiDocument',
    });

    expect(resolveRoute('/excel-to-csv')).toEqual({
      path: '/excel-to-csv',
      kind: 'excel-tool',
      mode: 'to-csv',
      title: 'Excel ke CSV & JSON | LokiDocument',
    });

    expect(resolveRoute('/csv-to-excel')).toEqual({
      path: '/csv-to-excel',
      kind: 'excel-tool',
      mode: 'from-csv',
      title: 'CSV / JSON ke Excel | LokiDocument',
    });

    expect(resolveRoute('/excel-to-pdf')).toEqual({
      path: '/excel-to-pdf',
      kind: 'excel-tool',
      mode: 'to-pdf',
      title: 'Excel ke PDF | LokiDocument',
    });

    expect(resolveRoute('/gabung-excel')).toEqual({
      path: '/gabung-excel',
      kind: 'excel-tool',
      mode: 'merge',
      title: 'Gabung Excel (.xlsx) | LokiDocument',
    });

    expect(resolveRoute('/kompres-video')).toEqual({
      path: '/kompres-video',
      kind: 'video-tool',
      mode: 'compress',
      title: 'Kompres Video | LokiDocument',
    });

    expect(resolveRoute('/konversi-video')).toEqual({
      path: '/konversi-video',
      kind: 'video-tool',
      mode: 'convert',
      title: 'Konversi Video | LokiDocument',
    });

    expect(resolveRoute('/potong-video')).toEqual({
      path: '/potong-video',
      kind: 'video-tool',
      mode: 'trim',
      title: 'Potong Video | LokiDocument',
    });

    expect(resolveRoute('/video-ke-audio')).toEqual({
      path: '/video-ke-audio',
      kind: 'video-tool',
      mode: 'to-audio',
      title: 'Video ke Audio | LokiDocument',
    });

    expect(resolveRoute('/video-ke-gif')).toEqual({
      path: '/video-ke-gif',
      kind: 'video-tool',
      mode: 'to-gif',
      title: 'Video ke GIF | LokiDocument',
    });

    expect(resolveRoute('/bisukan-video')).toEqual({
      path: '/bisukan-video',
      kind: 'video-tool',
      mode: 'mute',
      title: 'Bisukan Video | LokiDocument',
    });

    expect(resolveRoute('/ubah-video')).toEqual({
      path: '/ubah-video',
      kind: 'video-tool',
      mode: 'transform',
      title: 'Putar, Balik & Kecepatan Video | LokiDocument',
    });

    expect(resolveRoute('/gabung-video')).toEqual({
      path: '/gabung-video',
      kind: 'video-tool',
      mode: 'merge',
      title: 'Gabung Video | LokiDocument',
    });

    expect(resolveRoute('/kompres-audio')).toEqual({
      path: '/kompres-audio',
      kind: 'video-tool',
      mode: 'compress-audio',
      title: 'Kompres Audio | LokiDocument',
    });

    expect(resolveRoute('/konversi-audio')).toEqual({
      path: '/konversi-audio',
      kind: 'video-tool',
      mode: 'convert-audio',
      title: 'Konversi Audio | LokiDocument',
    });

    expect(resolveRoute('/video-ke-gambar')).toEqual({
      path: '/video-ke-gambar',
      kind: 'video-tool',
      mode: 'to-frames',
      title: 'Video ke Gambar | LokiDocument',
    });

    expect(resolveRoute('/konversi-gambar')).toEqual({
      path: '/konversi-gambar',
      kind: 'image-tool',
      mode: 'convert',
      title: 'Konversi Gambar | LokiDocument',
    });

    expect(resolveRoute('/gambar-ke-teks')).toEqual({
      path: '/gambar-ke-teks',
      kind: 'image-tool',
      mode: 'ocr',
      title: 'Gambar ke Teks (OCR) | LokiDocument',
    });

    expect(resolveRoute('/pdf-ke-teks')).toEqual({
      path: '/pdf-ke-teks',
      kind: 'pdf-to-text',
      title: 'PDF ke Teks / MD / HTML | LokiDocument',
    });

    expect(resolveRoute('/word-ke-gambar')).toEqual({
      path: '/word-ke-gambar',
      kind: 'word-tool',
      mode: 'to-image',
      title: 'Word ke Gambar | LokiDocument',
    });

    expect(resolveRoute('/excel-ke-word')).toEqual({
      path: '/excel-ke-word',
      kind: 'excel-tool',
      mode: 'to-word',
      title: 'Excel ke Word & HTML | LokiDocument',
    });

    expect(resolveRoute('/privasi')).toEqual({
      path: '/privasi',
      kind: 'privacy',
      title: 'Privasi & Keamanan Data | LokiDocument',
    });

    expect(resolveRoute('/bantuan')).toEqual({
      path: '/bantuan',
      kind: 'support',
      title: 'Pusat Bantuan | LokiDocument',
    });

    expect(ROUTES).toHaveLength(49);
  });

  it('normalizes trailing slashes, uppercase paths, and query/hash fragments', () => {
    expect(normalizePathname('/PDF-TO-JPG/')).toBe('/pdf-to-jpg');
    expect(normalizePathname('/KATEGORI/YOUTUBE/')).toBe('/kategori/youtube');
    expect(normalizePathname('/youtube-to-mp3///?ref=cat#top')).toBe(
      '/youtube-to-mp3'
    );
    expect(normalizePathname('/gabung-pdf///?ref=home#top')).toBe('/gabung-pdf');
    expect(normalizePathname('')).toBe('/');
    expect(resolveRoute('/PDF-TO-JPG/').path).toBe('/pdf-to-jpg');
    expect(resolveRoute('/KATEGORI/PDF/').path).toBe('/kategori/pdf');
  });

  it('falls back safely to dashboard for unknown paths', () => {
    expect(resolveRoute('/tidak-ditemukan')).toEqual(resolveRoute('/'));
    expect(resolveRoute('/kategori/tidak-ada')).toEqual(resolveRoute('/'));
    expect(resolveRoute('/pdf-to-unknown/123')).toEqual(resolveRoute('/'));
  });
});
