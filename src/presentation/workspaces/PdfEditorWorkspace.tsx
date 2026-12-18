import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnnotationColor,
  HighlightColor,
  PdfAnnotation,
  PdfAnnotationType,
  PdfPageItem,
} from '@/domain/entities/Document';
import { screenToPageNormalized } from '@/application/services/CoordinateMapper';
import { DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import { formatBytes, readFileToDocumentInput } from '../utils/fileHelpers';

interface PdfEditorWorkspaceProps {
  motionPaused?: boolean;
  onBackHome?: () => void;
  onNavigate?: (path: string) => void;
}

type EditorTool = 'select' | PdfAnnotationType;

const INK_SWATCH_IDS: readonly AnnotationColor[] = [
  'ink',
  'vermilion',
  'navy',
  'forest',
];

const HIGHLIGHT_SWATCH_IDS: readonly HighlightColor[] = [
  'amber',
  'mint',
  'sky',
  'rose',
];

const DEFAULT_SIGNATURE_PLACEHOLDER = 'LokiDocument';

export const PdfEditorWorkspace: React.FC<PdfEditorWorkspaceProps> = ({
  motionPaused = false,
  onBackHome,
  onNavigate,
}) => {
  const { t } = useI18n();
  const te = t.editor;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef(true);
  const loadRequestIdRef = useRef(0);
  const exportRequestIdRef = useRef(0);

  const [fileName, setFileName] = useState<string>('');
  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [activePreviewUrl, setActivePreviewUrl] = useState<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [annotationHistory, setAnnotationHistory] = useState<PdfAnnotation[][]>([]);

  const [tool, setTool] = useState<EditorTool>('select');
  const [zoom, setZoom] = useState<number>(1);
  const [draftText, setDraftText] = useState<string>(() => te.defaultDraftText);
  const [draftFontSize, setDraftFontSize] = useState<number>(13);
  const [draftTextColor, setDraftTextColor] = useState<AnnotationColor>('ink');
  const [draftSignature, setDraftSignature] = useState<string>('Raka Pratama');
  const [draftSignatureColor, setDraftSignatureColor] = useState<AnnotationColor>('navy');
  const [draftHighlightColor, setDraftHighlightColor] = useState<HighlightColor>('amber');
  const [draftHighlightOpacity, setDraftHighlightOpacity] = useState<number>(0.42);

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [dataClearedNotice, setDataClearedNotice] = useState(false);
  const {
    artifact: exportedArtifact,
    url: exportUrl,
    setArtifact: setExportedArtifact,
    clear: clearExportOutput,
  } = useArtifactUrl();

  const { purgeNow } = usePurgeableSession(() => {
    loadRequestIdRef.current += 1;
    exportRequestIdRef.current += 1;
    clearExportOutput();
    setFileName('');
    setSourceBytes(null);
    setPages([]);
    setSelectedPageId(null);
    setActivePreviewUrl(null);
    setAnnotations([]);
    setAnnotationHistory([]);
    setIsLoadingDoc(false);
    setIsExporting(false);
    setErrorMessage('');
  });

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
  };

  const selectedPage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) ?? pages[0] ?? null,
    [pages, selectedPageId]
  );

  useEffect(() => {
    let cancelled = false;

    const loadPreview = async () => {
      if (!sourceBytes || !selectedPage) {
        setActivePreviewUrl(null);
        return;
      }
      if (selectedPage.sourcePageIndex === null) {
        setActivePreviewUrl(null);
        return;
      }

      setIsPreviewLoading(true);
      try {
        const url = await container.editPdfUseCase.renderPagePreview(
          sourceBytes,
          selectedPage.sourcePageIndex,
          760
        );
        if (!cancelled) {
          setActivePreviewUrl(url);
        }
      } catch {
        if (!cancelled) {
          setActivePreviewUrl(selectedPage.thumbnailDataUrl);
        }
      } finally {
        if (!cancelled) {
          setIsPreviewLoading(false);
        }
      }
    };

    void loadPreview();
    return () => {
      cancelled = true;
    };
  }, [sourceBytes, selectedPage]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const openPdfBytes = async (name: string, bytes: Uint8Array) => {
    const requestId = ++loadRequestIdRef.current;
    setIsLoadingDoc(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearExportOutput();

    try {
      const loaded = await container.editPdfUseCase.loadDocument(name, bytes);
      if (!isMountedRef.current || loadRequestIdRef.current !== requestId) {
        return;
      }
      setFileName(loaded.fileName);
      setSourceBytes(loaded.sourceBytes);
      setPages(loaded.pages);
      setSelectedPageId(loaded.pages[0]?.id ?? null);
      setAnnotations([]);
      setAnnotationHistory([]);
      setZoom(1);
      setTool('select');
    } catch (err) {
      if (!isMountedRef.current || loadRequestIdRef.current !== requestId) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : te.loadFailed
      );
    } finally {
      if (isMountedRef.current && loadRequestIdRef.current === requestId) {
        setIsLoadingDoc(false);
      }
    }
  };

  const handleFileChange = async (file: File) => {
    try {
      const docInput = await readFileToDocumentInput(file);
      if (!isMountedRef.current) {
        return;
      }
      await openPdfBytes(docInput.name, docInput.bytes);
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : t.common.readFileFailed
      );
    }
  };

  const handleCreateSample = async () => {
    setIsLoadingDoc(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    try {
      const sample = await container.createSamplePdfUseCase.execute('laporan');
      if (!isMountedRef.current) {
        return;
      }
      await openPdfBytes(sample.name, sample.bytes);
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : t.common.createSampleFailed
      );
      setIsLoadingDoc(false);
    }
  };

  const handleRotatePage = (pageId: string) => {
    clearExportOutput();
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId ? { ...p, rotation: (p.rotation + 90) % 360 } : p
      )
    );
  };

  const handleMovePage = (index: number, delta: -1 | 1) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= pages.length) {
      return;
    }
    clearExportOutput();
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const handleDeletePage = (pageId: string) => {
    if (pages.length <= 1) {
      return;
    }
    clearExportOutput();
    const filtered = pages.filter((p) => p.id !== pageId);
    setPages(filtered);
    if (selectedPageId === pageId) {
      setSelectedPageId(filtered[0]?.id ?? null);
    }
    setAnnotations((prev) => prev.filter((a) => a.pageId !== pageId));
    setAnnotationHistory((prev) =>
      prev.map((snapshot) => snapshot.filter((a) => a.pageId !== pageId))
    );
  };

  const handleAddBlankPage = () => {
    clearExportOutput();
    const newPage: PdfPageItem = {
      id: `page-blank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourcePageIndex: null,
      rotation: 0,
      thumbnailDataUrl: null,
      label: te.blankPageLabel,
    };
    setPages((prev) => [...prev, newPage]);
    setSelectedPageId(newPage.id);
  };

  const handleCanvasClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (tool === 'select' || !selectedPage) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('.annotation-item')) {
      return;
    }

    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return;
    }

    const screenX = (event.clientX - rect.left) / rect.width;
    const screenY = (event.clientY - rect.top) / rect.height;
    const { x: normX, y: normY } = screenToPageNormalized(
      screenX,
      screenY,
      selectedPage.rotation
    );

    const newAnn: PdfAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pageId: selectedPage.id,
      type: tool,
      x: normX,
      y: normY,
      width: tool === 'highlight' ? 0.38 : undefined,
      height: tool === 'highlight' ? 0.032 : undefined,
      text:
        tool === 'text'
          ? draftText.trim() || te.defaultDraftText
          : tool === 'signature'
          ? draftSignature.trim() || DEFAULT_SIGNATURE_PLACEHOLDER
          : undefined,
      fontSize: tool === 'text' ? draftFontSize : undefined,
      color:
        tool === 'text'
          ? draftTextColor
          : tool === 'signature'
          ? draftSignatureColor
          : undefined,
      highlightColor: tool === 'highlight' ? draftHighlightColor : undefined,
      opacity: tool === 'highlight' ? draftHighlightOpacity : undefined,
    };

    clearExportOutput();
    setAnnotationHistory((prev) => [...prev, annotations]);
    setAnnotations((prev) => [...prev, newAnn]);
  };

  const handleUndo = () => {
    if (annotationHistory.length === 0) {
      return;
    }
    clearExportOutput();
    const previous = annotationHistory[annotationHistory.length - 1];
    setAnnotationHistory((prev) => prev.slice(0, -1));
    setAnnotations(previous);
  };

  const handleClearPageAnnotations = () => {
    if (!selectedPage) {
      return;
    }
    clearExportOutput();
    setAnnotationHistory((prev) => [...prev, annotations]);
    setAnnotations((prev) => prev.filter((a) => a.pageId !== selectedPage.id));
  };

  const handleUpdateAnnotationText = (annId: string, nextText: string) => {
    clearExportOutput();
    setAnnotations((prev) =>
      prev.map((a) => (a.id === annId ? { ...a, text: nextText } : a))
    );
  };

  const handleRemoveAnnotation = (annId: string) => {
    clearExportOutput();
    setAnnotationHistory((prev) => [...prev, annotations]);
    setAnnotations((prev) => prev.filter((a) => a.id !== annId));
  };

  const handleExportPdf = async () => {
    if (!sourceBytes || pages.length === 0) {
      return;
    }
    const requestId = ++exportRequestIdRef.current;
    setIsExporting(true);
    setErrorMessage('');
    clearExportOutput();

    try {
      const artifact = await container.editPdfUseCase.exportEditedPdf(
        fileName,
        sourceBytes,
        pages,
        annotations
      );
      if (!isMountedRef.current || exportRequestIdRef.current !== requestId) {
        return;
      }
      setExportedArtifact(artifact);
    } catch (err) {
      if (!isMountedRef.current || exportRequestIdRef.current !== requestId) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : te.exportFailed
      );
    } finally {
      if (isMountedRef.current && exportRequestIdRef.current === requestId) {
        setIsExporting(false);
      }
    }
  };

  const currentPageAnnotations = useMemo(
    () =>
      selectedPage
        ? annotations.filter((a) => a.pageId === selectedPage.id)
        : [],
    [annotations, selectedPage]
  );

  return (
    <section
      id="panel-editor"
      aria-label={te.heading}
      className="workspace-panel"
    >
      <div className="tool-page-header tool-page-header--split">
        <div className="tool-page-header-main">
          {onBackHome && (
            <button
              type="button"
              className="btn-ghost tool-page-back"
              onClick={onBackHome}
            >
              &larr; {t.common.backToAllTools}
            </button>
          )}
          <div className="tool-page-title-row">
            <div className="tool-icon-frame tool-icon-frame--editor tool-page-icon-frame">
              <ToolIcon id="editor" />
            </div>
            <div>
              <h1 className="workspace-title">{te.heading}</h1>
              <p className="workspace-desc">{te.subtitle}</p>
            </div>
          </div>
        </div>
        <div className="dropzone-actions">
          <input
            ref={fileInputRef}
            type="file"
            className="file-input-hidden"
            aria-hidden="true"
            tabIndex={-1}
            accept=".pdf,application/pdf"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handleFileChange(file);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoadingDoc || isExporting}
          >
            {te.openPdfButton}
          </button>
          <button
            type="button"
            className="chip-btn"
            onClick={() => void handleCreateSample()}
            disabled={isLoadingDoc || isExporting}
          >
            {t.common.createSamplePdf}
          </button>
          {sourceBytes && (
            <button
              type="button"
              className="btn-ghost"
              onClick={handlePurgeNow}
              disabled={isLoadingDoc || isExporting}
            >
              {t.privacy.deleteDataNow}
            </button>
          )}
        </div>
      </div>

      <PrivacyNotice variant="local" onNavigate={onNavigate} />

      {dataClearedNotice && !sourceBytes && (
        <div className="state-panel" role="status" aria-live="polite">
          <p className="control-help">{t.privacy.dataClearedNotice}</p>
        </div>
      )}

      {errorMessage && (
        <div className="status-banner status-banner--error" role="alert">
          {errorMessage}
        </div>
      )}

      {isLoadingDoc && (
        <GeneralLoader
          variant="panel"
          title={te.loadingTitle}
          subtitle={te.loadingSubtitle}
          motionPaused={motionPaused}
        />
      )}

      {!isLoadingDoc && !sourceBytes && (
        <div className="surface-pane stage-pane">
          <div className="dropzone">
            <div className="dropzone-info">
              <span className="dropzone-title">{te.emptyTitle}</span>
              <span className="dropzone-hint">{te.emptyHint}</span>
            </div>
            <div className="dropzone-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                {te.pickPdfButton}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleCreateSample()}
              >
                {t.common.createSamplePdf}
              </button>
            </div>
          </div>
        </div>
      )}

      {!isLoadingDoc && sourceBytes && selectedPage && (
        <div className="editor-grid">
          <aside className="surface-pane page-rail" aria-label={te.pageListAria}>
            <div className="rail-header">
              <span className="control-label">
                {fmt(te.pagesHeader, { count: pages.length })}
              </span>
              <button
                type="button"
                className="chip-btn"
                onClick={handleAddBlankPage}
              >
                {te.addBlankButton}
              </button>
            </div>

            <ul className="rail-list">
              {pages.map((page, index) => (
                <li
                  key={page.id}
                  className={`page-thumb-item${
                    page.id === selectedPage.id ? ' is-selected' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="page-thumb-select"
                    onClick={() => setSelectedPageId(page.id)}
                  >
                    <div
                      className="page-mini-sheet"
                      style={{ transform: `rotate(${page.rotation}deg)` }}
                    >
                      {page.thumbnailDataUrl ? (
                        <img
                          src={page.thumbnailDataUrl}
                          alt={fmt(te.previewAlt, { label: page.label })}
                          className="page-mini-sheet-img"
                        />
                      ) : (
                        <span>{index + 1}</span>
                      )}
                    </div>
                    <div className="page-thumb-label">
                      <span className="page-thumb-title">
                        {index + 1}. {page.label}
                      </span>
                      <span className="page-thumb-rot">
                        {fmt(te.rotationLabel, { deg: page.rotation })}
                      </span>
                    </div>
                  </button>

                  <div className="page-thumb-actions">
                    <button
                      type="button"
                      className="mini-action-btn"
                      title={te.rotateTitle}
                      aria-label={fmt(te.rotateAria, { num: index + 1 })}
                      onClick={() => handleRotatePage(page.id)}
                    >
                      &#8635;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      title={te.moveUpTitle}
                      aria-label={fmt(te.moveUpAria, { num: index + 1 })}
                      disabled={index === 0}
                      onClick={() => handleMovePage(index, -1)}
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      title={te.moveDownTitle}
                      aria-label={fmt(te.moveDownAria, { num: index + 1 })}
                      disabled={index === pages.length - 1}
                      onClick={() => handleMovePage(index, 1)}
                    >
                      &darr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      title={te.deleteTitle}
                      aria-label={fmt(te.deleteAria, { num: index + 1 })}
                      disabled={pages.length <= 1}
                      onClick={() => handleDeletePage(page.id)}
                    >
                      &times;
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </aside>

          <div className="surface-pane canvas-pane">
            <div className="editor-toolbar">
              <div className="tool-group" role="group" aria-label={te.toolsAria}>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'select'}
                  onClick={() => setTool('select')}
                >
                  {te.toolSelect}
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'text'}
                  onClick={() => setTool('text')}
                >
                  {te.toolText}
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'highlight'}
                  onClick={() => setTool('highlight')}
                >
                  {te.toolHighlight}
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'signature'}
                  onClick={() => setTool('signature')}
                >
                  {te.toolSignature}
                </button>
              </div>

              <div className="tool-group">
                <button
                  type="button"
                  className="mini-action-btn"
                  aria-label={te.zoomOutAria}
                  onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
                >
                  &minus;
                </button>
                <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="mini-action-btn"
                  aria-label={te.zoomInAria}
                  onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))}
                >
                  +
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  disabled={annotationHistory.length === 0}
                  onClick={handleUndo}
                >
                  {te.undoButton}
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  disabled={currentPageAnnotations.length === 0}
                  onClick={handleClearPageAnnotations}
                >
                  {te.clearPageButton}
                </button>
              </div>
            </div>

            <div className="canvas-well">
              <div
                ref={canvasRef}
                className="pdf-page-canvas pdf-page-canvas--rendered"
                data-tool={tool}
                style={
                  {
                    '--canvas-zoom': zoom,
                    '--canvas-rot': `${selectedPage.rotation}deg`,
                  } as React.CSSProperties
                }
                onClick={handleCanvasClick}
              >
                {selectedPage.sourcePageIndex !== null ? (
                  activePreviewUrl ? (
                    <img
                      src={activePreviewUrl}
                      alt={fmt(te.canvasAlt, { label: selectedPage.label })}
                      className="pdf-page-canvas-img"
                    />
                  ) : isPreviewLoading ? (
                    <div className="pdf-blank-placeholder">
                      <GeneralLoader
                        variant="inline"
                        title={te.previewLoadingTitle}
                        subtitle={te.previewLoadingSubtitle}
                        motionPaused={motionPaused}
                      />
                    </div>
                  ) : (
                    <div className="pdf-blank-placeholder">
                      {selectedPage.label}
                    </div>
                  )
                ) : (
                  <div className="pdf-blank-placeholder">
                    <span>{te.blankPageCanvasTitle}</span>
                    <span>{te.blankPageCanvasHint}</span>
                  </div>
                )}

                <div className="annotation-layer">
                  {currentPageAnnotations.map((ann) => (
                    <div
                      key={ann.id}
                      className="annotation-item"
                      style={{
                        left: `${ann.x * 100}%`,
                        top: `${ann.y * 100}%`,
                      }}
                    >
                      <div className="annotation-item-wrap">
                        {ann.type === 'text' && (
                          <input
                            type="text"
                            className={`annotation-text annotation-color--${ann.color ?? 'ink'}`}
                            aria-label={te.annotationTextAria}
                            value={ann.text ?? ''}
                            style={{ fontSize: `${ann.fontSize ?? 13}px` }}
                            onChange={(e) =>
                              handleUpdateAnnotationText(ann.id, e.target.value)
                            }
                          />
                        )}
                        {ann.type === 'highlight' && (
                          <div
                            className={`annotation-highlight annotation-highlight--${ann.highlightColor ?? 'amber'}`}
                            style={{ opacity: Math.min(1, (ann.opacity ?? 0.42) + 0.35) }}
                            aria-label={te.annotationHighlightAria}
                          />
                        )}
                        {ann.type === 'signature' && (
                          <div
                            className={`annotation-signature annotation-color--${ann.color ?? 'navy'}`}
                          >
                            {ann.text || DEFAULT_SIGNATURE_PLACEHOLDER}
                          </div>
                        )}
                        <button
                          type="button"
                          className="annotation-remove-btn"
                          title={te.removeAnnotationAria}
                          aria-label={te.removeAnnotationAria}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveAnnotation(ann.id);
                          }}
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <aside className="surface-pane inspector-pane" aria-label={te.inspectorAria}>
            <div className="control-group">
              <span className="control-label">{t.common.activeDocument}</span>
              <span className="active-file-name" title={fileName}>
                {fileName}
              </span>
              <span className="active-file-specs">
                {fmt(te.docStats, { pages: pages.length, annotations: annotations.length })}
              </span>
            </div>

            <hr className="control-divider" />

            {tool === 'text' && (
              <div className="control-group">
                <label className="control-label" htmlFor="editor-draft-text">
                  {te.draftTextLabel}
                </label>
                <input
                  id="editor-draft-text"
                  type="text"
                  className="text-input"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                />
                <label className="control-label" htmlFor="editor-font-size">
                  {fmt(te.fontSizeLabel, { size: draftFontSize })}
                </label>
                <input
                  id="editor-font-size"
                  type="range"
                  className="range-input"
                  min={10}
                  max={24}
                  value={draftFontSize}
                  onChange={(e) => setDraftFontSize(Number(e.target.value))}
                />
                <span className="control-label">{te.textInkColorLabel}</span>
                <div className="swatch-grid" role="group" aria-label={te.textInkColorAria}>
                  {INK_SWATCH_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="swatch-btn"
                      aria-pressed={draftTextColor === id}
                      onClick={() => setDraftTextColor(id)}
                    >
                      <span className={`swatch-dot swatch-dot--${id}`} aria-hidden="true" />
                      <span>{te.inkColors[id]}</span>
                    </button>
                  ))}
                </div>
                <p className="control-help">{te.textToolHelp}</p>
              </div>
            )}

            {tool === 'highlight' && (
              <div className="control-group">
                <span className="control-label">{te.highlightColorLabel}</span>
                <div className="swatch-grid" role="group" aria-label={te.highlightColorAria}>
                  {HIGHLIGHT_SWATCH_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="swatch-btn"
                      aria-pressed={draftHighlightColor === id}
                      onClick={() => setDraftHighlightColor(id)}
                    >
                      <span className={`swatch-dot swatch-dot--${id}`} aria-hidden="true" />
                      <span>{te.highlightColors[id]}</span>
                    </button>
                  ))}
                </div>
                <label className="control-label" htmlFor="editor-highlight-opacity">
                  {fmt(te.opacityLabel, { percent: Math.round(draftHighlightOpacity * 100) })}
                </label>
                <input
                  id="editor-highlight-opacity"
                  type="range"
                  className="range-input"
                  min={20}
                  max={70}
                  value={Math.round(draftHighlightOpacity * 100)}
                  onChange={(e) => setDraftHighlightOpacity(Number(e.target.value) / 100)}
                />
                <p className="control-help">{te.highlightToolHelp}</p>
              </div>
            )}

            {tool === 'signature' && (
              <div className="control-group">
                <label className="control-label" htmlFor="editor-signature-text">
                  {te.signatureNameLabel}
                </label>
                <input
                  id="editor-signature-text"
                  type="text"
                  className="text-input"
                  value={draftSignature}
                  onChange={(e) => setDraftSignature(e.target.value)}
                />
                <span className="control-label">{te.signatureInkColorLabel}</span>
                <div className="swatch-grid" role="group" aria-label={te.signatureInkColorAria}>
                  {INK_SWATCH_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="swatch-btn"
                      aria-pressed={draftSignatureColor === id}
                      onClick={() => setDraftSignatureColor(id)}
                    >
                      <span className={`swatch-dot swatch-dot--${id}`} aria-hidden="true" />
                      <span>{te.inkColors[id]}</span>
                    </button>
                  ))}
                </div>
                <p className="control-help">{te.signatureToolHelp}</p>
              </div>
            )}

            {tool === 'select' && (
              <div className="control-group">
                <span className="control-label">{te.selectModeTitle}</span>
                <p className="control-help">{te.selectModeHelp}</p>
              </div>
            )}

            <hr className="control-divider" />

            {isExporting && (
              <GeneralLoader
                variant="inline"
                title={te.exportingTitle}
                subtitle={te.exportingSubtitle}
                motionPaused={motionPaused}
              />
            )}

            <button
              type="button"
              className="btn-primary"
              disabled={isExporting}
              onClick={() => void handleExportPdf()}
            >
              {isExporting ? te.exportingButton : te.exportButton}
            </button>

            {exportedArtifact && exportUrl && (
              <div
                className="state-panel state-panel--complete"
                role="status"
                aria-live="polite"
              >
                <div className="state-heading-row">
                  <span className="control-label">{te.readyTitle}</span>
                  <span className="state-metric">
                    {formatBytes(exportedArtifact.sizeBytes)}
                  </span>
                </div>
                <span className="active-file-specs">
                  {exportedArtifact.fileName} ({exportedArtifact.pageCount} {t.common.pages})
                </span>
                <a
                  href={exportUrl}
                  download={exportedArtifact.fileName}
                  className="btn-primary download-link"
                >
                  {te.downloadEditedButton}
                </a>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handlePurgeNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                <PrivacyNotice variant="done" onNavigate={onNavigate} />
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
};
