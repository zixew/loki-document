import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnnotationColor,
  HighlightColor,
  PdfAnnotation,
  PdfAnnotationType,
  PdfEditableImageItem,
  PdfEditableTextItem,
  PdfFontFamily,
  PdfPageItem,
} from '@/domain/entities/Document';
import { screenToPageNormalized } from '@/application/services/CoordinateMapper';
import { DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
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

type EditorTool = 'select' | 'edit-text' | PdfAnnotationType;

const INK_SWATCHES: readonly { id: AnnotationColor; hex: string }[] = [
  { id: 'ink', hex: '#141417' },
  { id: 'vermilion', hex: '#C83B2B' },
  { id: 'navy', hex: '#1E467A' },
  { id: 'forest', hex: '#1A6B4A' },
];

const HIGHLIGHT_SWATCHES: readonly { id: HighlightColor; css: string }[] = [
  { id: 'amber', css: 'rgba(255, 224, 92, 0.55)' },
  { id: 'mint', css: 'rgba(130, 232, 184, 0.55)' },
  { id: 'sky', css: 'rgba(138, 206, 255, 0.55)' },
  { id: 'rose', css: 'rgba(255, 168, 196, 0.55)' },
];

const FONT_CSS_MAP: Record<PdfFontFamily, string> = {
  helvetica: 'system-ui, -apple-system, Helvetica, Arial, sans-serif',
  times: 'Georgia, "Times New Roman", serif',
  courier: '"JetBrains Mono", "Courier New", monospace',
};

const DRAG_CREATE_TOOLS = new Set<EditorTool>([
  'highlight',
  'underline',
  'strikethrough',
  'rect',
  'ellipse',
  'line',
  'arrow',
  'whiteout',
  'draw',
]);

function resolveInkHex(color?: AnnotationColor, colorHex?: string): string {
  if (colorHex) return colorHex;
  const found = INK_SWATCHES.find((s) => s.id === color);
  return found?.hex ?? '#141417';
}

function resolveHighlightRgba(hc?: HighlightColor, opacity = 0.42): string {
  const a = Math.max(0.15, Math.min(0.85, opacity));
  if (hc === 'mint') return `rgba(130, 232, 184, ${a})`;
  if (hc === 'sky') return `rgba(138, 206, 255, ${a})`;
  if (hc === 'rose') return `rgba(255, 168, 196, ${a})`;
  return `rgba(255, 224, 92, ${a})`;
}

interface DragCreateState {
  tool: EditorTool;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  points: Array<{ x: number; y: number }>;
}

interface MoveOrResizeState {
  mode: 'move' | 'resize';
  annId: string;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origX2: number;
  origY2: number;
  snapshot: PdfAnnotation[];
}

export const PdfEditorWorkspace: React.FC<PdfEditorWorkspaceProps> = ({
  motionPaused = false,
  onBackHome,
  onNavigate,
}) => {
  const { t } = useI18n();
  const te = t.editor;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigDrawingRef = useRef(false);
  const isMountedRef = useRef(true);
  const loadRequestIdRef = useRef(0);
  const exportRequestIdRef = useRef(0);

  const [fileName, setFileName] = useState<string>('');
  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [activePreviewUrl, setActivePreviewUrl] = useState<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [editableTextItems, setEditableTextItems] = useState<PdfEditableTextItem[]>([]);
  const [editableImageItems, setEditableImageItems] = useState<PdfEditableImageItem[]>([]);

  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [undoStack, setUndoStack] = useState<PdfAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<PdfAnnotation[][]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [editingAnnotationId, setEditingAnnotationId] = useState<string | null>(null);

  const [tool, setTool] = useState<EditorTool>('select');
  const [zoom, setZoom] = useState<number>(1);
  const [draftText, setDraftText] = useState<string>(() => te.defaultDraftText);
  const [draftFontSize, setDraftFontSize] = useState<number>(13);
  const [draftFontFamily, setDraftFontFamily] = useState<PdfFontFamily>('helvetica');
  const [draftBold, setDraftBold] = useState<boolean>(false);
  const [draftItalic, setDraftItalic] = useState<boolean>(false);
  const [draftTextColor, setDraftTextColor] = useState<AnnotationColor>('ink');
  const [draftStrokeWidth, setDraftStrokeWidth] = useState<number>(2);
  const [draftCoverHex, setDraftCoverHex] = useState<string>('#FFFFFF');
  const [draftHighlightColor, setDraftHighlightColor] = useState<HighlightColor>('amber');
  const [draftHighlightOpacity, setDraftHighlightOpacity] = useState<number>(0.42);
  const [draftNoteText, setDraftNoteText] = useState<string>('');
  const [draftImageDataUrl, setDraftImageDataUrl] = useState<string>('');
  const [draftSignatureTab, setDraftSignatureTab] = useState<'draw' | 'type'>('draw');
  const [draftSignature, setDraftSignature] = useState<string>('');
  const [draftSignatureColor, setDraftSignatureColor] = useState<AnnotationColor>('navy');
  const [drawnSignatureUrl, setDrawnSignatureUrl] = useState<string>('');

  const [dragCreate, setDragCreate] = useState<DragCreateState | null>(null);
  const moveResizeRef = useRef<MoveOrResizeState | null>(null);

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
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
    setEditableTextItems([]);
    setEditableImageItems([]);
    setAnnotations([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedAnnotationId(null);
    setEditingAnnotationId(null);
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

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedAnnotationId) ?? null,
    [annotations, selectedAnnotationId]
  );

  const pageAnnotations = useMemo(
    () =>
      selectedPage
        ? annotations.filter((a) => a.pageId === selectedPage.id)
        : [],
    [annotations, selectedPage]
  );

  const commitAnnotations = useCallback((next: PdfAnnotation[]) => {
    setAnnotations((prev) => {
      setUndoStack((hist) => [...hist.slice(-39), prev]);
      setRedoStack([]);
      return next;
    });
    clearExportOutput();
  }, [clearExportOutput]);

  const updateAnnotationInPlace = useCallback(
    (id: string, patch: Partial<PdfAnnotation>, pushUndo = false) => {
      setAnnotations((prev) => {
        if (pushUndo) {
          setUndoStack((hist) => [...hist.slice(-39), prev]);
          setRedoStack([]);
        }
        return prev.map((a) => (a.id === id ? { ...a, ...patch } : a));
      });
      clearExportOutput();
    },
    [clearExportOutput]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((hist) => {
      if (hist.length === 0) return hist;
      const previous = hist[hist.length - 1];
      setAnnotations((current) => {
        setRedoStack((r) => [...r.slice(-39), current]);
        return previous;
      });
      clearExportOutput();
      return hist.slice(0, -1);
    });
  }, [clearExportOutput]);

  const handleRedo = useCallback(() => {
    setRedoStack((hist) => {
      if (hist.length === 0) return hist;
      const next = hist[hist.length - 1];
      setAnnotations((current) => {
        setUndoStack((u) => [...u.slice(-39), current]);
        return next;
      });
      clearExportOutput();
      return hist.slice(0, -1);
    });
  }, [clearExportOutput]);

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      const target = annotations.find((a) => a.id === id);
      if (target && target.type === 'text-edit' && target.originalRect && (target.text ?? '').trim().length > 0) {
        // Erasing an edited existing PDF text permanently whiteouts the original text instead of restoring it
        const erasedCover: PdfAnnotation = {
          id: `ann-erase-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          pageId: target.pageId,
          type: 'whiteout',
          x: target.originalRect.x,
          y: target.originalRect.y,
          width: target.originalRect.width,
          height: target.originalRect.height,
          coverColorHex: target.coverColorHex ?? '#FFFFFF',
          opacity: 1,
        };
        commitAnnotations(
          annotations.map((a) => (a.id === id ? erasedCover : a))
        );
      } else {
        commitAnnotations(annotations.filter((a) => a.id !== id));
      }
      if (selectedAnnotationId === id) {
        setSelectedAnnotationId(null);
      }
      if (editingAnnotationId === id) {
        setEditingAnnotationId(null);
      }
    },
    [annotations, commitAnnotations, editingAnnotationId, selectedAnnotationId]
  );

  const handleDuplicateAnnotation = useCallback(
    (id: string) => {
      const target = annotations.find((a) => a.id === id);
      if (!target) return;
      const copy: PdfAnnotation = {
        ...target,
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: Math.min(0.92, target.x + 0.025),
        y: Math.min(0.92, target.y + 0.025),
        ...(target.x2 !== undefined ? { x2: Math.min(0.95, target.x2 + 0.025) } : {}),
        ...(target.y2 !== undefined ? { y2: Math.min(0.95, target.y2 + 0.025) } : {}),
        ...(target.points
          ? {
              points: target.points.map((pt) => ({
                x: Math.min(0.98, pt.x + 0.025),
                y: Math.min(0.98, pt.y + 0.025),
              })),
            }
          : {}),
      };
      commitAnnotations([...annotations, copy]);
      setSelectedAnnotationId(copy.id);
    },
    [annotations, commitAnnotations]
  );

  useEffect(() => {
    let cancelled = false;

    const loadPreviewAndText = async () => {
      if (!sourceBytes || !selectedPage) {
        setActivePreviewUrl(null);
        setEditableTextItems([]);
        setEditableImageItems([]);
        return;
      }
      if (selectedPage.sourcePageIndex === null) {
        setActivePreviewUrl(null);
        setEditableTextItems([]);
        setEditableImageItems([]);
        return;
      }

      setIsPreviewLoading(true);
      try {
        const [url, elements] = await Promise.all([
          container.editPdfUseCase.renderPagePreview(
            sourceBytes,
            selectedPage.sourcePageIndex,
            960
          ),
          container.editPdfUseCase.extractPageEditableElements(
            sourceBytes,
            selectedPage.sourcePageIndex
          ),
        ]);
        if (!cancelled) {
          setActivePreviewUrl(url);
          setEditableTextItems(elements.textItems);
          setEditableImageItems(elements.imageItems);
        }
      } catch {
        if (!cancelled) {
          setActivePreviewUrl(selectedPage.thumbnailDataUrl);
          setEditableTextItems([]);
          setEditableImageItems([]);
        }
      } finally {
        if (!cancelled) {
          setIsPreviewLoading(false);
        }
      }
    };

    void loadPreviewAndText();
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

  // Keyboard shortcuts (Adobe PDF style)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (!isTyping) {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
        }
        return;
      }

      if (e.key === 'Escape') {
        setSelectedAnnotationId(null);
        setEditingAnnotationId(null);
        setTool('select');
        return;
      }

      if (isTyping || !sourceBytes) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        handleDeleteAnnotation(selectedAnnotationId);
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'v') setTool('select');
      else if (lower === 'e') setTool('edit-text');
      else if (lower === 't') setTool('text');
      else if (lower === 'h') setTool('highlight');
      else if (lower === 'd') setTool('draw');
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteAnnotation, handleRedo, handleUndo, selectedAnnotationId, sourceBytes]);

  const loadPdfBytes = async (name: string, bytes: Uint8Array) => {
    const reqId = ++loadRequestIdRef.current;
    setIsLoadingDoc(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearExportOutput();

    try {
      const loaded = await container.editPdfUseCase.loadDocument(name, bytes);
      if (!isMountedRef.current || reqId !== loadRequestIdRef.current) return;
      setFileName(loaded.fileName);
      setSourceBytes(loaded.sourceBytes);
      setPages(loaded.pages);
      setSelectedPageId(loaded.pages[0]?.id ?? null);
      setAnnotations([]);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedAnnotationId(null);
      setEditingAnnotationId(null);
      setTool('select');
    } catch (err) {
      if (!isMountedRef.current || reqId !== loadRequestIdRef.current) return;
      setErrorMessage(
        err instanceof DomainError ? err.message : te.loadFailed
      );
    } finally {
      if (isMountedRef.current && reqId === loadRequestIdRef.current) {
        setIsLoadingDoc(false);
      }
    }
  };

  const handleOpenPdf = async (file: File) => {
    try {
      const input = await readFileToDocumentInput(file);
      await loadPdfBytes(input.name, input.bytes);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t.common.readFileFailed
      );
    }
  };

  const handlePickStampImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraftImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Page Organizer actions
  const handleRotatePage = (pageId: string, deltaDeg: 90 | -90) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId ? { ...p, rotation: (((p.rotation + deltaDeg) % 360) + 360) % 360 } : p
      )
    );
    clearExportOutput();
  };

  const handleMovePage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    clearExportOutput();
  };

  const handleDuplicatePage = (index: number) => {
    const src = pages[index];
    if (!src) return;
    const copyId = `page-copy-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const copy: PdfPageItem = {
      ...src,
      id: copyId,
      label: `${src.label} (2)`,
    };
    setPages((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return next;
    });
    setSelectedPageId(copyId);
    clearExportOutput();
  };

  const handleDeletePage = (pageId: string) => {
    if (pages.length <= 1) return;
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== pageId);
      if (selectedPageId === pageId) {
        setSelectedPageId(next[0]?.id ?? null);
      }
      return next;
    });
    setAnnotations((prev) => prev.filter((a) => a.pageId !== pageId));
    setUndoStack((hist) =>
      hist.map((snapshot) => snapshot.filter((a) => a.pageId !== pageId))
    );
    setRedoStack((hist) =>
      hist.map((snapshot) => snapshot.filter((a) => a.pageId !== pageId))
    );
    clearExportOutput();
  };

  const handleAddBlankPage = () => {
    const blankId = `page-blank-${Date.now()}`;
    const newPage: PdfPageItem = {
      id: blankId,
      sourcePageIndex: null,
      rotation: 0,
      thumbnailDataUrl: null,
      label: te.blankPageLabel,
    };
    setPages((prev) => [...prev, newPage]);
    setSelectedPageId(blankId);
    clearExportOutput();
  };

  const handleClearPageAnnotations = () => {
    if (!selectedPage) return;
    commitAnnotations(annotations.filter((a) => a.pageId !== selectedPage.id));
    setSelectedAnnotationId(null);
    setEditingAnnotationId(null);
  };

  // Start editing an existing PDF text block inline (Adobe Edit PDF behavior)
  const handleStartEditExistingText = (item: PdfEditableTextItem) => {
    if (!selectedPage) return;
    const existing = pageAnnotations.find(
      (a) =>
        a.type === 'text-edit' &&
        a.originalRect &&
        Math.abs(a.originalRect.x - item.x) < 0.01 &&
        Math.abs(a.originalRect.y - item.y) < 0.02
    );
    if (existing) {
      setSelectedAnnotationId(existing.id);
      setEditingAnnotationId(existing.id);
      return;
    }

    const padX = 0.005;
    const padY = Math.max(0.006, item.height * 0.35);
    const coverX = Math.max(0, item.x - padX);
    const coverY = Math.max(0, item.y - padY);
    const coverH = Math.min(0.32, item.height + padY * 2.2);
    const origCoverW = Math.min(0.99 - coverX, item.width + padX * 3);
    const boxW = Math.min(0.98 - coverX, Math.max(origCoverW + 0.06, 0.24));

    const newEdit: PdfAnnotation = {
      id: `ann-edit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      pageId: selectedPage.id,
      type: 'text-edit',
      x: coverX,
      y: coverY,
      width: boxW,
      height: coverH,
      originalRect: {
        x: coverX,
        y: coverY,
        width: origCoverW,
        height: coverH,
      },
      coverColorHex: '#FFFFFF',
      text: item.text,
      fontSize: item.fontSize,
      fontFamily: item.fontFamily,
      isBold: item.isBold,
      isItalic: item.isItalic,
      color: 'ink',
      opacity: 1,
    };
    commitAnnotations([...annotations, newEdit]);
    setSelectedAnnotationId(newEdit.id);
    setEditingAnnotationId(newEdit.id);
  };

  // Permanently erase an existing PDF text block or embedded image
  const handleEraseExistingElement = (rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => {
    if (!selectedPage) return;
    const padX = 0.005;
    const padY = Math.max(0.005, rect.height * 0.28);
    const coverX = Math.max(0, rect.x - padX);
    const coverY = Math.max(0, rect.y - padY);
    const coverW = Math.min(0.99 - coverX, rect.width + padX * 2.5);
    const coverH = Math.min(0.99 - coverY, rect.height + padY * 2.2);

    const eraseAnn: PdfAnnotation = {
      id: `ann-erase-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      pageId: selectedPage.id,
      type: 'whiteout',
      x: coverX,
      y: coverY,
      width: coverW,
      height: coverH,
      coverColorHex: '#FFFFFF',
      opacity: 1,
    };
    commitAnnotations([...annotations, eraseAnn]);
    setSelectedAnnotationId(eraseAnn.id);
  };

  // Lift an existing PDF embedded image so it can be moved, resized, or deleted
  const handleLiftExistingImage = (img: PdfEditableImageItem) => {
    if (!selectedPage) return;
    const stamp = Date.now();
    const coverAnn: PdfAnnotation = {
      id: `ann-imgcover-${stamp}-${Math.random().toString(36).slice(2, 5)}`,
      pageId: selectedPage.id,
      type: 'whiteout',
      x: Math.max(0, img.x - 0.003),
      y: Math.max(0, img.y - 0.003),
      width: Math.min(0.99 - img.x, img.width + 0.006),
      height: Math.min(0.99 - img.y, img.height + 0.006),
      coverColorHex: '#FFFFFF',
      opacity: 1,
    };
    const liftedImg: PdfAnnotation = {
      id: `ann-imglift-${stamp}-${Math.random().toString(36).slice(2, 5)}`,
      pageId: selectedPage.id,
      type: 'image',
      x: img.x,
      y: img.y,
      width: img.width,
      height: img.height,
      imageDataUrl: img.imageDataUrl,
      opacity: 1,
    };
    commitAnnotations([...annotations, coverAnn, liftedImg]);
    setSelectedAnnotationId(liftedImg.id);
    setTool('select');
  };

  // Normalized canvas coordinate helper
  const getNormalizedPoint = (clientX: number, clientY: number) => {
    if (!canvasRef.current || !selectedPage) return null;
    const rect = canvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = (clientX - rect.left) / rect.width;
    const sy = (clientY - rect.top) / rect.height;
    return screenToPageNormalized(sx, sy, selectedPage.rotation);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!selectedPage || e.button !== 0) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'select' || tool === 'edit-text') {
      setSelectedAnnotationId(null);
      setEditingAnnotationId(null);
      return;
    }

    if (DRAG_CREATE_TOOLS.has(tool)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragCreate({
        tool,
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
        points: [{ x: pt.x, y: pt.y }],
      });
      return;
    }

    // Prevent browser from blurring the newly mounted inline <textarea> on pointerup
    e.preventDefault();

    // Single-click placement tools: text, note, image, signature
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let created: PdfAnnotation | null = null;

    if (tool === 'text') {
      created = {
        id,
        pageId: selectedPage.id,
        type: 'text',
        x: pt.x,
        y: pt.y,
        width: 0.28,
        height: 0.04,
        text: draftText.trim() || te.defaultDraftText,
        fontSize: draftFontSize,
        fontFamily: draftFontFamily,
        isBold: draftBold,
        isItalic: draftItalic,
        color: draftTextColor,
        opacity: 1,
      };
    } else if (tool === 'note') {
      created = {
        id,
        pageId: selectedPage.id,
        type: 'note',
        x: pt.x,
        y: pt.y,
        width: 0.24,
        height: 0.09,
        text: draftNoteText.trim() || te.notePlaceholder,
        opacity: 0.96,
      };
    } else if (tool === 'image') {
      if (!draftImageDataUrl) {
        imageInputRef.current?.click();
        return;
      }
      created = {
        id,
        pageId: selectedPage.id,
        type: 'image',
        x: pt.x,
        y: pt.y,
        width: 0.26,
        height: 0.16,
        imageDataUrl: draftImageDataUrl,
        opacity: 1,
      };
    } else if (tool === 'signature') {
      if (draftSignatureTab === 'draw' && drawnSignatureUrl) {
        created = {
          id,
          pageId: selectedPage.id,
          type: 'signature',
          x: pt.x,
          y: pt.y,
          width: 0.24,
          height: 0.09,
          imageDataUrl: drawnSignatureUrl,
          opacity: 1,
        };
      } else {
        created = {
          id,
          pageId: selectedPage.id,
          type: 'signature',
          x: pt.x,
          y: pt.y,
          width: 0.24,
          height: 0.05,
          text: draftSignature.trim() || 'LokiDocument',
          fontSize: 22,
          color: draftSignatureColor,
          opacity: 1,
        };
      }
    }

    if (created) {
      commitAnnotations([...annotations, created]);
      setSelectedAnnotationId(created.id);
      if (created.type === 'text' || created.type === 'note') {
        setEditingAnnotationId(created.id);
      }
      setTool('select');
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (moveResizeRef.current) {
      const mr = moveResizeRef.current;
      const dx = pt.x - mr.startX;
      const dy = pt.y - mr.startY;
      if (mr.mode === 'move') {
        updateAnnotationInPlace(mr.annId, {
          x: Math.max(0, Math.min(0.95, mr.origX + dx)),
          y: Math.max(0, Math.min(0.95, mr.origY + dy)),
          ...(mr.origX2 !== -1
            ? {
                x2: Math.max(0, Math.min(0.98, mr.origX2 + dx)),
                y2: Math.max(0, Math.min(0.98, mr.origY2 + dy)),
              }
            : {}),
        });
      } else {
        if (mr.origX2 !== -1) {
          updateAnnotationInPlace(mr.annId, {
            x2: Math.max(0.01, Math.min(0.99, pt.x)),
            y2: Math.max(0.01, Math.min(0.99, pt.y)),
          });
        } else {
          updateAnnotationInPlace(mr.annId, {
            width: Math.max(0.03, Math.min(1 - mr.origX, mr.origW + dx)),
            height: Math.max(0.018, Math.min(1 - mr.origY, mr.origH + dy)),
          });
        }
      }
      return;
    }

    if (dragCreate) {
      setDragCreate((prev) =>
        prev
          ? {
              ...prev,
              curX: pt.x,
              curY: pt.y,
              points:
                prev.tool === 'draw' ? [...prev.points, { x: pt.x, y: pt.y }] : prev.points,
            }
          : null
      );
    }
  };

  const handleCanvasPointerUp = () => {
    if (moveResizeRef.current) {
      const snap = moveResizeRef.current.snapshot;
      setUndoStack((hist) => [...hist.slice(-39), snap]);
      setRedoStack([]);
      moveResizeRef.current = null;
      return;
    }

    if (dragCreate && selectedPage) {
      const dc = dragCreate;
      setDragCreate(null);

      const minX = Math.min(dc.startX, dc.curX);
      const minY = Math.min(dc.startY, dc.curY);
      const w = Math.abs(dc.curX - dc.startX);
      const h = Math.abs(dc.curY - dc.startY);
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let created: PdfAnnotation | null = null;

      if (dc.tool === 'draw') {
        if (dc.points.length >= 2) {
          const xs = dc.points.map((p) => p.x);
          const ys = dc.points.map((p) => p.y);
          created = {
            id,
            pageId: selectedPage.id,
            type: 'draw',
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(0.02, Math.max(...xs) - Math.min(...xs)),
            height: Math.max(0.02, Math.max(...ys) - Math.min(...ys)),
            points: dc.points,
            color: draftTextColor,
            strokeWidth: draftStrokeWidth,
            opacity: 1,
          };
        }
      } else if (dc.tool === 'line' || dc.tool === 'arrow') {
        if (Math.hypot(w, h) >= 0.015) {
          created = {
            id,
            pageId: selectedPage.id,
            type: dc.tool,
            x: dc.startX,
            y: dc.startY,
            x2: dc.curX,
            y2: dc.curY,
            color: draftTextColor,
            strokeWidth: draftStrokeWidth,
            opacity: 1,
          };
        }
      } else if (dc.tool === 'highlight') {
        created = {
          id,
          pageId: selectedPage.id,
          type: 'highlight',
          x: w < 0.015 ? dc.startX : minX,
          y: h < 0.01 ? dc.startY : minY,
          width: Math.max(0.18, w),
          height: Math.max(0.024, h),
          highlightColor: draftHighlightColor,
          opacity: draftHighlightOpacity,
        };
      } else if (dc.tool === 'underline' || dc.tool === 'strikethrough') {
        created = {
          id,
          pageId: selectedPage.id,
          type: dc.tool,
          x: w < 0.015 ? dc.startX : minX,
          y: h < 0.01 ? dc.startY : minY,
          width: Math.max(0.16, w),
          height: Math.max(0.02, h),
          color: draftTextColor,
          strokeWidth: draftStrokeWidth,
          opacity: 1,
        };
      } else if (dc.tool === 'rect' || dc.tool === 'ellipse') {
        created = {
          id,
          pageId: selectedPage.id,
          type: dc.tool,
          x: minX,
          y: minY,
          width: Math.max(0.08, w),
          height: Math.max(0.05, h),
          color: draftTextColor,
          strokeWidth: draftStrokeWidth,
          opacity: 1,
        };
      } else if (dc.tool === 'whiteout') {
        created = {
          id,
          pageId: selectedPage.id,
          type: 'whiteout',
          x: minX,
          y: minY,
          width: Math.max(0.08, w),
          height: Math.max(0.025, h),
          coverColorHex: draftCoverHex,
          opacity: 1,
        };
      }

      if (created) {
        commitAnnotations([...annotations, created]);
        setSelectedAnnotationId(created.id);
      }
    }
  };

  const startMoveOrResize = (
    e: React.PointerEvent,
    ann: PdfAnnotation,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;
    if (canvasRef.current && typeof canvasRef.current.setPointerCapture === 'function') {
      try {
        canvasRef.current.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic events
      }
    }
    setSelectedAnnotationId(ann.id);
    moveResizeRef.current = {
      mode,
      annId: ann.id,
      startX: pt.x,
      startY: pt.y,
      origX: ann.x,
      origY: ann.y,
      origW: ann.width ?? 0.22,
      origH: ann.height ?? 0.04,
      origX2: ann.x2 !== undefined ? ann.x2 : -1,
      origY2: ann.y2 !== undefined ? ann.y2 : -1,
      snapshot: annotations,
    };
  };

  // Signature Draw Pad handlers
  const handleSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    sigDrawingRef.current = true;
    ctx.strokeStyle = resolveInkHex(draftSignatureColor);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handleSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sigDrawingRef.current) return;
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const handleSigPointerUp = () => {
    if (!sigDrawingRef.current) return;
    sigDrawingRef.current = false;
    const canvas = sigCanvasRef.current;
    if (canvas) {
      setDrawnSignatureUrl(canvas.toDataURL('image/png'));
    }
  };

  const handleClearSigPad = () => {
    const canvas = sigCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setDrawnSignatureUrl('');
  };

  const handleExport = async () => {
    if (!sourceBytes || pages.length === 0) return;
    const reqId = ++exportRequestIdRef.current;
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
      if (!isMountedRef.current || reqId !== exportRequestIdRef.current) return;
      setExportedArtifact(artifact);
    } catch (err) {
      if (!isMountedRef.current || reqId !== exportRequestIdRef.current) return;
      setErrorMessage(
        err instanceof DomainError ? err.message : te.exportFailed
      );
    } finally {
      if (isMountedRef.current && reqId === exportRequestIdRef.current) {
        setIsExporting(false);
      }
    }
  };

  const canvasCursorClass =
    tool === 'select'
      ? 'adobe-cursor-select'
      : tool === 'edit-text' || tool === 'text'
      ? 'adobe-cursor-text'
      : tool === 'image' || tool === 'signature' || tool === 'note'
      ? 'adobe-cursor-stamp'
      : 'adobe-cursor-crosshair';

  const toolButtons: Array<{ id: EditorTool; label: string; icon: React.ReactNode }> = [
    {
      id: 'select',
      label: te.toolSelect,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M4 2.5L14.5 9.5L9.5 10.6L7.5 15.5L4 2.5Z" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'edit-text',
      label: te.toolEditText,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 4.5H11M7 4.5V13.5M11.5 12.5L15 9L16.5 10.5L13 14H11.5V12.5Z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'text',
      label: te.toolText,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M3.5 4H14.5M9 4V14.5M6.5 14.5H11.5" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'highlight',
      label: te.toolHighlight,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M10.5 3L15 7.5L8 14.5H3.5V10L10.5 3Z" strokeLinejoin="round" />
          <path d="M3 16H15" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'underline',
      label: te.toolUnderline,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M5 3.5V8.5C5 10.7 6.8 12.5 9 12.5C11.2 12.5 13 10.7 13 8.5V3.5M3.5 15.5H14.5" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'strikethrough',
      label: te.toolStrikethrough,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M3 9H15M12 5.5C12 4.2 10.7 3.5 9 3.5C7.2 3.5 6 4.4 6 5.6M6 12.5C6 13.8 7.3 14.5 9 14.5C10.8 14.5 12 13.6 12 12.2" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'draw',
      label: te.toolDraw,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 14C5.5 9 8 12 10.5 7.5C12 5 14 4 15 4" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'rect',
      label: te.toolRect,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="4.5" width="12" height="9" rx="1.2" />
        </svg>
      ),
    },
    {
      id: 'ellipse',
      label: te.toolEllipse,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <ellipse cx="9" cy="9" rx="6" ry="4.5" />
        </svg>
      ),
    },
    {
      id: 'line',
      label: te.toolLine,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M3.5 14.5L14.5 3.5" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'arrow',
      label: te.toolArrow,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M3.5 14.5L14.5 3.5M8.5 3.5H14.5V9.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'whiteout',
      label: te.toolWhiteout,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 13.5L8.5 8L13 12.5L10.5 15H4.5L3 13.5Z" fill="currentColor" fillOpacity="0.2" />
          <path d="M8.5 8L12 4.5L15.5 8L12 11.5" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'note',
      label: te.toolNote,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3.5 3.5H14.5V11L11 14.5H3.5V3.5Z" strokeLinejoin="round" />
          <path d="M11 14.5V11H14.5" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'image',
      label: te.toolImage,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="2.5" y="3.5" width="13" height="11" rx="1.5" />
          <circle cx="6.5" cy="7" r="1.2" fill="currentColor" />
          <path d="M3.5 13L7.5 9.5L10.5 12L12.5 10L15 12.5" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'signature',
      label: te.toolSignature,
      icon: (
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 13C5 7 7 7 7.5 11C8 14 10 8 11.5 10C12.5 11.3 13.5 11 15 10.5M3 15.5H15" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
  ];

  return (
    <section className="workspace-panel" aria-labelledby="editor-heading">
      {pages.length === 0 ? (
        <>
          <div className="tool-page-header">
            {onBackHome && (
              <button
                type="button"
                className="btn-ghost tool-page-back"
                onClick={onBackHome}
              >
                &larr; {t.common.backToHome}
              </button>
            )}
            <div className="tool-page-title-row">
              <div className="tool-icon-frame tool-icon-frame--editor tool-page-icon-frame">
                <ToolIcon id="editor" />
              </div>
              <div>
                <h1 id="editor-heading" className="workspace-title">
                  {te.heading}
                </h1>
                <p className="workspace-desc">{te.subtitle}</p>
              </div>
            </div>
          </div>

          <PrivacyNotice
            variant="local"
            onNavigate={onNavigate}
            className="workflow-privacy-notice"
          />
        </>
      ) : (
        <div className="adobe-top-bar">
          <div className="adobe-file-meta">
            {onBackHome && (
              <button
                type="button"
                className="btn-ghost tool-page-back"
                onClick={onBackHome}
              >
                &larr; {t.common.backToHome}
              </button>
            )}
            <h1 id="editor-heading" className="adobe-compact-title">
              {fileName}
            </h1>
            <span className="control-help">
              {fmt(te.docStats, { pages: pages.length, annotations: annotations.length })}
            </span>
          </div>
          <div className="adobe-top-actions">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              {te.openPdfButton}
            </button>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => void handleExport()}
              disabled={isExporting}
            >
              {isExporting ? te.exportingButton : te.exportButton}
            </button>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleOpenPdf(file);
          }
          e.target.value = '';
        }}
      />

      <input
        ref={imageInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,image/png,image/jpeg"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            handlePickStampImage(file);
          }
          e.target.value = '';
        }}
      />

      {errorMessage && (
        <div className="state-panel state-panel--error" role="alert">
          <p className="error-text">{errorMessage}</p>
        </div>
      )}

      {dataClearedNotice && pages.length === 0 && (
        <div className="state-panel" role="status" aria-live="polite">
          <p className="control-help">{t.privacy.dataClearedNotice}</p>
        </div>
      )}

      {isLoadingDoc && (
        <GeneralLoader
          title={te.loadingTitle}
          subtitle={te.loadingSubtitle}
          motionPaused={motionPaused}
        />
      )}

      {!isLoadingDoc && pages.length === 0 && (
        <div className="workflow-upload-stage surface-pane">
          <div className="workflow-upload-head">
            <div className="workflow-upload-pill">
              <ToolIcon id="editor" className="workflow-upload-icon" />
              <span>{te.heading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag="EDITOR PDF"
            title={te.emptyTitle}
            metaLeft={`0 ${t.common.pagesShort}`}
            metaRight=".PDF"
            captionLeft={t.common.dropOrPickFile}
            captionRight={t.common.localOnly}
            motionPaused={motionPaused}
            isDragOver={isDragOver}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) {
                void handleOpenPdf(file);
              }
            }}
          />

          <div
            className={`dropzone workflow-upload-dropzone${isDragOver ? ' is-dragover' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) {
                void handleOpenPdf(file);
              }
            }}
          >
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
            </div>
          </div>
        </div>
      )}

      {!isLoadingDoc && pages.length > 0 && (
        <>
          {/* Adobe-style Ribbon Toolbar */}
          <div className="adobe-ribbon" role="toolbar" aria-label={te.toolsAria}>
            <div className="adobe-ribbon-tools">
              {toolButtons.map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  className={`adobe-tool-btn ${tool === tb.id ? 'adobe-tool-btn--active' : ''}`}
                  aria-pressed={tool === tb.id}
                  title={tb.label}
                  onClick={() => {
                    setTool(tb.id);
                    if (tb.id !== 'select') {
                      setSelectedAnnotationId(null);
                      setEditingAnnotationId(null);
                    }
                  }}
                >
                  {tb.icon}
                  <span>{tb.label}</span>
                </button>
              ))}
            </div>
            <div className="adobe-ribbon-utils">
              <button
                type="button"
                className="btn-icon"
                aria-label={te.zoomOutAria}
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              >
                −
              </button>
              <span className="mono-badge">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="btn-icon"
                aria-label={te.zoomInAria}
                onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
              >
                +
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
              >
                {te.undoButton}
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
              >
                {te.redoButton}
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleClearPageAnnotations}
                disabled={pageAnnotations.length === 0}
              >
                {te.clearPageButton}
              </button>
            </div>
          </div>

          <div className="editor-grid adobe-editor-grid">
            {/* Left Page Organizer */}
            <aside className="editor-pages-panel" aria-label={te.pageListAria}>
              <div className="panel-header-row">
                <h3>{fmt(te.pagesHeader, { count: pages.length })}</h3>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={handleAddBlankPage}
                >
                  {te.addBlankButton}
                </button>
              </div>
              <ul className="page-thumb-list">
                {pages.map((page, index) => {
                  const isSelected = selectedPage?.id === page.id;
                  return (
                    <li
                      key={page.id}
                      className={`page-thumb-card ${isSelected ? 'page-thumb-card--active' : ''}`}
                    >
                      <button
                        type="button"
                        className="page-thumb-select"
                        onClick={() => {
                          setSelectedPageId(page.id);
                          setSelectedAnnotationId(null);
                          setEditingAnnotationId(null);
                        }}
                      >
                        <div className="page-thumb-frame">
                          {page.thumbnailDataUrl ? (
                            <img
                              src={page.thumbnailDataUrl}
                              alt={fmt(te.previewAlt, { label: page.label })}
                              style={{ transform: `rotate(${page.rotation}deg)` }}
                            />
                          ) : (
                            <div className="blank-page-placeholder">
                              {te.blankPageCanvasTitle}
                            </div>
                          )}
                        </div>
                        <div className="page-thumb-meta">
                          <strong>
                            {index + 1}. {page.label}
                          </strong>
                          {page.rotation !== 0 && (
                            <span className="meta-pill">
                              {fmt(te.rotationLabel, { deg: page.rotation })}
                            </span>
                          )}
                        </div>
                      </button>
                      <div className="page-thumb-actions">
                        <button
                          type="button"
                          className="btn-icon"
                          title={te.rotateLeftTitle}
                          aria-label={fmt(te.rotateLeftAria, { num: index + 1 })}
                          onClick={() => handleRotatePage(page.id, -90)}
                        >
                          ↺
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title={te.rotateTitle}
                          aria-label={fmt(te.rotateAria, { num: index + 1 })}
                          onClick={() => handleRotatePage(page.id, 90)}
                        >
                          ↻
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title={te.moveUpTitle}
                          aria-label={fmt(te.moveUpAria, { num: index + 1 })}
                          disabled={index === 0}
                          onClick={() => handleMovePage(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title={te.moveDownTitle}
                          aria-label={fmt(te.moveDownAria, { num: index + 1 })}
                          disabled={index === pages.length - 1}
                          onClick={() => handleMovePage(index, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title={te.duplicatePageTitle}
                          aria-label={fmt(te.duplicatePageAria, { num: index + 1 })}
                          onClick={() => handleDuplicatePage(index)}
                        >
                          ⧉
                        </button>
                        <button
                          type="button"
                          className="btn-icon btn-icon--danger"
                          title={te.deleteTitle}
                          aria-label={fmt(te.deleteAria, { num: index + 1 })}
                          disabled={pages.length <= 1}
                          onClick={() => handleDeletePage(page.id)}
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </aside>

            {/* Center Interactive Canvas */}
            <div className="editor-canvas-panel">
              <div className="editor-canvas-viewport">
                {isPreviewLoading && (
                  <GeneralLoader
                    variant="inline"
                    title={te.previewLoadingTitle}
                    subtitle={te.previewLoadingSubtitle}
                    motionPaused={motionPaused}
                  />
                )}
                {selectedPage && (
                  <div
                    ref={canvasRef}
                    className={`editor-page-canvas ${canvasCursorClass}`}
                    style={{
                      width: zoom <= 1 ? '100%' : `${Math.round(520 * zoom)}px`,
                      maxWidth: zoom <= 1 ? `${Math.round(520 * zoom)}px` : 'none',
                      transform:
                        selectedPage.rotation !== 0
                          ? `rotate(${selectedPage.rotation}deg)`
                          : undefined,
                    }}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                  >
                    {selectedPage.sourcePageIndex === null ? (
                      <div className="editor-blank-canvas">
                        <strong>{te.blankPageCanvasTitle}</strong>
                        <small>{te.blankPageCanvasHint}</small>
                      </div>
                    ) : activePreviewUrl ? (
                      <img
                        src={activePreviewUrl}
                        alt={fmt(te.canvasAlt, { label: selectedPage.label })}
                        className="editor-page-img"
                        draggable={false}
                      />
                    ) : (
                      <div className="editor-blank-canvas">
                        <span>{te.previewLoadingTitle}</span>
                      </div>
                    )}

                    {/* Editable Existing PDF Text Layer (Adobe Edit PDF: Edit inline OR Delete) */}
                    {(tool === 'edit-text' || tool === 'select') &&
                      editableTextItems.map((item) => {
                        const alreadyHandled = pageAnnotations.some((a) => {
                          if (a.type === 'text-edit' && a.originalRect) {
                            return (
                              Math.abs(a.originalRect.x - item.x) < 0.015 &&
                              Math.abs(a.originalRect.y - item.y) < 0.025
                            );
                          }
                          if (a.type === 'whiteout') {
                            const cx = item.x + item.width / 2;
                            const cy = item.y + item.height / 2;
                            return (
                              cx >= a.x &&
                              cx <= a.x + (a.width ?? 0) &&
                              cy >= a.y &&
                              cy <= a.y + (a.height ?? 0)
                            );
                          }
                          return false;
                        });
                        if (alreadyHandled) return null;
                        return (
                          <div
                            key={item.id}
                            className={`adobe-existing-text-box ${
                              tool === 'edit-text' ? 'adobe-existing-text-box--visible' : ''
                            }`}
                            style={{
                              left: `${Math.max(0, item.x - 0.004) * 100}%`,
                              top: `${Math.max(0, item.y - Math.max(0.004, item.height * 0.25)) * 100}%`,
                              width: `${Math.min(0.99 - item.x, item.width + 0.01) * 100}%`,
                              height: `${Math.min(0.3, item.height * 1.55) * 100}%`,
                            }}
                            title={item.text}
                            onPointerDown={(e) => {
                              if (tool === 'edit-text') {
                                e.preventDefault();
                                e.stopPropagation();
                                handleStartEditExistingText(item);
                              }
                            }}
                            onDoubleClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleStartEditExistingText(item);
                            }}
                          >
                            {tool === 'edit-text' && (
                              <button
                                type="button"
                                className="adobe-existing-del-btn"
                                title={te.deleteSelectedButton}
                                aria-label={te.removeAnnotationAria}
                                onPointerDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleEraseExistingElement(item);
                                }}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        );
                      })}

                    {/* Editable Existing PDF Image Layer (Move/Resize OR Delete existing PDF images) */}
                    {(tool === 'edit-text' || tool === 'select') &&
                      editableImageItems.map((img) => {
                        const alreadyCovered = pageAnnotations.some((a) => {
                          if (a.type !== 'whiteout') return false;
                          const cx = img.x + img.width / 2;
                          const cy = img.y + img.height / 2;
                          return (
                            cx >= a.x &&
                            cx <= a.x + (a.width ?? 0) &&
                            cy >= a.y &&
                            cy <= a.y + (a.height ?? 0)
                          );
                        });
                        if (alreadyCovered) return null;
                        return (
                          <div
                            key={img.id}
                            className={`adobe-existing-text-box adobe-existing-img-box ${
                              tool === 'edit-text' ? 'adobe-existing-text-box--visible' : ''
                            }`}
                            style={{
                              left: `${img.x * 100}%`,
                              top: `${img.y * 100}%`,
                              width: `${img.width * 100}%`,
                              height: `${img.height * 100}%`,
                            }}
                            onDoubleClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleLiftExistingImage(img);
                            }}
                          >
                            <button
                              type="button"
                              className="adobe-existing-del-btn"
                              title={te.deleteSelectedButton}
                              aria-label={te.removeAnnotationAria}
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleEraseExistingElement(img);
                              }}
                            >
                              ×
                            </button>
                          </div>
                        );
                      })}

                    {/* SVG Overlay for vector shapes, lines, arrows, freehand drawings & live drag preview */}
                    <svg
                      className="adobe-svg-layer"
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                    >
                      {pageAnnotations.map((ann) => {
                        const stroke = resolveInkHex(ann.color, ann.colorHex);
                        const sw = (ann.strokeWidth ?? 2) * 1.4;
                        if (ann.type === 'draw' && ann.points && ann.points.length >= 2) {
                          const d = ann.points
                            .map(
                              (p, i) =>
                                `${i === 0 ? 'M' : 'L'} ${(p.x * 1000).toFixed(1)} ${(
                                  p.y * 1000
                                ).toFixed(1)}`
                            )
                            .join(' ');
                          return (
                            <path
                              key={ann.id}
                              d={d}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={sw}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          );
                        }
                        if (ann.type === 'line' || ann.type === 'arrow') {
                          const x1 = ann.x * 1000;
                          const y1 = ann.y * 1000;
                          const x2 = (ann.x2 ?? ann.x + 0.2) * 1000;
                          const y2 = (ann.y2 ?? ann.y) * 1000;
                          const angle = Math.atan2(y2 - y1, x2 - x1);
                          const headLen = Math.max(14, sw * 5);
                          const wx1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
                          const wy1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
                          const wx2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
                          const wy2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
                          return (
                            <g key={ann.id}>
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={stroke}
                                strokeWidth={sw}
                                strokeLinecap="round"
                              />
                              {ann.type === 'arrow' && (
                                <path
                                  d={`M ${wx1} ${wy1} L ${x2} ${y2} L ${wx2} ${wy2}`}
                                  fill="none"
                                  stroke={stroke}
                                  strokeWidth={sw}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              )}
                            </g>
                          );
                        }
                        return null;
                      })}

                      {/* Live drag-create preview */}
                      {dragCreate && dragCreate.tool === 'draw' && dragCreate.points.length >= 2 && (
                        <path
                          d={dragCreate.points
                            .map(
                              (p, i) =>
                                `${i === 0 ? 'M' : 'L'} ${(p.x * 1000).toFixed(1)} ${(
                                  p.y * 1000
                                ).toFixed(1)}`
                            )
                            .join(' ')}
                          fill="none"
                          stroke={resolveInkHex(draftTextColor)}
                          strokeWidth={draftStrokeWidth * 1.4}
                          strokeLinecap="round"
                        />
                      )}
                      {dragCreate && (dragCreate.tool === 'line' || dragCreate.tool === 'arrow') && (
                        <line
                          x1={dragCreate.startX * 1000}
                          y1={dragCreate.startY * 1000}
                          x2={dragCreate.curX * 1000}
                          y2={dragCreate.curY * 1000}
                          stroke={resolveInkHex(draftTextColor)}
                          strokeWidth={draftStrokeWidth * 1.4}
                          strokeDasharray="6 4"
                        />
                      )}
                    </svg>

                    {/* Live rectangular drag-create preview */}
                    {dragCreate &&
                      dragCreate.tool !== 'draw' &&
                      dragCreate.tool !== 'line' &&
                      dragCreate.tool !== 'arrow' && (
                        <div
                          className="adobe-drag-preview"
                          style={{
                            left: `${Math.min(dragCreate.startX, dragCreate.curX) * 100}%`,
                            top: `${Math.min(dragCreate.startY, dragCreate.curY) * 100}%`,
                            width: `${Math.abs(dragCreate.curX - dragCreate.startX) * 100}%`,
                            height: `${Math.abs(dragCreate.curY - dragCreate.startY) * 100}%`,
                            borderRadius: dragCreate.tool === 'ellipse' ? '50%' : '2px',
                            backgroundColor:
                              dragCreate.tool === 'highlight'
                                ? resolveHighlightRgba(draftHighlightColor, draftHighlightOpacity)
                                : dragCreate.tool === 'whiteout'
                                ? draftCoverHex
                                : 'transparent',
                          }}
                        />
                      )}

                    {/* Interactive Annotations Layer */}
                    {pageAnnotations.map((ann) => {
                      const isSelected = ann.id === selectedAnnotationId;
                      const isEditing = ann.id === editingAnnotationId;
                      const inkHex = resolveInkHex(ann.color, ann.colorHex);
                      const fontCss = FONT_CSS_MAP[ann.fontFamily ?? 'helvetica'];
                      const renderedCanvasW = canvasRef.current?.clientWidth || 520 * zoom;
                      const scaledFontPx = Math.max(
                        8,
                        Math.round((ann.fontSize ?? 12) * (renderedCanvasW / 595))
                      );

                      const boxX =
                        ann.type === 'line' || ann.type === 'arrow'
                          ? Math.min(ann.x, ann.x2 ?? ann.x + 0.2)
                          : ann.x;
                      const boxY =
                        ann.type === 'line' || ann.type === 'arrow'
                          ? Math.min(ann.y, ann.y2 ?? ann.y)
                          : ann.y;
                      const boxW =
                        ann.type === 'line' || ann.type === 'arrow'
                          ? Math.max(0.03, Math.abs((ann.x2 ?? ann.x + 0.2) - ann.x))
                          : ann.width ?? 0.24;
                      const boxH =
                        ann.type === 'line' || ann.type === 'arrow'
                          ? Math.max(0.03, Math.abs((ann.y2 ?? ann.y) - ann.y))
                          : ann.height ?? 0.035;

                      return (
                        <div
                          key={ann.id}
                          className={`adobe-ann-item ${
                            isSelected ? 'adobe-ann-item--selected' : ''
                          }`}
                          style={{
                            left: `${boxX * 100}%`,
                            top: `${boxY * 100}%`,
                            width: `${boxW * 100}%`,
                            height:
                              ann.type === 'text' || ann.type === 'text-edit'
                                ? 'auto'
                                : `${boxH * 100}%`,
                            minHeight: `${boxH * 100}%`,
                          }}
                          onPointerDown={(e) => {
                            if (isEditing) {
                              e.stopPropagation();
                              return;
                            }
                            startMoveOrResize(e, ann, 'move');
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (
                              ann.type === 'text' ||
                              ann.type === 'text-edit' ||
                              ann.type === 'note'
                            ) {
                              setSelectedAnnotationId(ann.id);
                              setEditingAnnotationId(ann.id);
                            }
                          }}
                        >
                          {/* Text & Existing Text-Edit */}
                          {(ann.type === 'text' || ann.type === 'text-edit') && (
                            <div
                              className="adobe-ann-text-box"
                              style={{
                                backgroundColor:
                                  ann.type === 'text-edit'
                                    ? ann.coverColorHex ?? '#FFFFFF'
                                    : 'transparent',
                                color: inkHex,
                                fontFamily: fontCss,
                                fontSize: `${scaledFontPx}px`,
                                fontWeight: ann.isBold ? 700 : 400,
                                fontStyle: ann.isItalic ? 'italic' : 'normal',
                              }}
                            >
                              {isEditing ? (
                                <textarea
                                  autoFocus
                                  className="adobe-inline-textarea"
                                  value={ann.text ?? ''}
                                  aria-label={te.annotationTextAria}
                                  rows={Math.max(1, (ann.text ?? '').split('\n').length)}
                                  style={{
                                    color: inkHex,
                                    fontFamily: fontCss,
                                    fontSize: `${scaledFontPx}px`,
                                    fontWeight: ann.isBold ? 700 : 400,
                                    fontStyle: ann.isItalic ? 'italic' : 'normal',
                                  }}
                                  onChange={(e) =>
                                    updateAnnotationInPlace(ann.id, { text: e.target.value })
                                  }
                                  onBlur={() => setEditingAnnotationId(null)}
                                />
                              ) : (
                                <span className="adobe-ann-text-render">
                                  {ann.text || te.defaultDraftText}
                                </span>
                              )}
                            </div>
                          )}

                          {ann.type === 'highlight' && (
                            <div
                              className="adobe-ann-fill"
                              aria-label={te.annotationHighlightAria}
                              style={{
                                backgroundColor: resolveHighlightRgba(
                                  ann.highlightColor,
                                  ann.opacity ?? 0.42
                                ),
                              }}
                            />
                          )}

                          {ann.type === 'underline' && (
                            <div
                              className="adobe-ann-markup-line"
                              style={{
                                bottom: 0,
                                borderBottom: `${Math.max(1.5, ann.strokeWidth ?? 2)}px solid ${inkHex}`,
                              }}
                            />
                          )}

                          {ann.type === 'strikethrough' && (
                            <div
                              className="adobe-ann-markup-line"
                              style={{
                                top: '50%',
                                borderBottom: `${Math.max(1.5, ann.strokeWidth ?? 2)}px solid ${inkHex}`,
                              }}
                            />
                          )}

                          {ann.type === 'whiteout' && (
                            <div
                              className="adobe-ann-fill adobe-ann-whiteout"
                              style={{ backgroundColor: ann.coverColorHex ?? '#FFFFFF' }}
                            />
                          )}

                          {ann.type === 'rect' && (
                            <div
                              className="adobe-ann-fill"
                              style={{
                                border: `${Math.max(1, ann.strokeWidth ?? 2)}px solid ${inkHex}`,
                              }}
                            />
                          )}

                          {ann.type === 'ellipse' && (
                            <div
                              className="adobe-ann-fill"
                              style={{
                                borderRadius: '50%',
                                border: `${Math.max(1, ann.strokeWidth ?? 2)}px solid ${inkHex}`,
                              }}
                            />
                          )}

                          {ann.type === 'note' && (
                            <div className="adobe-ann-note">
                              {isEditing ? (
                                <textarea
                                  autoFocus
                                  className="adobe-inline-textarea"
                                  value={ann.text ?? ''}
                                  rows={3}
                                  onChange={(e) =>
                                    updateAnnotationInPlace(ann.id, { text: e.target.value })
                                  }
                                  onBlur={() => setEditingAnnotationId(null)}
                                />
                              ) : (
                                <span>{ann.text}</span>
                              )}
                            </div>
                          )}

                          {ann.type === 'image' && ann.imageDataUrl && (
                            <img
                              src={ann.imageDataUrl}
                              alt=""
                              className="adobe-ann-img"
                              draggable={false}
                            />
                          )}

                          {ann.type === 'signature' &&
                            (ann.imageDataUrl ? (
                              <img
                                src={ann.imageDataUrl}
                                alt={te.toolSignature}
                                className="adobe-ann-img"
                                draggable={false}
                              />
                            ) : (
                              <span
                                className="adobe-ann-sig-typed"
                                style={{
                                  color: inkHex,
                                  fontSize: `${Math.round((ann.fontSize ?? 22) * zoom)}px`,
                                  borderBottomColor: inkHex,
                                }}
                              >
                                {ann.text}
                              </span>
                            ))}

                          {/* Selection Handles & Quick Floating Actions */}
                          {isSelected && (
                            <>
                              <div
                                className="adobe-ann-quickbar"
                                onPointerDown={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className="adobe-quick-btn"
                                  title={te.duplicateSelectedButton}
                                  aria-label={te.duplicateAnnotationAria}
                                  onClick={() => handleDuplicateAnnotation(ann.id)}
                                >
                                  ⧉
                                </button>
                                <button
                                  type="button"
                                  className="adobe-quick-btn adobe-quick-btn--danger"
                                  title={te.deleteSelectedButton}
                                  aria-label={te.removeAnnotationAria}
                                  onClick={() => handleDeleteAnnotation(ann.id)}
                                >
                                  ×
                                </button>
                              </div>
                              <div
                                className="adobe-resize-handle"
                                onPointerDown={(e) => startMoveOrResize(e, ann, 'resize')}
                              />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <p className="adobe-shortcuts-bar">{te.shortcutsHint}</p>
            </div>

            {/* Right Properties Inspector */}
            <aside className="editor-inspector-panel" aria-label={te.inspectorAria}>
              {/* Selected Object Inspector (priority when an object is selected) */}
              {selectedAnnotation ? (
                <div className="inspector-section">
                  <div className="panel-header-row">
                    <h3>{te.selectedItemTitle}</h3>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => handleDuplicateAnnotation(selectedAnnotation.id)}
                      >
                        {te.duplicateSelectedButton}
                      </button>
                      <button
                        type="button"
                        className="btn-icon btn-icon--danger"
                        aria-label={te.removeAnnotationAria}
                        onClick={() => handleDeleteAnnotation(selectedAnnotation.id)}
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  {(selectedAnnotation.type === 'text' ||
                    selectedAnnotation.type === 'text-edit' ||
                    selectedAnnotation.type === 'note' ||
                    (selectedAnnotation.type === 'signature' &&
                      !selectedAnnotation.imageDataUrl)) && (
                    <div className="control-block">
                      <label htmlFor="sel-text-input" className="control-label">
                        {te.draftTextLabel}
                      </label>
                      <textarea
                        id="sel-text-input"
                        rows={2}
                        className="text-input"
                        value={selectedAnnotation.text ?? ''}
                        onChange={(e) =>
                          updateAnnotationInPlace(selectedAnnotation.id, {
                            text: e.target.value,
                          })
                        }
                      />
                    </div>
                  )}

                  {(selectedAnnotation.type === 'text' ||
                    selectedAnnotation.type === 'text-edit') && (
                    <>
                      <div className="control-block">
                        <label htmlFor="sel-font-family" className="control-label">
                          {te.fontFamilyLabel}
                        </label>
                        <select
                          id="sel-font-family"
                          className="text-input"
                          value={selectedAnnotation.fontFamily ?? 'helvetica'}
                          onChange={(e) =>
                            updateAnnotationInPlace(
                              selectedAnnotation.id,
                              { fontFamily: e.target.value as PdfFontFamily },
                              true
                            )
                          }
                        >
                          <option value="helvetica">Helvetica / Sans</option>
                          <option value="times">Times Roman / Serif</option>
                          <option value="courier">Courier / Monospace</option>
                        </select>
                      </div>

                      <div className="control-block">
                        <label htmlFor="sel-font-size" className="control-label">
                          {fmt(te.fontSizeLabel, { size: selectedAnnotation.fontSize ?? 12 })}
                        </label>
                        <input
                          id="sel-font-size"
                          type="range"
                          min={7}
                          max={42}
                          value={selectedAnnotation.fontSize ?? 12}
                          onChange={(e) =>
                            updateAnnotationInPlace(selectedAnnotation.id, {
                              fontSize: Number(e.target.value),
                            })
                          }
                        />
                      </div>

                      <div className="adobe-style-toggle-row">
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            selectedAnnotation.isBold ? 'adobe-tool-btn--active' : ''
                          }`}
                          onClick={() =>
                            updateAnnotationInPlace(
                              selectedAnnotation.id,
                              { isBold: !selectedAnnotation.isBold },
                              true
                            )
                          }
                        >
                          <strong>B</strong> {te.boldLabel}
                        </button>
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            selectedAnnotation.isItalic ? 'adobe-tool-btn--active' : ''
                          }`}
                          onClick={() =>
                            updateAnnotationInPlace(
                              selectedAnnotation.id,
                              { isItalic: !selectedAnnotation.isItalic },
                              true
                            )
                          }
                        >
                          <em>I</em> {te.italicLabel}
                        </button>
                      </div>
                    </>
                  )}

                  {(selectedAnnotation.type === 'text' ||
                    selectedAnnotation.type === 'text-edit' ||
                    selectedAnnotation.type === 'underline' ||
                    selectedAnnotation.type === 'strikethrough' ||
                    selectedAnnotation.type === 'draw' ||
                    selectedAnnotation.type === 'rect' ||
                    selectedAnnotation.type === 'ellipse' ||
                    selectedAnnotation.type === 'line' ||
                    selectedAnnotation.type === 'arrow' ||
                    (selectedAnnotation.type === 'signature' &&
                      !selectedAnnotation.imageDataUrl)) && (
                    <div className="control-block">
                      <span className="control-label">{te.textInkColorLabel}</span>
                      <div className="swatch-row" role="radiogroup" aria-label={te.textInkColorAria}>
                        {INK_SWATCHES.map((sw) => (
                          <button
                            key={sw.id}
                            type="button"
                            className={`swatch-btn swatch-btn--${sw.id} ${
                              (selectedAnnotation.color ?? 'ink') === sw.id
                                ? 'swatch-btn--active'
                                : ''
                            }`}
                            onClick={() =>
                              updateAnnotationInPlace(
                                selectedAnnotation.id,
                                { color: sw.id, colorHex: sw.hex },
                                true
                              )
                            }
                            aria-label={te.inkColors[sw.id]}
                            title={te.inkColors[sw.id]}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {(selectedAnnotation.type === 'whiteout' ||
                    selectedAnnotation.type === 'text-edit') && (
                    <div className="control-block">
                      <span className="control-label">{te.coverColorLabel}</span>
                      <div className="adobe-style-toggle-row">
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            (selectedAnnotation.coverColorHex ?? '#FFFFFF') === '#FFFFFF'
                              ? 'adobe-tool-btn--active'
                              : ''
                          }`}
                          onClick={() =>
                            updateAnnotationInPlace(
                              selectedAnnotation.id,
                              { coverColorHex: '#FFFFFF' },
                              true
                            )
                          }
                        >
                          {te.coverWhite}
                        </button>
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            selectedAnnotation.coverColorHex === '#111111'
                              ? 'adobe-tool-btn--active'
                              : ''
                          }`}
                          onClick={() =>
                            updateAnnotationInPlace(
                              selectedAnnotation.id,
                              { coverColorHex: '#111111' },
                              true
                            )
                          }
                        >
                          {te.coverBlack}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Tool-specific Inspector */
                <div className="inspector-section">
                  {tool === 'select' && (
                    <>
                      <h3>{te.selectModeTitle}</h3>
                      <p className="control-help">{te.selectModeHelp}</p>
                    </>
                  )}

                  {tool === 'edit-text' && (
                    <>
                      <h3>{te.editTextToolTitle}</h3>
                      <p className="control-help">{te.editTextToolHelp}</p>
                      <p className="mono-badge">
                        {editableTextItems.length > 0
                          ? fmt(te.editTextCountLabel, { count: editableTextItems.length })
                          : te.editTextNoItems}
                      </p>
                    </>
                  )}

                  {tool === 'text' && (
                    <>
                      <h3>{te.toolText}</h3>
                      <div className="control-block">
                        <label htmlFor="draft-text" className="control-label">
                          {te.draftTextLabel}
                        </label>
                        <input
                          id="draft-text"
                          type="text"
                          className="text-input"
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                        />
                      </div>
                      <div className="control-block">
                        <label htmlFor="draft-font-family" className="control-label">
                          {te.fontFamilyLabel}
                        </label>
                        <select
                          id="draft-font-family"
                          className="text-input"
                          value={draftFontFamily}
                          onChange={(e) => setDraftFontFamily(e.target.value as PdfFontFamily)}
                        >
                          <option value="helvetica">Helvetica / Sans</option>
                          <option value="times">Times Roman / Serif</option>
                          <option value="courier">Courier / Monospace</option>
                        </select>
                      </div>
                      <div className="control-block">
                        <label htmlFor="draft-size" className="control-label">
                          {fmt(te.fontSizeLabel, { size: draftFontSize })}
                        </label>
                        <input
                          id="draft-size"
                          type="range"
                          min={8}
                          max={36}
                          value={draftFontSize}
                          onChange={(e) => setDraftFontSize(Number(e.target.value))}
                        />
                      </div>
                      <div className="adobe-style-toggle-row">
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            draftBold ? 'adobe-tool-btn--active' : ''
                          }`}
                          onClick={() => setDraftBold((v) => !v)}
                        >
                          <strong>B</strong> {te.boldLabel}
                        </button>
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            draftItalic ? 'adobe-tool-btn--active' : ''
                          }`}
                          onClick={() => setDraftItalic((v) => !v)}
                        >
                          <em>I</em> {te.italicLabel}
                        </button>
                      </div>
                      <div className="control-block">
                        <span className="control-label">{te.textInkColorLabel}</span>
                        <div className="swatch-row" role="radiogroup" aria-label={te.textInkColorAria}>
                          {INK_SWATCHES.map((sw) => (
                            <button
                              key={sw.id}
                              type="button"
                              className={`swatch-btn swatch-btn--${sw.id} ${
                                draftTextColor === sw.id ? 'swatch-btn--active' : ''
                              }`}
                              onClick={() => setDraftTextColor(sw.id)}
                              aria-label={te.inkColors[sw.id]}
                              title={te.inkColors[sw.id]}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="control-help">{te.textToolHelp}</p>
                    </>
                  )}

                  {tool === 'highlight' && (
                    <>
                      <h3>{te.toolHighlight}</h3>
                      <div className="control-block">
                        <span className="control-label">{te.highlightColorLabel}</span>
                        <div className="swatch-row" role="radiogroup" aria-label={te.highlightColorAria}>
                          {HIGHLIGHT_SWATCHES.map((sw) => (
                            <button
                              key={sw.id}
                              type="button"
                              className={`swatch-btn swatch-btn--hl-${sw.id} ${
                                draftHighlightColor === sw.id ? 'swatch-btn--active' : ''
                              }`}
                              onClick={() => setDraftHighlightColor(sw.id)}
                              aria-label={te.highlightColors[sw.id]}
                              title={te.highlightColors[sw.id]}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="control-block">
                        <label htmlFor="hl-opacity" className="control-label">
                          {fmt(te.opacityLabel, { percent: Math.round(draftHighlightOpacity * 100) })}
                        </label>
                        <input
                          id="hl-opacity"
                          type="range"
                          min={20}
                          max={70}
                          value={Math.round(draftHighlightOpacity * 100)}
                          onChange={(e) => setDraftHighlightOpacity(Number(e.target.value) / 100)}
                        />
                      </div>
                      <p className="control-help">{te.highlightToolHelp}</p>
                    </>
                  )}

                  {(tool === 'underline' ||
                    tool === 'strikethrough' ||
                    tool === 'draw' ||
                    tool === 'rect' ||
                    tool === 'ellipse' ||
                    tool === 'line' ||
                    tool === 'arrow') && (
                    <>
                      <h3>{toolButtons.find((b) => b.id === tool)?.label}</h3>
                      <div className="control-block">
                        <label htmlFor="stroke-w" className="control-label">
                          {fmt(te.strokeWidthLabel, { size: draftStrokeWidth })}
                        </label>
                        <input
                          id="stroke-w"
                          type="range"
                          min={1}
                          max={8}
                          value={draftStrokeWidth}
                          onChange={(e) => setDraftStrokeWidth(Number(e.target.value))}
                        />
                      </div>
                      <div className="control-block">
                        <span className="control-label">{te.textInkColorLabel}</span>
                        <div className="swatch-row" role="radiogroup" aria-label={te.textInkColorAria}>
                          {INK_SWATCHES.map((sw) => (
                            <button
                              key={sw.id}
                              type="button"
                              className={`swatch-btn swatch-btn--${sw.id} ${
                                draftTextColor === sw.id ? 'swatch-btn--active' : ''
                              }`}
                              onClick={() => setDraftTextColor(sw.id)}
                              aria-label={te.inkColors[sw.id]}
                              title={te.inkColors[sw.id]}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="control-help">
                        {tool === 'draw'
                          ? te.drawToolHelp
                          : tool === 'underline' || tool === 'strikethrough'
                          ? te.highlightToolHelp
                          : te.shapeToolHelp}
                      </p>
                    </>
                  )}

                  {tool === 'whiteout' && (
                    <>
                      <h3>{te.toolWhiteout}</h3>
                      <div className="control-block">
                        <span className="control-label">{te.coverColorLabel}</span>
                        <div className="adobe-style-toggle-row">
                          <button
                            type="button"
                            className={`btn-secondary btn-sm ${
                              draftCoverHex === '#FFFFFF' ? 'adobe-tool-btn--active' : ''
                            }`}
                            onClick={() => setDraftCoverHex('#FFFFFF')}
                          >
                            {te.coverWhite}
                          </button>
                          <button
                            type="button"
                            className={`btn-secondary btn-sm ${
                              draftCoverHex === '#111111' ? 'adobe-tool-btn--active' : ''
                            }`}
                            onClick={() => setDraftCoverHex('#111111')}
                          >
                            {te.coverBlack}
                          </button>
                        </div>
                      </div>
                      <p className="control-help">{te.whiteoutToolHelp}</p>
                    </>
                  )}

                  {tool === 'note' && (
                    <>
                      <h3>{te.toolNote}</h3>
                      <div className="control-block">
                        <label htmlFor="draft-note" className="control-label">
                          {te.draftTextLabel}
                        </label>
                        <textarea
                          id="draft-note"
                          rows={3}
                          className="text-input"
                          placeholder={te.notePlaceholder}
                          value={draftNoteText}
                          onChange={(e) => setDraftNoteText(e.target.value)}
                        />
                      </div>
                      <p className="control-help">{te.noteToolHelp}</p>
                    </>
                  )}

                  {tool === 'image' && (
                    <>
                      <h3>{te.toolImage}</h3>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => imageInputRef.current?.click()}
                      >
                        {te.pickImageButton}
                      </button>
                      {draftImageDataUrl && (
                        <img
                          src={draftImageDataUrl}
                          alt={te.toolImage}
                          className="adobe-stamp-preview"
                        />
                      )}
                      <p className="control-help">{te.imageToolHelp}</p>
                    </>
                  )}

                  {tool === 'signature' && (
                    <>
                      <h3>{te.toolSignature}</h3>
                      <div className="adobe-style-toggle-row">
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            draftSignatureTab === 'draw' ? 'adobe-tool-btn--active' : ''
                          }`}
                          onClick={() => setDraftSignatureTab('draw')}
                        >
                          {te.signatureDrawTab}
                        </button>
                        <button
                          type="button"
                          className={`btn-secondary btn-sm ${
                            draftSignatureTab === 'type' ? 'adobe-tool-btn--active' : ''
                          }`}
                          onClick={() => setDraftSignatureTab('type')}
                        >
                          {te.signatureTypeTab}
                        </button>
                      </div>

                      <div className="control-block">
                        <span className="control-label">{te.signatureInkColorLabel}</span>
                        <div className="swatch-row" role="radiogroup" aria-label={te.signatureInkColorAria}>
                          {INK_SWATCHES.map((sw) => (
                            <button
                              key={sw.id}
                              type="button"
                              className={`swatch-btn swatch-btn--${sw.id} ${
                                draftSignatureColor === sw.id ? 'swatch-btn--active' : ''
                              }`}
                              onClick={() => setDraftSignatureColor(sw.id)}
                              aria-label={te.inkColors[sw.id]}
                              title={te.inkColors[sw.id]}
                            />
                          ))}
                        </div>
                      </div>

                      {draftSignatureTab === 'draw' ? (
                        <div className="control-block">
                          <canvas
                            ref={sigCanvasRef}
                            width={240}
                            height={100}
                            className="adobe-sig-pad"
                            onPointerDown={handleSigPointerDown}
                            onPointerMove={handleSigPointerMove}
                            onPointerUp={handleSigPointerUp}
                            onPointerLeave={handleSigPointerUp}
                          />
                          <div className="panel-header-row">
                            <span className="control-help">
                              {drawnSignatureUrl ? te.signatureUseDrawn : te.signaturePadHint}
                            </span>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={handleClearSigPad}
                            >
                              {te.signatureClearPad}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="control-block">
                          <label htmlFor="draft-signature" className="control-label">
                            {te.signatureNameLabel}
                          </label>
                          <input
                            id="draft-signature"
                            type="text"
                            className="text-input"
                            placeholder="Nama Anda"
                            value={draftSignature}
                            onChange={(e) => setDraftSignature(e.target.value)}
                          />
                        </div>
                      )}
                      <p className="control-help">{te.signatureToolHelp}</p>
                    </>
                  )}
                </div>
              )}

              <div className="inspector-export-box">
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
                  className="btn-primary btn-block"
                  onClick={() => void handleExport()}
                  disabled={isExporting}
                >
                  {isExporting ? te.exportingButton : te.exportButton}
                </button>

                {exportedArtifact && exportUrl && (
                  <div className="result-summary-card">
                    <strong>{te.readyTitle}</strong>
                    <span className="meta-pill">
                      {exportedArtifact.fileName} ({formatBytes(exportedArtifact.sizeBytes)})
                    </span>
                    <a
                      href={exportUrl}
                      download={exportedArtifact.fileName}
                      className="btn-primary btn-block"
                    >
                      {te.downloadEditedButton}
                    </a>
                  </div>
                )}

                <PrivacyNotice
                  variant="local"
                  onNavigate={onNavigate}
                  className="workflow-privacy-notice"
                />
                {(pages.length > 0 || exportedArtifact !== null) && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm btn-block"
                    onClick={handlePurgeNow}
                  >
                    {t.privacy.deleteDataNow}
                  </button>
                )}
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
};
