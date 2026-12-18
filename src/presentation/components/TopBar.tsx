import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { RoutePath } from '../routing/routes';
import { PwaInstallButton } from './PwaInstallButton';

interface TopBarProps {
  onNavigate: (path: RoutePath) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onNavigate,
  theme,
  onToggleTheme,
}) => {
  const { locale, setLocale, t } = useI18n();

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
          aria-label={t.topbar.brandHomeAria}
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
            <span className="brand-sub">{t.topbar.brandSub}</span>
          </div>
        </a>

        <div className="topbar-controls">
          <PwaInstallButton />
          <div
            className="locale-switch"
            role="group"
            aria-label={t.topbar.switchLocaleAria}
          >
            <button
              type="button"
              className="locale-switch-btn"
              aria-pressed={locale === 'id'}
              onClick={() => setLocale('id')}
            >
              ID
            </button>
            <button
              type="button"
              className="locale-switch-btn"
              aria-pressed={locale === 'en'}
              onClick={() => setLocale('en')}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-pressed={theme === 'dark'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? t.topbar.themeToLight : t.topbar.themeToDark}
          </button>
        </div>
      </div>
    </header>
  );
};
