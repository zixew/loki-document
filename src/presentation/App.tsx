import React, { useEffect, useRef, useState } from 'react';
import { AppFooter } from './components/AppFooter';
import { TopBar } from './components/TopBar';
import { useRouter } from './hooks/useRouter';
import { CategoryWorkspace } from './workspaces/CategoryWorkspace';
import { CompressWorkspace } from './workspaces/CompressWorkspace';
import { ConvertWorkspace } from './workspaces/ConvertWorkspace';
import { DashboardWorkspace } from './workspaces/DashboardWorkspace';
import { ExcelToolsWorkspace } from './workspaces/ExcelToolsWorkspace';
import { ImageToolsWorkspace } from './workspaces/ImageToolsWorkspace';
import { MergeSplitWorkspace } from './workspaces/MergeSplitWorkspace';
import { PdfEditorWorkspace } from './workspaces/PdfEditorWorkspace';
import { PdfToTextWorkspace } from './workspaces/PdfToTextWorkspace';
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
  const mainRef = useRef<HTMLElement | null>(null);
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

  useEffect(() => {
    const mainEl = mainRef.current;
    if (!mainEl) {
      return;
    }
    if (typeof mainEl.scrollTo === 'function') {
      mainEl.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    } else {
      mainEl.scrollTop = 0;
    }
  }, [route.path]);

  return (
    <div className="app-shell">
      <TopBar
        onNavigate={navigate}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
        }
      />

      <main ref={mainRef} className="main-stage">
        <div className="main-stage-inner">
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
            onNavigate={(path) => navigate(path as RoutePath)}
          />
        )}
        {route.kind === 'excel-tool' && (
          <ExcelToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/excel')}
            onNavigate={(path) => navigate(path as RoutePath)}
          />
        )}
        {route.kind === 'image-tool' && (
          <ImageToolsWorkspace
            key={route.mode}
            mode={route.mode}
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/gambar')}
            onNavigate={navigate}
          />
        )}
        {route.kind === 'pdf-to-text' && (
          <PdfToTextWorkspace
            motionPaused={prefersReducedMotion}
            onBackCategory={() => navigate('/kategori/pdf')}
            onNavigate={navigate}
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
        </div>
      </main>

      <AppFooter currentPath={route.path} onNavigate={navigate} />
    </div>
  );
};
