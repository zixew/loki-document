import type { ToolIconId } from '../components/ToolIcons';
import type { CategoryCopy, Messages, ToolCopy, ToolKey } from '../i18n/types';
import type {
  CategoryId,
  CategoryRoutePath,
  RoutePath,
} from '../routing/routes';

export type ToolTintKey =
  | 'word'
  | 'excel'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'pdf'
  | 'text'
  | 'editor'
  | 'merge'
  | 'split'
  | 'video'
  | 'youtube';

export interface ExtensionCategoryItem {
  id: CategoryId;
  path: CategoryRoutePath;
  extensions: readonly string[];
  accentToken: ToolTintKey;
  iconId: ToolIconId;
}

export interface ToolCatalogItem {
  id: ToolKey;
  categories: readonly CategoryId[];
  path: RoutePath;
  tintKey: ToolTintKey;
  iconId: ToolIconId;
}

export const EXTENSION_CATEGORIES: readonly ExtensionCategoryItem[] = [
  {
    id: 'pdf',
    path: '/kategori/pdf',
    extensions: ['.pdf'],
    accentToken: 'pdf',
    iconId: 'cat-pdf',
  },
  {
    id: 'word',
    path: '/kategori/word',
    extensions: ['.docx', '.rtf', '.txt', '.md', '.html'],
    accentToken: 'word',
    iconId: 'cat-word',
  },
  {
    id: 'excel',
    path: '/kategori/excel',
    extensions: ['.xlsx', '.csv', '.json'],
    accentToken: 'excel',
    iconId: 'cat-excel',
  },
  {
    id: 'gambar',
    path: '/kategori/gambar',
    extensions: ['.png', '.jpg', '.webp', '.bmp', '.gif', '.svg', '.ico'],
    accentToken: 'png',
    iconId: 'cat-gambar',
  },
  {
    id: 'video',
    path: '/kategori/video',
    extensions: ['.mp4', '.webm', '.mov', '.mkv', '.mp3', '.wav', '.flac'],
    accentToken: 'video',
    iconId: 'cat-video',
  },
  {
    id: 'youtube',
    path: '/kategori/youtube',
    extensions: ['.mp3', '.mp4'],
    accentToken: 'youtube',
    iconId: 'cat-youtube',
  },
] as const;

