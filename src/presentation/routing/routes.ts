import type { ConversionFormat } from '@/domain/entities/Document';
import type { YouTubeMode } from '@/domain/entities/YouTubeMedia';

export type CategoryId = 'pdf' | 'word' | 'excel' | 'gambar' | 'video' | 'youtube';

export type CategoryRoutePath =
  | '/kategori/pdf'
  | '/kategori/word'
  | '/kategori/excel'
  | '/kategori/gambar'
  | '/kategori/video'
  | '/kategori/youtube';

export type CompressMode = 'pdf' | 'image' | 'word' | 'excel';

export type WordToolMode =
  | 'merge'
  | 'to-text'
  | 'to-html'
  | 'from-markdown'
  | 'to-image';

export type ExcelToolMode = 'to-csv' | 'from-csv' | 'to-pdf' | 'merge' | 'to-word';

export type ImageToolMode = 'convert' | 'ocr';

export type VideoToolMode =
  | 'compress'
  | 'convert'
  | 'trim'
  | 'to-audio'
  | 'to-gif'
  | 'mute'
  | 'transform'
  | 'merge'
  | 'compress-audio'
  | 'convert-audio'
  | 'to-frames';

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
  | '/kompres-pdf'
  | '/kompres-gambar'
  | '/kompres-word'
  | '/kompres-excel'
  | '/youtube-to-mp3'
  | '/youtube-to-mp4'
  | '/gabung-word'
  | '/word-to-text'
  | '/word-to-html'
  | '/text-to-word'
  | '/excel-to-csv'
  | '/csv-to-excel'
  | '/excel-to-pdf'
  | '/gabung-excel'
  | '/kompres-video'
  | '/konversi-video'
  | '/potong-video'
  | '/video-ke-audio'
  | '/video-ke-gif'
  | '/bisukan-video'
  | '/ubah-video'
  | '/gabung-video'
  | '/kompres-audio'
  | '/konversi-audio'
  | '/video-ke-gambar'
  | '/konversi-gambar'
  | '/gambar-ke-teks'
  | '/pdf-ke-teks'
  | '/word-ke-gambar'
  | '/excel-ke-word'
  | '/privasi'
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
      path: '/kompres-pdf' | '/kompres-gambar' | '/kompres-word' | '/kompres-excel';
      kind: 'compress';
      mode: CompressMode;
      title: string;
    }
  | {
      path: '/youtube-to-mp3' | '/youtube-to-mp4';
      kind: 'youtube';
      mode: YouTubeMode;
      title: string;
    }
  | {
      path:
        | '/gabung-word'
        | '/word-to-text'
        | '/word-to-html'
        | '/text-to-word'
        | '/word-ke-gambar';
      kind: 'word-tool';
      mode: WordToolMode;
      title: string;
    }
  | {
      path:
        | '/excel-to-csv'
        | '/csv-to-excel'
        | '/excel-to-pdf'
        | '/gabung-excel'
        | '/excel-ke-word';
      kind: 'excel-tool';
      mode: ExcelToolMode;
      title: string;
    }
  | {
      path:
        | '/kompres-video'
        | '/konversi-video'
        | '/potong-video'
        | '/video-ke-audio'
        | '/video-ke-gif'
        | '/bisukan-video'
        | '/ubah-video'
        | '/gabung-video'
        | '/kompres-audio'
        | '/konversi-audio'
        | '/video-ke-gambar';
      kind: 'video-tool';
      mode: VideoToolMode;
      title: string;
    }
  | {
      path: '/konversi-gambar' | '/gambar-ke-teks';
      kind: 'image-tool';
      mode: ImageToolMode;
      title: string;
    }
  | { path: '/pdf-ke-teks'; kind: 'pdf-to-text'; title: string }
  | { path: '/privasi'; kind: 'privacy'; title: string }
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
    path: '/kategori/video',
    kind: 'category',
    categoryId: 'video',
    title: 'Kategori Video & Audio | LokiDocument',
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
    path: '/kompres-pdf',
    kind: 'compress',
    mode: 'pdf',
    title: 'Kompres PDF | LokiDocument',
  },
  {
    path: '/kompres-gambar',
    kind: 'compress',
    mode: 'image',
    title: 'Kompres Gambar | LokiDocument',
  },
  {
    path: '/kompres-word',
    kind: 'compress',
    mode: 'word',
    title: 'Kompres Word (.docx) | LokiDocument',
  },
  {
    path: '/kompres-excel',
    kind: 'compress',
    mode: 'excel',
    title: 'Kompres Excel (.xlsx) | LokiDocument',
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
    path: '/gabung-word',
    kind: 'word-tool',
    mode: 'merge',
    title: 'Gabung Word (.docx) | LokiDocument',
  },
  {
    path: '/word-to-text',
    kind: 'word-tool',
    mode: 'to-text',
    title: 'Word ke Teks & Markdown | LokiDocument',
  },
  {
    path: '/word-to-html',
    kind: 'word-tool',
    mode: 'to-html',
    title: 'Word ke HTML | LokiDocument',
  },
  {
    path: '/text-to-word',
    kind: 'word-tool',
    mode: 'from-markdown',
    title: 'Teks / Markdown ke Word | LokiDocument',
  },
  {
    path: '/excel-to-csv',
    kind: 'excel-tool',
    mode: 'to-csv',
    title: 'Excel ke CSV & JSON | LokiDocument',
  },
  {
    path: '/csv-to-excel',
    kind: 'excel-tool',
    mode: 'from-csv',
    title: 'CSV / JSON ke Excel | LokiDocument',
  },
  {
    path: '/excel-to-pdf',
    kind: 'excel-tool',
    mode: 'to-pdf',
    title: 'Excel ke PDF | LokiDocument',
  },
  {
    path: '/gabung-excel',
    kind: 'excel-tool',
    mode: 'merge',
    title: 'Gabung Excel (.xlsx) | LokiDocument',
  },
  {
    path: '/kompres-video',
    kind: 'video-tool',
    mode: 'compress',
    title: 'Kompres Video | LokiDocument',
  },
  {
    path: '/konversi-video',
    kind: 'video-tool',
    mode: 'convert',
    title: 'Konversi Video | LokiDocument',
  },
  {
    path: '/potong-video',
    kind: 'video-tool',
    mode: 'trim',
    title: 'Potong Video | LokiDocument',
  },
  {
    path: '/video-ke-audio',
    kind: 'video-tool',
    mode: 'to-audio',
    title: 'Video ke Audio | LokiDocument',
  },
  {
    path: '/video-ke-gif',
    kind: 'video-tool',
    mode: 'to-gif',
    title: 'Video ke GIF | LokiDocument',
  },
  {
    path: '/bisukan-video',
    kind: 'video-tool',
    mode: 'mute',
    title: 'Bisukan Video | LokiDocument',
  },
  {
    path: '/ubah-video',
    kind: 'video-tool',
    mode: 'transform',
    title: 'Putar, Balik & Kecepatan Video | LokiDocument',
  },
  {
    path: '/gabung-video',
    kind: 'video-tool',
    mode: 'merge',
    title: 'Gabung Video | LokiDocument',
  },
  {
    path: '/kompres-audio',
    kind: 'video-tool',
    mode: 'compress-audio',
    title: 'Kompres Audio | LokiDocument',
  },
  {
    path: '/konversi-audio',
    kind: 'video-tool',
    mode: 'convert-audio',
    title: 'Konversi Audio | LokiDocument',
  },
  {
    path: '/video-ke-gambar',
    kind: 'video-tool',
    mode: 'to-frames',
    title: 'Video ke Gambar | LokiDocument',
  },
  {
    path: '/konversi-gambar',
    kind: 'image-tool',
    mode: 'convert',
    title: 'Konversi Gambar | LokiDocument',
  },
  {
    path: '/gambar-ke-teks',
    kind: 'image-tool',
    mode: 'ocr',
    title: 'Gambar ke Teks (OCR) | LokiDocument',
  },
  {
    path: '/pdf-ke-teks',
    kind: 'pdf-to-text',
    title: 'PDF ke Teks / MD / HTML | LokiDocument',
  },
  {
    path: '/word-ke-gambar',
    kind: 'word-tool',
    mode: 'to-image',
    title: 'Word ke Gambar | LokiDocument',
  },
  {
    path: '/excel-ke-word',
    kind: 'excel-tool',
    mode: 'to-word',
    title: 'Excel ke Word & HTML | LokiDocument',
  },
  {
    path: '/privasi',
    kind: 'privacy',
    title: 'Privasi & Keamanan Data | LokiDocument',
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

const ROUTE_ALIASES: Record<string, RoutePath> = {
  '/pdf-ke-word': '/pdf-to-word',
  '/alat/pdf-ke-word': '/pdf-to-word',
  '/pdf-ke-excel': '/pdf-to-excel',
  '/pdf-ke-png': '/pdf-to-png',
  '/pdf-ke-jpg': '/pdf-to-jpg',
  '/pdf-ke-webp': '/pdf-to-webp',
  '/gambar-ke-pdf': '/images-to-pdf',
  '/teks-ke-pdf': '/text-to-pdf',
  '/word-ke-pdf': '/text-to-pdf',
  '/word-ke-teks': '/word-to-text',
  '/teks-ke-word': '/text-to-word',
  '/csv-ke-excel': '/csv-to-excel',
  '/excel-ke-pdf': '/excel-to-pdf',
  '/excel-ke-csv': '/excel-to-csv',
  '/gambar-ke-png': '/konversi-gambar',
  '/video-ke-mp3': '/video-ke-audio',
  '/merge-pdf': '/gabung-pdf',
  '/split-pdf': '/pisah-pdf',
  '/alat/edit-pdf': '/editor-pdf',
  '/edit-pdf': '/editor-pdf',
};

export function resolveRoute(pathname: string): RouteDefinition {
  const normalized = normalizePathname(pathname);
  const aliased = ROUTE_ALIASES[normalized] ?? normalized;
  return ROUTE_BY_PATH.get(aliased) ?? DEFAULT_ROUTE;
}
