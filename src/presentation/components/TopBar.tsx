import React from 'react';
import type { RoutePath } from '../routing/routes';

interface TopBarProps {
  onNavigate: (path: RoutePath) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  motionPaused: boolean;
  onToggleMotion: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onNavigate,
  theme,
  onToggleTheme,
  motionPaused,
  onToggleMotion,
}) => {
  const handleBrandClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
    <header className="topbar">
      <div className="topbar-inner">
        <a
          href="/"
          className="brand brand-btn"
          onClick={handleBrandClick}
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
        </a>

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
