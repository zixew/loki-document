import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ToolIcon } from '../components/ToolIcons';
import { ToolMenuCard } from '../components/ToolMenuCard';
import {
  EXTENSION_CATEGORIES,
  getToolsByCategory,
  TOOL_CATALOG,
  type ExtensionCategoryItem,
} from '../data/toolCatalog';
import type { RoutePath } from '../routing/routes';

interface DashboardWorkspaceProps {
  motionPaused: boolean;
  onNavigate: (path: RoutePath) => void;
}

interface ExtensionCategoryCardProps {
  category: ExtensionCategoryItem;
  toolCount: number;
  motionPaused: boolean;
  onNavigate: (path: RoutePath) => void;
}

const ExtensionCategoryCard: React.FC<ExtensionCategoryCardProps> = ({
  category,
  toolCount,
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
    onNavigate(category.path);
  };

  return (
    <a
      ref={cardRef}
      href={category.path}
      className="tool-menu-card category-hub-card"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
    >
      <div className="category-card-top">
        <div className={`tool-icon-frame tool-icon-frame--${category.accentToken}`}>
          <ToolIcon id={category.iconId} />
        </div>
        <span className="category-tool-count">{toolCount} alat</span>
      </div>

      <span className="tool-menu-title">{category.title}</span>

      <div className="category-ext-badges" aria-label="Ekstensi berkas">
        {category.extensions.map((ext) => (
          <span key={ext} className="ext-badge">
            {ext}
          </span>
        ))}
      </div>

      <span className="category-hub-desc">{category.description}</span>
    </a>
  );
};

export const DashboardWorkspace: React.FC<DashboardWorkspaceProps> = ({
  motionPaused,
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const trimmedQuery = searchQuery.trim();

  const matchingTools = useMemo(() => {
    if (!trimmedQuery) {
      return [];
    }
    const q = trimmedQuery.toLowerCase();
    return TOOL_CATALOG.filter((tool) => {
      const haystack = `${tool.title} ${tool.description} ${tool.keywords.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [trimmedQuery]);

  return (
    <section
      id="panel-dashboard"
      aria-label="Beranda Kategori LokiDocument"
      className="workspace-panel dashboard-hub"
    >
      <header className="dashboard-centered-hero">
        <h1 className="dashboard-centered-title">
          Pilih kategori berkas yang ingin Anda olah
        </h1>
        <p className="dashboard-centered-subtitle">
          Mulai dari dokumen PDF, Word, Excel, gambar, hingga media YouTube dalam satu meja kerja rapi.
        </p>

        <div className="dashboard-search-wrap">
          <label htmlFor="dashboard-tool-search" className="sr-only">
            Cari alat di semua kategori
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
            placeholder="Cari alat di semua kategori, misalnya PDF ke Word, OCR, MP3, atau MP4..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {trimmedQuery && (
            <button
              type="button"
              className="dashboard-search-clear"
              onClick={() => setSearchQuery('')}
            >
              Hapus
            </button>
          )}
        </div>
      </header>

      {!trimmedQuery ? (
        <div className="category-hub-grid">
          {EXTENSION_CATEGORIES.map((category) => (
            <ExtensionCategoryCard
              key={category.id}
              category={category}
              toolCount={getToolsByCategory(category.id).length}
              motionPaused={motionPaused}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ) : matchingTools.length === 0 ? (
        <div
          className="state-panel dashboard-empty-state"
          role="status"
          aria-live="polite"
        >
          <h2 className="state-title">Alat tidak ditemukan</h2>
          <p className="control-help">
            Tidak ada alat yang cocok dengan kata kunci &ldquo;{trimmedQuery}&rdquo; di seluruh kategori.
          </p>
          <div className="state-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() => setSearchQuery('')}
            >
              Reset Pencarian
            </button>
          </div>
        </div>
      ) : (
        <div className="tool-menu-grid">
          {matchingTools.map((tool) => (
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
