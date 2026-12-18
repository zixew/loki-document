import { describe, expect, it } from 'vitest';
import { enMessages } from '@/presentation/i18n/en';
import { idMessages } from '@/presentation/i18n/id';
import { fmt } from '@/presentation/i18n/I18nContext';

function collectKeyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) {
    const hasObjectItems = value.some(
      (item) => item !== null && typeof item === 'object'
    );
    if (!hasObjectItems) {
      return [prefix];
    }
    return value.flatMap((item, index) =>
      collectKeyPaths(item, `${prefix}[${index}]`)
    );
  }
  if (value !== null && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .flatMap((key) => {
        const nextPath = prefix ? `${prefix}.${key}` : key;
        return collectKeyPaths(
          (value as Record<string, unknown>)[key],
          nextPath
        );
      });
  }
  return [prefix];
}

function collectStringLeaves(
  value: unknown,
  prefix = ''
): Array<{ path: string; text: string }> {
  if (typeof value === 'string') {
    return [{ path: prefix, text: value }];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      collectStringLeaves(item, `${prefix}[${index}]`)
    );
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(
      ([key, child]) =>
        collectStringLeaves(child, prefix ? `${prefix}.${key}` : key)
    );
  }
  return [];
}

describe('i18n dictionary parity and hygiene', () => {
  it('maintains identical deep key structure between Indonesian and English', () => {
    const idKeys = collectKeyPaths(idMessages);
    const enKeys = collectKeyPaths(enMessages);

    expect(idKeys).toEqual(enKeys);
  });

  it('contains zero empty strings in both locales', () => {
    const emptyId = collectStringLeaves(idMessages).filter(
      (leaf) => leaf.text.trim().length === 0
    );
    const emptyEn = collectStringLeaves(enMessages).filter(
      (leaf) => leaf.text.trim().length === 0
    );

    expect(emptyId).toEqual([]);
    expect(emptyEn).toEqual([]);
  });

  it('contains zero em dashes in both locales', () => {
    const emDash = '\u2014';
    const idWithEmDash = collectStringLeaves(idMessages).filter((leaf) =>
      leaf.text.includes(emDash)
    );
    const enWithEmDash = collectStringLeaves(enMessages).filter((leaf) =>
      leaf.text.includes(emDash)
    );

    expect(idWithEmDash).toEqual([]);
    expect(enWithEmDash).toEqual([]);
  });

  it('includes privacy, targetSize, officeCompress, videoTools, and all new routes', () => {
    const requiredRoutes = [
      '/privasi',
      '/kompres-word',
      '/kompres-excel',
      '/kategori/video',
      '/kompres-video',
      '/konversi-video',
      '/potong-video',
      '/video-ke-audio',
      '/video-ke-gif',
      '/bisukan-video',
      '/ubah-video',
      '/gabung-video',
      '/kompres-audio',
    ] as const;

    for (const route of requiredRoutes) {
      expect(idMessages.routes[route]).toBeTruthy();
      expect(enMessages.routes[route]).toBeTruthy();
    }

    expect(idMessages.categories.video.title).toBe('Video & Audio');
    expect(enMessages.categories.video.title).toBe('Video & Audio');
    expect(idMessages.privacy.notices.local).toContain('browser');
    expect(enMessages.privacy.notices.local).toContain('browser');
    expect(idMessages.compress.targetSize.metBadge).toBeTruthy();
    expect(enMessages.compress.targetSize.metBadge).toBeTruthy();
    expect(idMessages.officeCompress.wordHeading).toBeTruthy();
    expect(enMessages.officeCompress.wordHeading).toBeTruthy();
    expect(idMessages.videoTools.compress.heading).toBeTruthy();
    expect(enMessages.videoTools.compress.heading).toBeTruthy();
  });

  it('interpolates template variables cleanly in fmt()', () => {
    expect(fmt('Hemat {percent}%', { percent: 42 })).toBe('Hemat 42%');
    expect(fmt('{pages} halaman | {annotations} anotasi', { pages: 3, annotations: 5 })).toBe(
      '3 halaman | 5 anotasi'
    );
    expect(fmt('{count} -> {count}', { count: 2 })).toBe('2 -> 2');
    expect(fmt('Halo {name}', {})).toBe('Halo {name}');
    expect(fmt('Teks polos')).toBe('Teks polos');
  });
});
