import type { ConversionFormat } from '@/domain/entities/Document';
import type { YouTubeMode } from '@/domain/entities/YouTubeMedia';

export type CategoryId = 'pdf' | 'word' | 'excel' | 'gambar' | 'youtube';

export type CategoryRoutePath =
  | '/kategori/pdf'
  | '/kategori/word'
  | '/kategori/excel'
  | '/kategori/gambar'
  | '/kategori/youtube';

export type RoutePath =
  | '/'
  | CategoryRoutePath
  | '/pdf-to-word'
  | '/pdf-to-excel'
  | '/pdf-to-png'
  | '/pdf-to-jpg'
  | '/pdf-to-webp'
  | '/images-to-pdf'
  | '/text-to-pdf'
  | '/editor-pdf'
  | '/gabung-pdf'
  | '/pisah-pdf'
  | '/youtube-to-mp3'
  | '/youtube-to-mp4'
  | '/bantuan';

export type RouteDefinition =
  | { path: '/'; kind: 'dashboard'; title: string }
  | {
      path: CategoryRoutePath;
      kind: 'category';
      categoryId: CategoryId;
      title: string;
    }
  | {
      path:
        | '/pdf-to-word'
        | '/pdf-to-excel'
        | '/pdf-to-png'
        | '/pdf-to-jpg'
        | '/pdf-to-webp'
        | '/images-to-pdf'
        | '/text-to-pdf';
      kind: 'convert';
      format: ConversionFormat;
      title: string;
    }
  | { path: '/editor-pdf'; kind: 'editor'; title: string }
  | { path: '/gabung-pdf'; kind: 'merge'; title: string }
  | { path: '/pisah-pdf'; kind: 'split'; title: string }
  | {
      path: '/youtube-to-mp3' | '/youtube-to-mp4';
      kind: 'youtube';
      mode: YouTubeMode;
      title: string;
    }
  | { path: '/bantuan'; kind: 'support'; title: string };

export const ROUTES: readonly RouteDefinition[] = [
  {
    path: '/',
    kind: 'dashboard',
    title: 'LokiDocument | Studio Dokumen Lokal',
  },
  {
    path: '/kategori/pdf',
    kind: 'category',
    categoryId: 'pdf',
    title: 'Kategori PDF | LokiDocument',
  },
  {
    path: '/kategori/word',
    kind: 'category',
    categoryId: 'word',
    title: 'Kategori Word & Teks | LokiDocument',
  },
  {
    path: '/kategori/excel',
    kind: 'category',
    categoryId: 'excel',
    title: 'Kategori Excel | LokiDocument',
  },
  {
    path: '/kategori/gambar',
    kind: 'category',
    categoryId: 'gambar',
    title: 'Kategori Gambar | LokiDocument',
  },
  {
    path: '/kategori/youtube',
    kind: 'category',
    categoryId: 'youtube',
    title: 'Kategori YouTube | LokiDocument',
  },
  {
    path: '/pdf-to-word',
    kind: 'convert',
    format: 'pdf-to-docx',
    title: 'PDF ke Word | LokiDocument',
  },
  {
    path: '/pdf-to-excel',
    kind: 'convert',
    format: 'pdf-to-xlsx',
    title: 'PDF ke Excel | LokiDocument',
  },
  {
    path: '/pdf-to-png',
    kind: 'convert',
    format: 'pdf-to-png',
    title: 'PDF ke PNG | LokiDocument',
  },
  {
    path: '/pdf-to-jpg',
    kind: 'convert',
    format: 'pdf-to-jpg',
    title: 'PDF ke JPG | LokiDocument',
  },
  {
    path: '/pdf-to-webp',
    kind: 'convert',
    format: 'pdf-to-webp',
    title: 'PDF ke WebP | LokiDocument',
  },
  {
    path: '/images-to-pdf',
    kind: 'convert',
    format: 'images-to-pdf',
    title: 'Gambar ke PDF | LokiDocument',
  },
  {
    path: '/text-to-pdf',
    kind: 'convert',
    format: 'text-to-pdf',
    title: 'Word / RTF / TXT ke PDF | LokiDocument',
  },
  {
    path: '/editor-pdf',
    kind: 'editor',
    title: 'Editor PDF | LokiDocument',
  },
  {
    path: '/gabung-pdf',
    kind: 'merge',
    title: 'Gabung PDF | LokiDocument',
  },
  {
    path: '/pisah-pdf',
    kind: 'split',
    title: 'Pisah Halaman PDF | LokiDocument',
  },
  {
    path: '/youtube-to-mp3',
    kind: 'youtube',
    mode: 'mp3',
    title: 'YouTube ke MP3 | LokiDocument',
  },
  {
    path: '/youtube-to-mp4',
    kind: 'youtube',
    mode: 'mp4',
    title: 'YouTube ke MP4 | LokiDocument',
  },
  {
    path: '/bantuan',
    kind: 'support',
    title: 'Pusat Bantuan | LokiDocument',
  },
] as const;

const ROUTE_BY_PATH = new Map<string, RouteDefinition>(
  ROUTES.map((route) => [route.path, route])
);

const DEFAULT_ROUTE = ROUTES[0];

export function normalizePathname(rawPathname: string): string {
  const withoutQueryOrHash = rawPathname.split(/[?#]/)[0] ?? '/';
  const trimmed = withoutQueryOrHash.trim().toLowerCase();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutTrailingSlash = withLeadingSlash.replace(/\/+$/, '');
  return withoutTrailingSlash || '/';
}

export function resolveRoute(pathname: string): RouteDefinition {
  const normalized = normalizePathname(pathname);
  return ROUTE_BY_PATH.get(normalized) ?? DEFAULT_ROUTE;
}
