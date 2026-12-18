import React, { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { useRouter } from './hooks/useRouter';
import { useI18n } from './i18n/I18nContext';
import { CategoryWorkspace } from './workspaces/CategoryWorkspace';
import { CompressWorkspace } from './workspaces/CompressWorkspace';
import { ConvertWorkspace } from './workspaces/ConvertWorkspace';
import { DashboardWorkspace } from './workspaces/DashboardWorkspace';
import { ExcelToolsWorkspace } from './workspaces/ExcelToolsWorkspace';
import { MergeSplitWorkspace } from './workspaces/MergeSplitWorkspace';
import { PdfEditorWorkspace } from './workspaces/PdfEditorWorkspace';
import { PrivacyWorkspace } from './workspaces/PrivacyWorkspace';
import { SupportWorkspace } from './workspaces/SupportWorkspace';
import { VideoToolsWorkspace } from './workspaces/VideoToolsWorkspace';
import { WordToolsWorkspace } from './workspaces/WordToolsWorkspace';
import { YouTubeWorkspace } from './workspaces/YouTubeWorkspace';
import type { CategoryRoutePath, CompressMode, RoutePath } from './routing/routes';

const COMPRESS_BACK_CATEGORY: Record<CompressMode, CategoryRoutePath> = {
  pdf: '/kategori/pdf',
  image: '/kategori/gambar',
  word: '/kategori/word',
  excel: '/kategori/excel',
};

const THEME_STORAGE_KEY = 'lokidocument_theme';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const App: React.FC = () => {
  const { route, navigate } = useRouter();
  const { t } = useI18n();
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    getInitialReducedMotion
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-motion',
      prefersReducedMotion ? 'paused' : 'running'
    );
  }, [prefersReducedMotion]);

  const handleFloatingNav =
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
      navigate(path);
    };

  return (
    <div className="app-shell">
      <TopBar
        onNavigate={navigate}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
        }
      />

      <main className="main-stage">
        {route.kind === 'dashboard' && (
          <DashboardWorkspace
            motionPaused={prefersReducedMotion}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'category' && (
          <CategoryWorkspace
            key={route.categoryId}
            categoryId={route.categoryId}
            motionPaused={prefersReducedMotion}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'convert' && (
          <ConvertWorkspace
            key={route.format}
            format={route.format}
            motionPaused={prefersReducedMotion}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'editor' && (
          <PdfEditorWorkspace
            motionPaused={prefersReducedMotion}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'merge' && (
          <MergeSplitWorkspace
            key="merge"
            mode="merge"
            motionPaused={prefersReducedMotion}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'split' && (
          <MergeSplitWorkspace
            key="split"
            mode="split"
            motionPaused={prefersReducedMotion}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'compress' && (
          <CompressWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate(COMPRESS_BACK_CATEGORY[route.mode])}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'youtube' && (
          <YouTubeWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/youtube')}
          />
        )}
        {route.kind === 'word-tool' && (
          <WordToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/word')}
          />
        )}
        {route.kind === 'excel-tool' && (
          <ExcelToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/excel')}
          />
        )}
        {route.kind === 'video-tool' && (
          <VideoToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/video')}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'privacy' && (
          <PrivacyWorkspace
            onNavigate={(path) => navigate(path as RoutePath)}
            onBackToHome={() => navigate('/')}
          />
        )}
        {route.kind === 'support' && (
          <SupportWorkspace
            motionPaused={prefersReducedMotion}
            onBackToTools={() => navigate('/')}
          />
        )}
      </main>

      <div className="floating-utility-bar">
        {route.kind !== 'privacy' && (
          <a
            href="/privasi"
            className="floating-privacy-btn"
            aria-label={t.privacy.page.heading}
            onClick={handleFloatingNav('/privasi')}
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
            <span>{t.privacy.learnMore}</span>
          </a>
        )}
        {route.kind !== 'support' && (
          <a
            href="/bantuan"
            className="floating-support-btn"
            aria-label={t.topbar.helpFabAria}
            onClick={handleFloatingNav('/bantuan')}
          >
            <span className="floating-support-dot" aria-hidden="true" />
            <span>{t.topbar.helpFab}</span>
          </a>
        )}
      </div>
    </div>
  );
};
