import React, { useMemo, useState } from 'react';
import type { ConversionFormat, OcrMode } from '@/domain/entities/Document';
import { Stage3D, type StageMode } from '../components/Stage3D';
import type { WorkspaceId } from '../components/TopBar';

export interface DashboardLaunchTarget {
  workspace: WorkspaceId;
  format?: ConversionFormat;
  ocrMode?: OcrMode;
  mergeMode?: 'merge' | 'split';
}

interface DashboardWorkspaceProps {
  motionPaused: boolean;
  onLaunchTool: (target: DashboardLaunchTarget) => void;
}

type ToolCategory = 'all' | 'convert' | 'editor' | 'pages';

interface ToolCardItem {
  id: string;
  featured?: boolean;
  category: Exclude<ToolCategory, 'all'>;
  categoryLabel: string;
  badge: string;
  title: string;
  description: string;
  keywords: string[];
  stageMode: StageMode;
  target: DashboardLaunchTarget;
}

const TOOL_CATALOG: ToolCardItem[] = [
  {
    id: 'pdf-to-docx-ocr',
    featured: true,
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'PDF -> DOCX',
    title: 'PDF ke Word (.docx) + OCR',
    description:
      'Ekstrak teks tertanam atau pindai halaman gambar dengan Tesseract OCR ke dokumen Word yang siap disunting.',
    keywords: ['pdf', 'word', 'docx', 'ocr', 'pindai', 'teks'],
    stageMode: 'scanning',
    target: { workspace: 'convert', format: 'pdf-to-docx', ocrMode: 'auto' },
  },
  {
    id: 'pdf-editor-interactive',
    featured: true,
    category: 'editor',
    categoryLabel: 'Editor PDF',
    badge: 'EDITOR PDF',
    title: 'Editor PDF Interaktif',
    description:
      'Putar, susun ulang, hapus, atau sisipkan halaman kosong, lalu tambahkan catatan teks, sorotan warna, dan tanda tangan.',
    keywords: ['editor', 'anotasi', 'teks', 'sorot', 'tanda tangan', 'putar', 'halaman'],
    stageMode: 'stack',
    target: { workspace: 'editor' },
  },
  {
    id: 'pdf-to-xlsx',
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'PDF -> XLSX',
    title: 'PDF ke Excel (.xlsx)',
    description:
      'Deteksi tabel, kolom angka, dan baris total dari PDF atau hasil pindai OCR ke lembar kerja Excel (.xlsx).',
    keywords: ['pdf', 'excel', 'xlsx', 'spreadsheet', 'tabel', 'ocr', 'faktur'],
    stageMode: 'stack',
    target: { workspace: 'convert', format: 'pdf-to-xlsx', ocrMode: 'auto' },
  },
  {
    id: 'pdf-to-png',
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'PDF -> PNG',
    title: 'PDF ke PNG',
    description:
      'Render setiap halaman PDF menjadi gambar PNG tajam pada 72, 150, atau 300 DPI.',
    keywords: ['pdf', 'png', 'gambar', 'dpi', 'render'],
    stageMode: 'fan',
    target: { workspace: 'convert', format: 'pdf-to-png' },
  },
  {
    id: 'pdf-to-jpg',
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'PDF -> JPG',
    title: 'PDF ke JPG',
    description:
      'Ekspor halaman PDF ke format JPG dengan pilihan resolusi DPI dan tingkat kompresi.',
    keywords: ['pdf', 'jpg', 'jpeg', 'gambar', 'kompresi'],
    stageMode: 'fan',
    target: { workspace: 'convert', format: 'pdf-to-jpg' },
  },
  {
    id: 'pdf-to-webp',
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'PDF -> WEBP',
    title: 'PDF ke WebP',
    description:
      'Hasilkan gambar WebP ringan untuk distribusi web dengan kontrol DPI dan kualitas.',
    keywords: ['pdf', 'webp', 'gambar', 'web', 'ringan'],
    stageMode: 'fan',
    target: { workspace: 'convert', format: 'pdf-to-webp' },
  },
  {
    id: 'images-to-pdf',
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'IMG -> PDF',
    title: 'Gambar ke PDF',
    description:
      'Gabungkan foto PNG, JPG, atau WebP ke satu PDF dengan ukuran kertas, orientasi, dan margin pilihan.',
    keywords: ['gambar', 'foto', 'png', 'jpg', 'webp', 'pdf', 'kertas', 'margin'],
    stageMode: 'folio',
    target: { workspace: 'convert', format: 'images-to-pdf' },
  },
  {
    id: 'text-to-pdf',
    category: 'convert',
    categoryLabel: 'Konversi',
    badge: 'TEKS -> PDF',
    title: 'Word / RTF / TXT ke PDF',
    description:
      'Tata ulang dokumen .docx, .rtf, .txt, atau .md menjadi berkas PDF A4 atau US Letter.',
    keywords: ['word', 'docx', 'rtf', 'txt', 'markdown', 'md', 'teks', 'pdf'],
    stageMode: 'stack',
    target: { workspace: 'convert', format: 'text-to-pdf' },
  },
  {
    id: 'merge-pdf',
    category: 'pages',
    categoryLabel: 'Atur Halaman',
    badge: 'GABUNG PDF',
    title: 'Gabung PDF',
    description:
      'Susun antrean beberapa berkas PDF, atur urutan halaman, dan satukan menjadi satu bundel utuh.',
    keywords: ['gabung', 'merge', 'satukan', 'bundel', 'pdf'],
    stageMode: 'folio',
    target: { workspace: 'merge', mergeMode: 'merge' },
  },
  {
    id: 'split-pdf',
    category: 'pages',
    categoryLabel: 'Atur Halaman',
    badge: 'PISAH PDF',
    title: 'Pisah Halaman PDF',
    description:
      'Ekstrak rentang halaman tertentu seperti 1-2, 3 menjadi berkas PDF terpisah atau arsip ZIP.',
    keywords: ['pisah', 'split', 'potong', 'rentang', 'halaman', 'zip'],
    stageMode: 'fan',
    target: { workspace: 'merge', mergeMode: 'split' },
  },
];

