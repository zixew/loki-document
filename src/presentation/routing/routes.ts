import type { ConversionFormat } from '@/domain/entities/Document';

export type RoutePath =
  | '/'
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
  | '/bantuan';

export type RouteDefinition =
  | { path: '/'; kind: 'dashboard'; title: string }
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
  | { path: '/bantuan'; kind: 'support'; title: string };

export const ROUTES: readonly RouteDefinition[] = [
  {
    path: '/',
    kind: 'dashboard',
    title: 'LokiDocument | Studio Dokumen Lokal',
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
