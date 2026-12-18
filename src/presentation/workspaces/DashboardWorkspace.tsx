import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import type { RoutePath } from '../routing/routes';

interface DashboardWorkspaceProps {
  motionPaused: boolean;
  onNavigate: (path: RoutePath) => void;
}

type ToolCategory = 'all' | 'from-pdf' | 'to-pdf' | 'edit-organize';

interface ToolCardItem {
  id: ToolIconId;
  path: RoutePath;
  tintKey:
    | 'word'
    | 'excel'
    | 'png'
    | 'jpg'
    | 'webp'
    | 'pdf'
    | 'text'
    | 'editor'
    | 'merge'
    | 'split';
  category: Exclude<ToolCategory, 'all'>;
  title: string;
  description: string;
  keywords: string[];
}

const TOOL_CATALOG: ToolCardItem[] = [
  {
    id: 'pdf-to-docx',
    path: '/pdf-to-word',
    tintKey: 'word',
    category: 'from-pdf',
    title: 'PDF ke Word',
    description:
      'Ubah PDF dan dokumen hasil pindai OCR menjadi berkas Word (.docx) yang siap disunting.',
    keywords: ['pdf', 'word', 'docx', 'ocr', 'pindai', 'teks'],
  },
  {
    id: 'pdf-to-xlsx',
    path: '/pdf-to-excel',
    tintKey: 'excel',
    category: 'from-pdf',
    title: 'PDF ke Excel',
    description:
      'Ekstrak tabel dan kolom angka dari PDF atau pindai OCR ke lembar kerja Excel (.xlsx).',
    keywords: ['pdf', 'excel', 'xlsx', 'spreadsheet', 'tabel', 'ocr', 'faktur'],
  },
  {
    id: 'pdf-to-png',
    path: '/pdf-to-png',
    tintKey: 'png',
    category: 'from-pdf',
    title: 'PDF ke PNG',
    description:
      'Render setiap halaman PDF menjadi gambar PNG tajam pada 72, 150, atau 300 DPI.',
    keywords: ['pdf', 'png', 'gambar', 'dpi', 'render'],
  },
  {
    id: 'pdf-to-jpg',
    path: '/pdf-to-jpg',
    tintKey: 'jpg',
    category: 'from-pdf',
    title: 'PDF ke JPG',
    description:
      'Ekspor halaman PDF menjadi berkas JPG dengan pengaturan resolusi DPI dan kompresi.',
    keywords: ['pdf', 'jpg', 'jpeg', 'gambar', 'kompresi'],
  },
  {
    id: 'pdf-to-webp',
    path: '/pdf-to-webp',
    tintKey: 'webp',
    category: 'from-pdf',
    title: 'PDF ke WebP',
    description:
      'Konversi halaman PDF ke gambar WebP ringan untuk distribusi web dengan kualitas terukur.',
    keywords: ['pdf', 'webp', 'gambar', 'web', 'ringan'],
  },
  {
    id: 'images-to-pdf',
    path: '/images-to-pdf',
    tintKey: 'pdf',
    category: 'to-pdf',
    title: 'Gambar ke PDF',
    description:
      'Susun foto PNG, JPG, atau WebP ke satu PDF dengan ukuran kertas, orientasi, dan margin.',
    keywords: ['gambar', 'foto', 'png', 'jpg', 'webp', 'pdf', 'kertas', 'margin'],
  },
  {
    id: 'text-to-pdf',
    path: '/text-to-pdf',
    tintKey: 'text',
    category: 'to-pdf',
    title: 'Word / Teks ke PDF',
    description:
      'Tata ulang dokumen .docx, .rtf, .txt, atau .md menjadi berkas PDF A4 atau US Letter.',
    keywords: ['word', 'docx', 'rtf', 'txt', 'markdown', 'md', 'teks', 'pdf'],
  },
  {
    id: 'editor',
    path: '/editor-pdf',
    tintKey: 'editor',
    category: 'edit-organize',
    title: 'Editor PDF',
    description:
      'Putar, susun ulang, hapus halaman, lalu tambahkan catatan teks, sorotan, dan tanda tangan.',
    keywords: ['editor', 'anotasi', 'teks', 'sorot', 'tanda tangan', 'putar', 'halaman'],
  },
  {
    id: 'merge',
    path: '/gabung-pdf',
    tintKey: 'merge',
    category: 'edit-organize',
    title: 'Gabung PDF',
    description:
      'Atur urutan beberapa berkas PDF dan satukan menjadi satu dokumen bundel utuh.',
    keywords: ['gabung', 'merge', 'satukan', 'bundel', 'pdf'],
  },
  {
    id: 'split',
    path: '/pisah-pdf',
    tintKey: 'split',
    category: 'edit-organize',
    title: 'Pisah PDF',
    description:
      'Ekstrak rentang halaman tertentu seperti 1-2, 3 menjadi berkas PDF terpisah atau ZIP.',
    keywords: ['pisah', 'split', 'potong', 'rentang', 'halaman', 'zip'],
  },
];

