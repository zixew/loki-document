import type { ToolIconId } from '../components/ToolIcons';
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
  | 'youtube';

export interface ExtensionCategoryItem {
  id: CategoryId;
  path: CategoryRoutePath;
  title: string;
  extensions: readonly string[];
  description: string;
  accentToken: ToolTintKey;
  iconId: ToolIconId;
}

export interface ToolCatalogItem {
  id: ToolIconId;
  categories: readonly CategoryId[];
  path: RoutePath;
  tintKey: ToolTintKey;
  title: string;
  description: string;
  iconId: ToolIconId;
  keywords: readonly string[];
}

export const EXTENSION_CATEGORIES: readonly ExtensionCategoryItem[] = [
  {
    id: 'pdf',
    path: '/kategori/pdf',
    title: 'Dokumen PDF',
    extensions: ['.pdf'],
    description:
      'Konversi, pindai OCR, sunting anotasi, gabung bundel, dan pisah halaman PDF.',
    accentToken: 'pdf',
    iconId: 'cat-pdf',
  },
  {
    id: 'word',
    path: '/kategori/word',
    title: 'Word & Teks',
    extensions: ['.docx', '.rtf', '.txt'],
    description:
      'Ubah dokumen Word atau teks menjadi PDF, serta konversi PDF ke berkas Word (.docx).',
    accentToken: 'word',
    iconId: 'cat-word',
  },
  {
    id: 'excel',
    path: '/kategori/excel',
    title: 'Lembar Kerja Excel',
    extensions: ['.xlsx'],
    description:
      'Ekstrak tabel dan kolom angka dari berkas PDF atau hasil pindai OCR ke Excel (.xlsx).',
    accentToken: 'excel',
    iconId: 'cat-excel',
  },
  {
    id: 'gambar',
    path: '/kategori/gambar',
    title: 'Gambar & Foto',
    extensions: ['.png', '.jpg', '.webp'],
    description:
      'Susun gambar menjadi satu berkas PDF atau ekspor halaman PDF ke PNG, JPG, dan WebP.',
    accentToken: 'png',
    iconId: 'cat-gambar',
  },
  {
    id: 'youtube',
    path: '/kategori/youtube',
    title: 'Media YouTube',
    extensions: ['.mp3', '.mp4'],
    description:
      'Unduh audio MP3 atau video MP4 dari tautan YouTube dengan pengaturan kualitas lengkap.',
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
    title: 'PDF ke Word (.docx)',
    description:
      'Ubah PDF dan dokumen hasil pindai OCR menjadi berkas Word (.docx) yang siap disunting.',
    iconId: 'pdf-to-docx',
    keywords: ['pdf', 'word', 'docx', 'ocr', 'pindai', 'teks'],
  },
  {
    id: 'pdf-to-xlsx',
    categories: ['pdf', 'excel'],
    path: '/pdf-to-excel',
    tintKey: 'excel',
    title: 'PDF ke Excel (.xlsx)',
    description:
      'Ekstrak tabel dan kolom angka dari PDF atau pindai OCR ke lembar kerja Excel (.xlsx).',
    iconId: 'pdf-to-xlsx',
    keywords: ['pdf', 'excel', 'xlsx', 'spreadsheet', 'tabel', 'ocr', 'faktur'],
  },
  {
    id: 'pdf-to-png',
    categories: ['pdf', 'gambar'],
    path: '/pdf-to-png',
    tintKey: 'png',
    title: 'PDF ke PNG',
    description:
      'Render setiap halaman PDF menjadi gambar PNG tajam pada 72, 150, atau 300 DPI.',
    iconId: 'pdf-to-png',
    keywords: ['pdf', 'png', 'gambar', 'dpi', 'render'],
  },
  {
    id: 'pdf-to-jpg',
    categories: ['pdf', 'gambar'],
    path: '/pdf-to-jpg',
    tintKey: 'jpg',
    title: 'PDF ke JPG',
    description:
      'Ekspor halaman PDF menjadi berkas JPG dengan pengaturan resolusi DPI dan kompresi.',
    iconId: 'pdf-to-jpg',
    keywords: ['pdf', 'jpg', 'jpeg', 'gambar', 'kompresi'],
  },
  {
    id: 'pdf-to-webp',
    categories: ['pdf', 'gambar'],
    path: '/pdf-to-webp',
    tintKey: 'webp',
    title: 'PDF ke WebP',
    description:
      'Konversi halaman PDF ke gambar WebP ringan untuk distribusi web dengan kualitas terukur.',
    iconId: 'pdf-to-webp',
    keywords: ['pdf', 'webp', 'gambar', 'web', 'ringan'],
  },
  {
    id: 'images-to-pdf',
    categories: ['gambar'],
    path: '/images-to-pdf',
    tintKey: 'pdf',
    title: 'Gambar ke PDF',
    description:
      'Susun foto PNG, JPG, atau WebP ke satu PDF dengan ukuran kertas, orientasi, dan margin.',
    iconId: 'images-to-pdf',
    keywords: ['gambar', 'foto', 'png', 'jpg', 'webp', 'pdf', 'kertas', 'margin'],
  },
  {
    id: 'text-to-pdf',
    categories: ['word'],
    path: '/text-to-pdf',
    tintKey: 'text',
    title: 'Word / RTF / TXT ke PDF',
    description:
      'Tata ulang dokumen .docx, .rtf, .txt, atau .md menjadi berkas PDF A4 atau US Letter.',
    iconId: 'text-to-pdf',
    keywords: ['word', 'docx', 'rtf', 'txt', 'markdown', 'md', 'teks', 'pdf'],
  },
  {
    id: 'editor',
    categories: ['pdf'],
    path: '/editor-pdf',
    tintKey: 'editor',
    title: 'Editor PDF',
    description:
      'Putar, susun ulang, hapus halaman, lalu tambahkan catatan teks, sorotan, dan tanda tangan.',
    iconId: 'editor',
    keywords: ['editor', 'anotasi', 'teks', 'sorot', 'tanda tangan', 'putar', 'halaman'],
  },
  {
    id: 'merge',
    categories: ['pdf'],
    path: '/gabung-pdf',
    tintKey: 'merge',
    title: 'Gabung PDF',
    description:
      'Atur urutan beberapa berkas PDF dan satukan menjadi satu dokumen bundel utuh.',
    iconId: 'merge',
    keywords: ['gabung', 'merge', 'satukan', 'bundel', 'pdf'],
  },
  {
    id: 'split',
    categories: ['pdf'],
    path: '/pisah-pdf',
    tintKey: 'split',
    title: 'Pisah Halaman PDF',
    description:
      'Ekstrak rentang halaman tertentu seperti 1-2, 3 menjadi berkas PDF terpisah atau ZIP.',
    iconId: 'split',
    keywords: ['pisah', 'split', 'potong', 'rentang', 'halaman', 'zip'],
  },
  {
    id: 'youtube-mp3',
    categories: ['youtube'],
    path: '/youtube-to-mp3',
    tintKey: 'youtube',
    title: 'YouTube ke MP3',
    description:
      'Ekstrak audio MP3, M4A, WAV, atau OGG dari video YouTube dengan pilihan bitrate hingga 320 kbps.',
    iconId: 'youtube-mp3',
    keywords: ['youtube', 'mp3', 'audio', 'musik', 'suara', 'bitrate', 'm4a', 'wav'],
  },
  {
    id: 'youtube-mp4',
    categories: ['youtube'],
    path: '/youtube-to-mp4',
    tintKey: 'youtube',
    title: 'YouTube ke MP4',
    description:
      'Unduh video YouTube dalam format MP4 atau WebM dari 360p hingga 4K dengan pilihan codec.',
    iconId: 'youtube-mp4',
    keywords: ['youtube', 'mp4', 'video', 'webm', 'hd', '4k', '1080p', 'h264'],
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
