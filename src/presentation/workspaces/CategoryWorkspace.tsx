import React, { useMemo, useState } from 'react';
import { ToolIcon } from '../components/ToolIcons';
import { ToolMenuCard } from '../components/ToolMenuCard';
import { getCategoryById, getToolsByCategory } from '../data/toolCatalog';
import type { CategoryId, RoutePath } from '../routing/routes';

interface CategoryWorkspaceProps {
  categoryId: CategoryId;
  motionPaused: boolean;
  onNavigate: (path: RoutePath) => void;
}

export const CategoryWorkspace: React.FC<CategoryWorkspaceProps> = ({
  categoryId,
  motionPaused,
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const category = getCategoryById(categoryId);
  const categoryTools = useMemo(
    () => getToolsByCategory(categoryId),
    [categoryId]
  );

  const trimmedQuery = searchQuery.trim();
  const filteredTools = useMemo(() => {
    if (!trimmedQuery) {
      return categoryTools;
    }
    const q = trimmedQuery.toLowerCase();
    return categoryTools.filter((tool) => {
      const haystack = `${tool.title} ${tool.description} ${tool.keywords.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [categoryTools, trimmedQuery]);

  const handleBackClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
    onNavigate('/');
  };

  return (
    <section
      id={`panel-category-${category.id}`}
      aria-label={`Kategori ${category.title}`}
      className="workspace-panel category-workspace"
    >
      <header className="tool-page-header tool-page-header--split">
        <div className="tool-page-header-main">
          <a
            href="/"
            className="icon-btn tool-page-back"
            onClick={handleBackClick}
          >
            &larr; Semua Kategori
          </a>
          <div className="tool-page-title-row">
            <div
              className={`tool-icon-frame tool-page-icon-frame tool-icon-frame--${category.accentToken}`}
            >
              <ToolIcon id={category.iconId} />
            </div>
            <div>
              <div className="category-header-heading">
                <h1 className="workspace-title">{category.title}</h1>
                <div className="category-ext-badges" aria-label="Ekstensi berkas">
                  {category.extensions.map((ext) => (
                    <span key={ext} className="ext-badge">
                      {ext}
                    </span>
                  ))}
                </div>
              </div>
              <p className="workspace-desc">{category.description}</p>
            </div>
          </div>
        </div>

        <div className="category-search-wrap">
          <label htmlFor={`category-search-${category.id}`} className="sr-only">
            Cari alat di kategori {category.title}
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
            id={`category-search-${category.id}`}
            type="search"
            className="dashboard-centered-search"
            placeholder={`Filter ${categoryTools.length} alat di kategori ${category.title}...`}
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

      {filteredTools.length === 0 ? (
        <div
          className="state-panel dashboard-empty-state"
          role="status"
          aria-live="polite"
        >
          <h2 className="state-title">Alat tidak ditemukan</h2>
          <p className="control-help">
            Tidak ada alat di kategori {category.title} yang cocok dengan &ldquo;{trimmedQuery}&rdquo;.
          </p>
          <div className="state-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() => setSearchQuery('')}
            >
              Reset Filter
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
