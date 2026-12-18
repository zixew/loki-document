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

    expect(resolveRoute('/bantuan')).toEqual({
      path: '/bantuan',
      kind: 'support',
      title: 'Pusat Bantuan | LokiDocument',
    });

    expect(ROUTES).toHaveLength(19);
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
