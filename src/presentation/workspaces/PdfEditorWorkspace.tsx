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
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactUrl } from '../hooks/useObjectUrl';
import { formatBytes, readFileToDocumentInput } from '../utils/fileHelpers';

interface PdfEditorWorkspaceProps {
  motionPaused?: boolean;
  onBackHome?: () => void;
}

type EditorTool = 'select' | PdfAnnotationType;

const INK_SWATCHES: Array<{ id: AnnotationColor; label: string }> = [
  { id: 'ink', label: 'Hitam' },
  { id: 'vermilion', label: 'Vermilion' },
  { id: 'navy', label: 'Biru Arsip' },
  { id: 'forest', label: 'Hijau' },
];

const HIGHLIGHT_SWATCHES: Array<{ id: HighlightColor; label: string }> = [
  { id: 'amber', label: 'Kuning' },
  { id: 'mint', label: 'Mint' },
  { id: 'sky', label: 'Biru' },
  { id: 'rose', label: 'Mawar' },
];

export const PdfEditorWorkspace: React.FC<PdfEditorWorkspaceProps> = ({
  motionPaused = false,
  onBackHome,
}) => {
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
  const [draftText, setDraftText] = useState<string>('Catatan Editorial');
  const [draftFontSize, setDraftFontSize] = useState<number>(13);
  const [draftTextColor, setDraftTextColor] = useState<AnnotationColor>('ink');
  const [draftSignature, setDraftSignature] = useState<string>('Raka Pratama');
  const [draftSignatureColor, setDraftSignatureColor] = useState<AnnotationColor>('navy');
  const [draftHighlightColor, setDraftHighlightColor] = useState<HighlightColor>('amber');
  const [draftHighlightOpacity, setDraftHighlightOpacity] = useState<number>(0.42);

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const {
    artifact: exportedArtifact,
    url: exportUrl,
    setArtifact: setExportedArtifact,
    clear: clearExportOutput,
  } = useArtifactUrl();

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
          : 'Gagal memuat dokumen PDF ke editor.'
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
        err instanceof Error ? err.message : 'Gagal membaca berkas PDF.'
      );
    }
  };

  const handleCreateSample = async () => {
    setIsLoadingDoc(true);
    setErrorMessage('');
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
        err instanceof Error ? err.message : 'Gagal membuat berkas contoh PDF.'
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
      label: `Halaman Kosong`,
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
          ? draftText.trim() || 'Catatan Editorial'
          : tool === 'signature'
          ? draftSignature.trim() || 'LokiDocument'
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
          : 'Gagal mengekspor dokumen PDF hasil suntingan.'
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
      aria-label="Editor PDF"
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
              &larr; Semua Alat
            </button>
          )}
          <div className="tool-page-title-row">
            <div className="tool-icon-frame tool-icon-frame--editor tool-page-icon-frame">
              <ToolIcon id="editor" />
            </div>
            <div>
              <h1 className="workspace-title">Editor PDF</h1>
              <p className="workspace-desc">
                Susun ulang halaman, putar orientasi, sisipkan halaman kosong, lalu
                tambahkan teks, sorotan, dan tanda tangan sebelum mengekspor PDF baru.
              </p>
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
            Buka Berkas PDF
          </button>
          <button
            type="button"
            className="chip-btn"
            onClick={() => void handleCreateSample()}
            disabled={isLoadingDoc || isExporting}
          >
            Buat PDF Contoh Nyata
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="status-banner status-banner--error" role="alert">
          {errorMessage}
        </div>
      )}

      {isLoadingDoc && (
        <GeneralLoader
          variant="panel"
          title="Merender Halaman PDF"
          subtitle="Menyiapkan pratinjau halaman dan struktur dokumen untuk penyuntingan..."
          motionPaused={motionPaused}
        />
      )}

      {!isLoadingDoc && !sourceBytes && (
        <div className="surface-pane stage-pane">
          <div className="dropzone">
            <div className="dropzone-info">
              <span className="dropzone-title">Belum Ada PDF di Editor</span>
              <span className="dropzone-hint">
                Muat berkas PDF dari perangkat Anda atau buat dokumen contoh tiga
                halaman untuk langsung mencoba seluruh alat editor.
              </span>
            </div>
            <div className="dropzone-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                Pilih Berkas PDF
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleCreateSample()}
              >
                Buat PDF Contoh Nyata
              </button>
            </div>
          </div>
        </div>
      )}

      {!isLoadingDoc && sourceBytes && selectedPage && (
        <div className="editor-grid">
          <aside className="surface-pane page-rail" aria-label="Daftar halaman PDF">
            <div className="rail-header">
              <span className="control-label">Halaman ({pages.length})</span>
              <button
                type="button"
                className="chip-btn"
                onClick={handleAddBlankPage}
              >
                + Kosong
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
                          alt={`Pratinjau ${page.label}`}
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
                        Rotasi {page.rotation}&deg;
                      </span>
                    </div>
                  </button>

                  <div className="page-thumb-actions">
                    <button
                      type="button"
                      className="mini-action-btn"
                      title="Putar 90 derajat"
                      aria-label={`Putar halaman ${index + 1}`}
                      onClick={() => handleRotatePage(page.id)}
                    >
                      &#8635;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      title="Geser ke atas"
                      aria-label={`Geser halaman ${index + 1} ke atas`}
                      disabled={index === 0}
                      onClick={() => handleMovePage(index, -1)}
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      title="Geser ke bawah"
                      aria-label={`Geser halaman ${index + 1} ke bawah`}
                      disabled={index === pages.length - 1}
                      onClick={() => handleMovePage(index, 1)}
                    >
                      &darr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      title="Hapus halaman"
                      aria-label={`Hapus halaman ${index + 1}`}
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
              <div className="tool-group" role="group" aria-label="Alat anotasi">
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'select'}
                  onClick={() => setTool('select')}
                >
                  Pilih
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'text'}
                  onClick={() => setTool('text')}
                >
                  Tambah Teks
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'highlight'}
                  onClick={() => setTool('highlight')}
                >
                  Sorot
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={tool === 'signature'}
                  onClick={() => setTool('signature')}
                >
                  Tanda Tangan
                </button>
              </div>

              <div className="tool-group">
                <button
                  type="button"
                  className="mini-action-btn"
                  aria-label="Perkecil kanvas"
                  onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
                >
                  &minus;
                </button>
                <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="mini-action-btn"
                  aria-label="Perbesar kanvas"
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
                  Urungkan
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  disabled={currentPageAnnotations.length === 0}
                  onClick={handleClearPageAnnotations}
                >
                  Bersihkan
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
                      alt={`Kanvas ${selectedPage.label}`}
                      className="pdf-page-canvas-img"
                    />
                  ) : isPreviewLoading ? (
                    <div className="pdf-blank-placeholder">
                      <GeneralLoader
                        variant="inline"
                        title="Merender Pratinjau"
                        subtitle="Menyiapkan kanvas halaman..."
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
                    <span>Halaman Kosong A4</span>
                    <span>Klik dengan alat Teks, Sorot, atau Tanda Tangan</span>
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
                            aria-label="Teks anotasi"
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
                            aria-label="Sorotan"
                          />
                        )}
                        {ann.type === 'signature' && (
                          <div
                            className={`annotation-signature annotation-color--${ann.color ?? 'navy'}`}
                          >
                            {ann.text || 'LokiDocument'}
                          </div>
                        )}
                        <button
                          type="button"
                          className="annotation-remove-btn"
                          title="Hapus anotasi"
                          aria-label="Hapus anotasi"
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

          <aside className="surface-pane inspector-pane" aria-label="Inspektor alat">
            <div className="control-group">
              <span className="control-label">Dokumen Aktif</span>
              <span className="active-file-name" title={fileName}>
                {fileName}
              </span>
              <span className="active-file-specs">
                {pages.length} halaman | {annotations.length} anotasi
              </span>
            </div>

            <hr className="control-divider" />

            {tool === 'text' && (
              <div className="control-group">
                <label className="control-label" htmlFor="editor-draft-text">
                  Teks Catatan Baru
                </label>
                <input
                  id="editor-draft-text"
                  type="text"
                  className="text-input"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                />
                <label className="control-label" htmlFor="editor-font-size">
                  Ukuran Huruf ({draftFontSize} pt)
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
                <span className="control-label">Warna Tinta Teks</span>
                <div className="swatch-grid" role="group" aria-label="Warna tinta teks">
                  {INK_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      className="swatch-btn"
                      aria-pressed={draftTextColor === sw.id}
                      onClick={() => setDraftTextColor(sw.id)}
                    >
                      <span className={`swatch-dot swatch-dot--${sw.id}`} aria-hidden="true" />
                      <span>{sw.label}</span>
                    </button>
                  ))}
                </div>
                <p className="control-help">
                  Klik area mana saja pada halaman di kanvas untuk menempatkan catatan
                  teks.
                </p>
              </div>
            )}

            {tool === 'highlight' && (
              <div className="control-group">
                <span className="control-label">Warna Sorotan</span>
                <div className="swatch-grid" role="group" aria-label="Warna sorotan">
                  {HIGHLIGHT_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      className="swatch-btn"
                      aria-pressed={draftHighlightColor === sw.id}
                      onClick={() => setDraftHighlightColor(sw.id)}
                    >
                      <span className={`swatch-dot swatch-dot--${sw.id}`} aria-hidden="true" />
                      <span>{sw.label}</span>
                    </button>
                  ))}
                </div>
                <label className="control-label" htmlFor="editor-highlight-opacity">
                  Opasitas ({Math.round(draftHighlightOpacity * 100)}%)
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
                <p className="control-help">
                  Klik langsung pada baris teks di kanvas untuk menempelkan pita sorotan
                  transparan.
                </p>
              </div>
            )}

            {tool === 'signature' && (
              <div className="control-group">
                <label className="control-label" htmlFor="editor-signature-text">
                  Nama Tanda Tangan
                </label>
                <input
                  id="editor-signature-text"
                  type="text"
                  className="text-input"
                  value={draftSignature}
                  onChange={(e) => setDraftSignature(e.target.value)}
                />
                <span className="control-label">Warna Tinta Tanda Tangan</span>
                <div className="swatch-grid" role="group" aria-label="Warna tinta tanda tangan">
                  {INK_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      className="swatch-btn"
                      aria-pressed={draftSignatureColor === sw.id}
                      onClick={() => setDraftSignatureColor(sw.id)}
                    >
                      <span className={`swatch-dot swatch-dot--${sw.id}`} aria-hidden="true" />
                      <span>{sw.label}</span>
                    </button>
                  ))}
                </div>
                <p className="control-help">
                  Klik area halaman di kanvas untuk membubuhkan tanda tangan miring
                  beserta garis bawah.
                </p>
              </div>
            )}

            {tool === 'select' && (
              <div className="control-group">
                <span className="control-label">Mode Pilih &amp; Inspeksi</span>
                <p className="control-help">
                  Pilih alat Tambah Teks, Sorot, atau Tanda Tangan pada bilah atas
                  untuk memberi anotasi langsung ke halaman PDF.
                </p>
              </div>
            )}

            <hr className="control-divider" />

            {isExporting && (
              <GeneralLoader
                variant="inline"
                title="Mengekspor PDF"
                subtitle="Menyimpan halaman dan seluruh anotasi ke berkas baru..."
                motionPaused={motionPaused}
              />
            )}

            <button
              type="button"
              className="btn-primary"
              disabled={isExporting}
              onClick={() => void handleExportPdf()}
            >
              {isExporting ? 'Mengekspor PDF...' : 'Ekspor PDF'}
            </button>

            {exportedArtifact && exportUrl && (
              <div
                className="state-panel state-panel--complete"
                role="status"
                aria-live="polite"
              >
                <div className="state-heading-row">
                  <span className="control-label">PDF Siap Diunduh</span>
                  <span className="state-metric">
                    {formatBytes(exportedArtifact.sizeBytes)}
                  </span>
                </div>
                <span className="active-file-specs">
                  {exportedArtifact.fileName} ({exportedArtifact.pageCount} halaman)
                </span>
                <a
                  href={exportUrl}
                  download={exportedArtifact.fileName}
                  className="btn-primary download-link"
                >
                  Unduh Hasil Suntingan
                </a>
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
};
