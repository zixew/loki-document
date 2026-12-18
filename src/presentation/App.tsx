import React, { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { useRouter } from './hooks/useRouter';
import { CategoryWorkspace } from './workspaces/CategoryWorkspace';
import { CompressWorkspace } from './workspaces/CompressWorkspace';
import { ConvertWorkspace } from './workspaces/ConvertWorkspace';
import { DashboardWorkspace } from './workspaces/DashboardWorkspace';
import { ExcelToolsWorkspace } from './workspaces/ExcelToolsWorkspace';
import { MergeSplitWorkspace } from './workspaces/MergeSplitWorkspace';
import { PdfEditorWorkspace } from './workspaces/PdfEditorWorkspace';
import { SupportWorkspace } from './workspaces/SupportWorkspace';
import { WordToolsWorkspace } from './workspaces/WordToolsWorkspace';
import { YouTubeWorkspace } from './workspaces/YouTubeWorkspace';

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
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [motionPaused, setMotionPaused] = useState<boolean>(getInitialReducedMotion);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-motion',
      motionPaused ? 'paused' : 'running'
    );
  }, [motionPaused]);

  const handleSupportClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
    navigate('/bantuan');
  };

  return (
    <div className="app-shell">
      <TopBar
        onNavigate={navigate}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
        }
        motionPaused={motionPaused}
        onToggleMotion={() => setMotionPaused((prev) => !prev)}
      />

      <main className="main-stage">
        {route.kind === 'dashboard' && (
          <DashboardWorkspace
            motionPaused={motionPaused}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'category' && (
          <CategoryWorkspace
            key={route.categoryId}
            categoryId={route.categoryId}
            motionPaused={motionPaused}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'convert' && (
          <ConvertWorkspace
            key={route.format}
            format={route.format}
            motionPaused={motionPaused}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'editor' && (
          <PdfEditorWorkspace
            motionPaused={motionPaused}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'merge' && (
          <MergeSplitWorkspace
            key="merge"
            mode="merge"
            motionPaused={motionPaused}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'split' && (
          <MergeSplitWorkspace
            key="split"
            mode="split"
            motionPaused={motionPaused}
            onBackHome={() => navigate('/')}
          />
        )}
        {route.kind === 'compress' && (
          <CompressWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={motionPaused}
            onBackCategory={() =>
              navigate(route.mode === 'pdf' ? '/kategori/pdf' : '/kategori/gambar')
            }
          />
        )}
        {route.kind === 'youtube' && (
          <YouTubeWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={motionPaused}
            onBackCategory={() => navigate('/kategori/youtube')}
          />
        )}
        {route.kind === 'word-tool' && (
          <WordToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={motionPaused}
            onBackCategory={() => navigate('/kategori/word')}
          />
        )}
        {route.kind === 'excel-tool' && (
          <ExcelToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={motionPaused}
            onBackCategory={() => navigate('/kategori/excel')}
          />
        )}
        {route.kind === 'support' && (
          <SupportWorkspace
            motionPaused={motionPaused}
            onBackToTools={() => navigate('/')}
          />
        )}
      </main>

      {route.kind !== 'support' && (
        <a
          href="/bantuan"
          className="floating-support-btn"
          aria-label="Buka Pusat Bantuan dan Layanan Pelanggan"
          onClick={handleSupportClick}
        >
          <span className="floating-support-dot" aria-hidden="true" />
          <span>Butuh Bantuan?</span>
        </a>
      )}
    </div>
  );
};
