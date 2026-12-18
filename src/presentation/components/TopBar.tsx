import React from 'react';

export type WorkspaceId = 'dashboard' | 'convert' | 'editor' | 'merge' | 'support';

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
        <button
          type="button"
          className="brand brand-btn"
          onClick={() => onSelectWorkspace('dashboard')}
          aria-label="Kembali ke Beranda LokiDocument"
        >
          <svg
            className="brand-mark"
            viewBox="0 0 36 36"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M7 4h15l7 7v21a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"
              fill="var(--paper-sheet-front)"
              stroke="var(--ink-primary)"
              strokeWidth="2"
            />
            <path d="M22 4l7 7h-7V4Z" fill="var(--accent-vermilion)" />
            <path
              d="M12 12v14h11"
              stroke="var(--ink-primary)"
              strokeWidth="3"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
          </svg>
          <div className="brand-text">
            <span className="brand-name">LokiDocument</span>
            <span className="brand-sub">Editorial Print Studio</span>
          </div>
        </button>

        <nav
          className="workspace-tabs"
          role="tablist"
          aria-label="Ruang kerja LokiDocument"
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
            id="btn-support-hub"
            className="icon-btn topbar-support-btn"
            aria-pressed={activeWorkspace === 'support'}
            onClick={() => onSelectWorkspace('support')}
          >
            <span className="topbar-support-dot" aria-hidden="true" />
            <span>Pusat Bantuan</span>
          </button>
          <span className="topbar-divider" aria-hidden="true" />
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