export const TOOL_CATALOG: readonly ToolCatalogItem[] = [
  {
    id: 'pdf-to-docx',
    categories: ['pdf', 'word'],
    path: '/pdf-to-word',
    tintKey: 'word',
    iconId: 'pdf-to-docx',
  },
  {
    id: 'pdf-to-xlsx',
    categories: ['pdf', 'excel'],
    path: '/pdf-to-excel',
    tintKey: 'excel',
    iconId: 'pdf-to-xlsx',
  },
  {
    id: 'pdf-to-png',
    categories: ['pdf', 'gambar'],
    path: '/pdf-to-png',
    tintKey: 'png',
    iconId: 'pdf-to-png',
  },
  {
    id: 'pdf-to-jpg',
    categories: ['pdf', 'gambar'],
    path: '/pdf-to-jpg',
    tintKey: 'jpg',
    iconId: 'pdf-to-jpg',
  },
  {
    id: 'pdf-to-webp',
    categories: ['pdf', 'gambar'],
    path: '/pdf-to-webp',
    tintKey: 'webp',
    iconId: 'pdf-to-webp',
  },
  {
    id: 'images-to-pdf',
    categories: ['gambar'],
    path: '/images-to-pdf',
    tintKey: 'pdf',
    iconId: 'images-to-pdf',
  },
  {
    id: 'text-to-pdf',
    categories: ['word'],
    path: '/text-to-pdf',
    tintKey: 'text',
    iconId: 'text-to-pdf',
  },
  {
    id: 'editor',
    categories: ['pdf'],
    path: '/editor-pdf',
    tintKey: 'editor',
    iconId: 'editor',
  },
  {
    id: 'merge',
    categories: ['pdf'],
    path: '/gabung-pdf',
    tintKey: 'merge',
    iconId: 'merge',
  },
  {
    id: 'split',
    categories: ['pdf'],
    path: '/pisah-pdf',
    tintKey: 'split',
    iconId: 'split',
  },
  {
    id: 'compress-pdf',
    categories: ['pdf'],
    path: '/kompres-pdf',
    tintKey: 'pdf',
    iconId: 'compress-pdf',
  },
  {
    id: 'compress-image',
    categories: ['gambar'],
    path: '/kompres-gambar',
    tintKey: 'webp',
    iconId: 'compress-image',
  },
  {
    id: 'compress-word',
    categories: ['word'],
    path: '/kompres-word',
    tintKey: 'word',
    iconId: 'compress-word',
  },
  {
    id: 'compress-excel',
    categories: ['excel'],
    path: '/kompres-excel',
    tintKey: 'excel',
    iconId: 'compress-excel',
  },
  {
    id: 'youtube-mp3',
    categories: ['youtube'],
    path: '/youtube-to-mp3',
    tintKey: 'youtube',
    iconId: 'youtube-mp3',
  },
  {
    id: 'youtube-mp4',
    categories: ['youtube'],
    path: '/youtube-to-mp4',
    tintKey: 'youtube',
    iconId: 'youtube-mp4',
  },
  {
    id: 'word-merge',
    categories: ['word'],
    path: '/gabung-word',
    tintKey: 'word',
    iconId: 'word-merge',
  },
  {
    id: 'word-to-text',
    categories: ['word'],
    path: '/word-to-text',
    tintKey: 'word',
    iconId: 'word-to-text',
  },
  {
    id: 'word-to-html',
    categories: ['word'],
    path: '/word-to-html',
    tintKey: 'word',
    iconId: 'word-to-html',
  },
  {
    id: 'text-to-word',
    categories: ['word'],
    path: '/text-to-word',
    tintKey: 'word',
    iconId: 'text-to-word',
  },
  {
    id: 'excel-to-csv',
    categories: ['excel'],
    path: '/excel-to-csv',
    tintKey: 'excel',
    iconId: 'excel-to-csv',
  },
  {
    id: 'csv-to-excel',
    categories: ['excel'],
    path: '/csv-to-excel',
    tintKey: 'excel',
    iconId: 'csv-to-excel',
  },
  {
    id: 'excel-to-pdf',
    categories: ['excel'],
    path: '/excel-to-pdf',
    tintKey: 'excel',
    iconId: 'excel-to-pdf',
  },
  {
    id: 'excel-merge',
    categories: ['excel'],
    path: '/gabung-excel',
    tintKey: 'excel',
    iconId: 'excel-merge',
  },
  {
    id: 'video-compress',
    categories: ['video'],
    path: '/kompres-video',
    tintKey: 'video',
    iconId: 'video-compress',
  },
  {
    id: 'video-convert',
    categories: ['video'],
    path: '/konversi-video',
    tintKey: 'video',
    iconId: 'video-convert',
  },
  {
    id: 'video-trim',
    categories: ['video'],
    path: '/potong-video',
    tintKey: 'video',
    iconId: 'video-trim',
  },
  {
    id: 'video-to-audio',
    categories: ['video'],
    path: '/video-ke-audio',
    tintKey: 'video',
    iconId: 'video-to-audio',
  },
  {
    id: 'video-to-gif',
    categories: ['video'],
    path: '/video-ke-gif',
    tintKey: 'video',
    iconId: 'video-to-gif',
  },
  {
    id: 'video-mute',
    categories: ['video'],
    path: '/bisukan-video',
    tintKey: 'video',
    iconId: 'video-mute',
  },
  {
    id: 'video-transform',
    categories: ['video'],
    path: '/ubah-video',
    tintKey: 'video',
    iconId: 'video-transform',
  },
  {
    id: 'video-merge',
    categories: ['video'],
    path: '/gabung-video',
    tintKey: 'video',
    iconId: 'video-merge',
  },
  {
    id: 'audio-compress',
    categories: ['video'],
    path: '/kompres-audio',
    tintKey: 'video',
    iconId: 'audio-compress',
  },
  {
    id: 'audio-convert',
    categories: ['video'],
    path: '/konversi-audio',
    tintKey: 'video',
    iconId: 'audio-convert',
  },
  {
    id: 'video-to-frames',
    categories: ['video'],
    path: '/video-ke-gambar',
    tintKey: 'video',
    iconId: 'video-to-frames',
  },
  {
    id: 'image-convert',
    categories: ['gambar'],
    path: '/konversi-gambar',
    tintKey: 'png',
    iconId: 'image-convert',
  },
  {
    id: 'image-to-text',
    categories: ['gambar'],
    path: '/gambar-ke-teks',
    tintKey: 'text',
    iconId: 'image-to-text',
  },
  {
    id: 'pdf-to-text',
    categories: ['pdf'],
    path: '/pdf-ke-teks',
    tintKey: 'pdf',
    iconId: 'pdf-to-text',
  },
  {
    id: 'word-to-image',
    categories: ['word'],
    path: '/word-ke-gambar',
    tintKey: 'word',
    iconId: 'word-to-image',
  },
  {
    id: 'excel-to-word',
    categories: ['excel'],
    path: '/excel-ke-word',
    tintKey: 'excel',
    iconId: 'excel-to-word',
  },
] as const;

export function getCategoryById(id: CategoryId): ExtensionCategoryItem {
  return (
    EXTENSION_CATEGORIES.find((cat) => cat.id === id) ?? EXTENSION_CATEGORIES[0]
  );
}

export function getToolsByCategory(id: CategoryId): ToolCatalogItem[] {
  return TOOL_CATALOG.filter((tool) => tool.categories.includes(id));
}

export function getCategoryCopy(id: CategoryId, t: Messages): CategoryCopy {
  return t.categories[id];
}

export function getToolCopy(id: ToolKey, t: Messages): ToolCopy {
  return t.tools[id];
}
