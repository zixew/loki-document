import React, { useEffect, useState } from 'react';
import type { ConversionFormat, OcrMode } from '@/domain/entities/Document';
import { TopBar, type WorkspaceId } from './components/TopBar';
import { ConvertWorkspace } from './workspaces/ConvertWorkspace';
import {
  DashboardWorkspace,
  type DashboardLaunchTarget,
} from './workspaces/DashboardWorkspace';
import { MergeSplitWorkspace } from './workspaces/MergeSplitWorkspace';
import { PdfEditorWorkspace } from './workspaces/PdfEditorWorkspace';
import { SupportWorkspace } from './workspaces/SupportWorkspace';

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const App: React.FC = () => {
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceId>('dashboard');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [motionPaused, setMotionPaused] = useState<boolean>(getInitialReducedMotion);

  const [convertPreset, setConvertPreset] = useState<{
    format: ConversionFormat;
    ocrMode: OcrMode;
    nonce: number;
  }>({ format: 'pdf-to-docx', ocrMode: 'auto', nonce: 0 });

  const [mergePreset, setMergePreset] = useState<{
    mode: 'merge' | 'split';
    nonce: number;
  }>({ mode: 'merge', nonce: 0 });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-motion',
      motionPaused ? 'paused' : 'running'
    );
  }, [motionPaused]);

  const handleLaunchTool = (target: DashboardLaunchTarget) => {
    if (target.workspace === 'convert') {
      setConvertPreset((prev) => ({
        format: target.format ?? prev.format,
        ocrMode: target.ocrMode ?? prev.ocrMode,
        nonce: prev.nonce + 1,
      }));
    } else if (target.workspace === 'merge') {
      setMergePreset((prev) => ({
        mode: target.mergeMode ?? prev.mode,
        nonce: prev.nonce + 1,
      }));
    }
    setActiveWorkspace(target.workspace);
  };

  return (
    <div className="app-shell">
      <TopBar
        activeWorkspace={activeWorkspace}
        onSelectWorkspace={setActiveWorkspace}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
        }
        motionPaused={motionPaused}
        onToggleMotion={() => setMotionPaused((prev) => !prev)}
      />

      <main className="main-stage">
        {activeWorkspace === 'dashboard' && (
          <DashboardWorkspace
            motionPaused={motionPaused}
            onLaunchTool={handleLaunchTool}
          />
        )}
        {activeWorkspace === 'convert' && (
          <ConvertWorkspace
            motionPaused={motionPaused}
            initialFormat={convertPreset.format}
            initialOcrMode={convertPreset.ocrMode}
            presetNonce={convertPreset.nonce}
            onBackHome={() => setActiveWorkspace('dashboard')}
          />
        )}
        {activeWorkspace === 'editor' && (
          <PdfEditorWorkspace motionPaused={motionPaused} />
        )}
        {activeWorkspace === 'merge' && (
          <MergeSplitWorkspace
            motionPaused={motionPaused}
            initialMode={mergePreset.mode}
            presetNonce={mergePreset.nonce}
            onBackHome={() => setActiveWorkspace('dashboard')}
          />
        )}
        {activeWorkspace === 'support' && (
          <SupportWorkspace
            motionPaused={motionPaused}
            onBackToTools={() => setActiveWorkspace('dashboard')}
          />
        )}
      </main>

      {activeWorkspace !== 'support' && (
        <button
          type="button"
          className="floating-support-btn"
          aria-label="Buka Pusat Bantuan dan Layanan Pelanggan"
          onClick={() => setActiveWorkspace('support')}
        >
          <span className="floating-support-dot" aria-hidden="true" />
          <span>Butuh Bantuan?</span>
        </button>
      )}
    </div>
  );
};
