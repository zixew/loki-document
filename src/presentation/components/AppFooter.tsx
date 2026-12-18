import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { RoutePath } from '../routing/routes';

interface AppFooterProps {
  currentPath: RoutePath;
  onNavigate: (path: RoutePath) => void;
}

export const AppFooter: React.FC<AppFooterProps> = ({
  currentPath,
  onNavigate,
}) => {
  const { t } = useI18n();

  const handleNav =
    (path: RoutePath) => (event: React.MouseEvent<HTMLAnchorElement>) => {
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
      onNavigate(path);
    };

  return (
    <footer className="app-footer">
      <div className="app-footer-inner">
        <div className="app-footer-meta">
          <span className="app-footer-brand">LokiDocument</span>
          <span className="app-footer-sep" aria-hidden="true">
            /
          </span>
          <span className="app-footer-note">{t.footer.localNote}</span>
        </div>

        <nav className="app-footer-nav" aria-label={t.footer.ariaLabel}>
          <a
            href="/privasi"
            className="app-footer-link"
            aria-current={currentPath === '/privasi' ? 'page' : undefined}
            onClick={handleNav('/privasi')}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M10 2.5L4 5v4.5c0 4 2.6 6.8 6 8 3.4-1.2 6-4 6-8V5l-6-2.5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
            <span>{t.footer.privacyLink}</span>
          </a>

          <a
            href="/bantuan"
            className="app-footer-link"
            aria-current={currentPath === '/bantuan' ? 'page' : undefined}
            onClick={handleNav('/bantuan')}
          >
            <span className="app-footer-dot" aria-hidden="true" />
            <span>{t.footer.supportLink}</span>
          </a>
        </nav>
      </div>
    </footer>
  );
};
