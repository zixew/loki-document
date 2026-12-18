import React from 'react';

export type WorkspaceId = 'dashboard' | 'convert' | 'editor' | 'merge';

interface TopBarProps {
  activeWorkspace: WorkspaceId;
  onSelectWorkspace: (workspace: WorkspaceId) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  motionPaused: boolean;
  onToggleMotion: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeWorkspace,
  onSelectWorkspace,
  theme,
  onToggleTheme,
  motionPaused,
  onToggleMotion,
}) => {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <svg
            className="brand-mark"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="4"
              y="3"
              width="20"
              height="26"
              rx="2"
              fill="var(--paper-sheet-front)"
              stroke="var(--ink-primary)"
              strokeWidth="1.5"
            />
            <polygon points="18,3 24,9 18,9" fill="var(--accent-vermilion)" />
            <line
              x1="8"
              y1="14"
              x2="19"
              y2="14"
              stroke="var(--ink-primary)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <line
              x1="8"
              y1="18.5"
              x2="16"
              y2="18.5"
              stroke="var(--ink-secondary)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <line
              x1="8"
              y1="23"
              x2="14"
              y2="23"
              stroke="var(--ink-secondary)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <div className="brand-text">
            <span className="brand-name">FolioPress</span>
            <span className="brand-sub">Editorial Print Studio</span>
          </div>
        </div>

        <nav
          className="workspace-tabs"
          role="tablist"
          aria-label="Ruang kerja FolioPress"
        >
          <button
            type="button"
            role="tab"
            id="tab-dashboard"
            aria-controls="panel-dashboard"
            aria-selected={activeWorkspace === 'dashboard'}
            className="workspace-tab"
            onClick={() => onSelectWorkspace('dashboard')}
          >
            Beranda
          </button>
          <button
            type="button"
            role="tab"
            id="tab-convert"
            aria-controls="panel-convert"
            aria-selected={activeWorkspace === 'convert'}
            className="workspace-tab"
            onClick={() => onSelectWorkspace('convert')}
          >
            Konversi &amp; OCR
          </button>
          <button
            type="button"
            role="tab"
            id="tab-editor"
            aria-controls="panel-editor"
            aria-selected={activeWorkspace === 'editor'}
            className="workspace-tab"
            onClick={() => onSelectWorkspace('editor')}
          >
            Editor PDF
          </button>
          <button
            type="button"
            role="tab"
            id="tab-merge"
            aria-controls="panel-merge"
            aria-selected={activeWorkspace === 'merge'}
            className="workspace-tab"
            onClick={() => onSelectWorkspace('merge')}
          >
            Gabung &amp; Pisah
          </button>
        </nav>

        <div className="topbar-controls">
          <button
            type="button"
            className="icon-btn"
            aria-pressed={motionPaused}
            onClick={onToggleMotion}
          >
            {motionPaused ? 'Lanjutkan Gerak' : 'Jeda Gerak'}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={theme === 'dark'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
          </button>
        </div>
      </div>
    </header>
  );
};