const CATEGORY_PILLS: Array<{ id: ToolCategory; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'convert', label: 'Konversi' },
  { id: 'editor', label: 'Editor PDF' },
  { id: 'pages', label: 'Atur Halaman' },
];

export const DashboardWorkspace: React.FC<DashboardWorkspaceProps> = ({
  motionPaused,
  onLaunchTool,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ToolCategory>('all');
  const [hoveredTool, setHoveredTool] = useState<ToolCardItem | null>(null);

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TOOL_CATALOG.filter((tool) => {
      if (activeCategory !== 'all' && tool.category !== activeCategory) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = `${tool.title} ${tool.description} ${tool.badge} ${tool.keywords.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, activeCategory]);

  const featuredTools = useMemo(
    () => filteredTools.filter((t) => t.featured),
    [filteredTools]
  );

  const directoryTools = useMemo(
    () => filteredTools.filter((t) => !t.featured),
    [filteredTools]
  );

  const stageTool = hoveredTool ?? filteredTools[0] ?? TOOL_CATALOG[0];

  const handleResetFilters = () => {
    setSearchQuery('');
    setActiveCategory('all');
  };

  return (
    <section
      id="panel-dashboard"
      role="tabpanel"
      aria-labelledby="tab-dashboard"
      className="workspace-panel dashboard-stack"
    >
      <div className="surface-pane dashboard-hero">
        <div className="dashboard-hero-copy">
          <span className="dashboard-kicker">Studio Dokumen Lokal</span>
          <h1 className="dashboard-hero-title">Meja Kerja Dokumen PDF Lokal</h1>
          <p className="dashboard-hero-desc">
            Konversi format, pindai OCR, sunting halaman, serta gabung dan pisah berkas
            PDF langsung di peramban tanpa mengunggah data ke server.
          </p>

          <div className="dashboard-search-row">
            <label htmlFor="dashboard-tool-search" className="sr-only">
              Cari alat dokumen
            </label>
            <input
              id="dashboard-tool-search"
              type="search"
              className="dashboard-search-input"
              placeholder="Cari alat, misalnya OCR, Excel, JPG, WebP, gabung, atau editor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery.trim() && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSearchQuery('')}
              >
                Hapus
              </button>
            )}
          </div>

          <div
            className="dashboard-filter-row"
            role="group"
            aria-label="Filter kategori alat"
          >
            {CATEGORY_PILLS.map((pill) => (
              <button
                key={pill.id}
                type="button"
                className="chip-btn"
                aria-pressed={activeCategory === pill.id}
                onClick={() => setActiveCategory(pill.id)}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dashboard-hero-stage">
          <Stage3D
            mode={stageTool.stageMode}
            formatTag={stageTool.badge}
            title={stageTool.title}
            metaLeft="100% Lokal"
            metaRight={stageTool.categoryLabel}
            captionLeft="Arahkan kursor ke kartu alat untuk melihat pratinjau alur"
            captionRight="10 Alat Aktif"
            motionPaused={motionPaused}
          />
          <div className="dashboard-quick-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() =>
                onLaunchTool({
                  workspace: 'convert',
                  format: 'pdf-to-docx',
                  ocrMode: 'auto',
                })
              }
            >
              Buka Konversi &amp; OCR
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onLaunchTool({ workspace: 'editor' })}
            >
              Buka Editor PDF
            </button>
          </div>
        </div>
      </div>

      {filteredTools.length === 0 ? (
        <div className="state-panel" role="status" aria-live="polite">
          <div className="state-heading-row">
            <h2 className="state-title">Alat tidak ditemukan</h2>
          </div>
          <p className="control-help">
            Tidak ada alat yang cocok dengan kata kunci &ldquo;{searchQuery}&rdquo; pada
            kategori yang dipilih.
          </p>
          <div className="state-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={handleResetFilters}
            >
              Reset Pencarian
            </button>
          </div>
        </div>
      ) : (
        <>
          {featuredTools.length > 0 && (
            <div>
              <div className="dashboard-section-head">
                <h2 className="dashboard-section-title">Alat Utama Studio</h2>
                <span className="dashboard-section-count">
                  {featuredTools.length} fitur unggulan
                </span>
              </div>
              <div className="dashboard-featured-grid">
                {featuredTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    className="dashboard-featured-card"
                    onMouseEnter={() => setHoveredTool(tool)}
                    onFocus={() => setHoveredTool(tool)}
                    onClick={() => onLaunchTool(tool.target)}
                  >
                    <div className="dashboard-tool-top">
                      <span className="dashboard-tool-badge">{tool.badge}</span>
                      <span className="dashboard-tool-cat">{tool.categoryLabel}</span>
                    </div>
                    <span className="dashboard-tool-title">{tool.title}</span>
                    <span className="dashboard-tool-desc">{tool.description}</span>
                    <span className="dashboard-tool-cta">Buka ruang kerja &rarr;</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {directoryTools.length > 0 && (
            <div>
              <div className="dashboard-section-head">
                <h2 className="dashboard-section-title">Direktori Alat Dokumen</h2>
                <span className="dashboard-section-count">
                  {directoryTools.length} alat tersedia
                </span>
              </div>
              <div className="dashboard-tools-grid">
                {directoryTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    className="dashboard-tool-card"
                    onMouseEnter={() => setHoveredTool(tool)}
                    onFocus={() => setHoveredTool(tool)}
                    onClick={() => onLaunchTool(tool.target)}
                  >
                    <div className="dashboard-tool-top">
                      <span className="dashboard-tool-badge">{tool.badge}</span>
                      <span className="dashboard-tool-cat">{tool.categoryLabel}</span>
                    </div>
                    <span className="dashboard-tool-title">{tool.title}</span>
                    <span className="dashboard-tool-desc">{tool.description}</span>
                    <span className="dashboard-tool-cta">Gunakan alat &rarr;</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