const CATEGORY_PILLS: Array<{ id: ToolCategory; label: string }> = [
  { id: 'all', label: 'Semua Alat' },
  { id: 'from-pdf', label: 'Konversi dari PDF' },
  { id: 'to-pdf', label: 'Konversi ke PDF' },
  { id: 'edit-organize', label: 'Edit & Atur PDF' },
];

interface ToolMenuCardProps {
  tool: ToolCardItem;
  motionPaused: boolean;
  onNavigate: (path: RoutePath) => void;
}

const ToolMenuCard: React.FC<ToolMenuCardProps> = ({
  tool,
  motionPaused,
  onNavigate,
}) => {
  const cardRef = useRef<HTMLAnchorElement>(null);
  const rafIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (motionPaused && cardRef.current) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      cardRef.current.style.setProperty('--card-rx', '0deg');
      cardRef.current.style.setProperty('--card-ry', '0deg');
    }
  }, [motionPaused]);

  const handlePointerMove = (event: React.PointerEvent<HTMLAnchorElement>) => {
    if (motionPaused) {
      return;
    }
    const el = cardRef.current;
    if (!el) {
      return;
    }
    const clientX = event.clientX;
    const clientY = event.clientY;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }

    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return;
      }
      const nx = (clientX - rect.left) / rect.width - 0.5;
      const ny = (clientY - rect.top) / rect.height - 0.5;
      const rx = (-ny * 6).toFixed(2);
      const ry = (nx * 7).toFixed(2);
      el.style.setProperty('--card-rx', `${rx}deg`);
      el.style.setProperty('--card-ry', `${ry}deg`);
    });
  };

  const handlePointerLeave = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const el = cardRef.current;
    if (el) {
      el.style.setProperty('--card-rx', '0deg');
      el.style.setProperty('--card-ry', '0deg');
    }
  };

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(tool.path);
  };

  return (
    <a
      ref={cardRef}
      href={tool.path}
      className="tool-menu-card"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
    >
      <div className={`tool-icon-frame tool-icon-frame--${tool.tintKey}`}>
        <ToolIcon id={tool.id} />
      </div>
      <span className="tool-menu-title">{tool.title}</span>
      <span className="tool-menu-desc">{tool.description}</span>
    </a>
  );
};

export const DashboardWorkspace: React.FC<DashboardWorkspaceProps> = ({
  motionPaused,
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ToolCategory>('all');

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TOOL_CATALOG.filter((tool) => {
      if (activeCategory !== 'all' && tool.category !== activeCategory) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = `${tool.title} ${tool.description} ${tool.keywords.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, activeCategory]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setActiveCategory('all');
  };

  return (
    <section
      id="panel-dashboard"
      aria-label="Beranda LokiDocument"
      className="workspace-panel dashboard-hub"
    >
      <header className="dashboard-centered-hero">
        <h1 className="dashboard-centered-title">
          Semua alat PDF dan dokumen dalam satu meja kerja
        </h1>
        <p className="dashboard-centered-subtitle">
          Konversi format, pindai OCR, sunting halaman, serta gabung dan pisah berkas
          PDF langsung di peramban Anda.
        </p>

        <div className="dashboard-search-wrap">
          <label htmlFor="dashboard-tool-search" className="sr-only">
            Cari alat dokumen
          </label>
          <svg
            className="dashboard-search-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.75" />
            <path
              d="M13.5 13.5L17 17"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
          <input
            id="dashboard-tool-search"
            type="search"
            className="dashboard-centered-search"
            placeholder="Cari alat, misalnya Word, Excel, OCR, atau Gabung..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery.trim() && (
            <button
              type="button"
              className="dashboard-search-clear"
              onClick={() => setSearchQuery('')}
            >
              Hapus
            </button>
          )}
        </div>

        <div
          className="dashboard-pill-bar"
          role="group"
          aria-label="Filter kategori alat"
        >
          {CATEGORY_PILLS.map((pill) => (
            <button
              key={pill.id}
              type="button"
              className="category-pill"
              aria-pressed={activeCategory === pill.id}
              onClick={() => setActiveCategory(pill.id)}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </header>

      {filteredTools.length === 0 ? (
        <div className="state-panel dashboard-empty-state" role="status" aria-live="polite">
          <h2 className="state-title">Alat tidak ditemukan</h2>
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
        <div className="tool-menu-grid">
          {filteredTools.map((tool) => (
            <ToolMenuCard
              key={tool.id}
              tool={tool}
              motionPaused={motionPaused}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
    </section>
  );
};
