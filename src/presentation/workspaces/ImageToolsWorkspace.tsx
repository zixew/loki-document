import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DocumentInput,
  OcrLanguage,
  ProgressEvent,
} from '@/domain/entities/Document';
import type {
  IcoSizeOption,
  ImageConvertOptions,
  ImageConvertResult,
  ImageConvertTarget,
} from '@/domain/entities/ImageTools';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import type { ImageToolMode, RoutePath } from '../routing/routes';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface ImageToolsWorkspaceProps {
  mode: ImageToolMode;
  motionPaused: boolean;
  onBackCategory: () => void;
  onNavigate?: (path: RoutePath) => void;
}

const IMAGE_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'gif',
  'svg',
  'ico',
]);

const IMAGE_ACCEPT =
  '.png,.jpg,.jpeg,.webp,.bmp,.gif,.svg,.ico,image/png,image/jpeg,image/webp,image/bmp,image/gif,image/svg+xml,image/x-icon';

const ICO_SIZES: readonly IcoSizeOption[] = [16, 32, 48, 64, 128, 256];
const OCR_LANGUAGES: readonly OcrLanguage[] = ['ind+eng', 'ind', 'eng'];
const WHITE_BG = '#FFFFFF';
const BLACK_BG = '#000000';

const FALLBACK_SAMPLE_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

function isSupportedImageFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  return IMAGE_EXTS.has(ext) || file.type.toLowerCase().startsWith('image/');
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below
    }
  }
  if (typeof document === 'undefined') {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

async function createSampleImageInput(forOcr: boolean): Promise<DocumentInput> {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#111111';
      if (forOcr) {
        ctx.font = 'bold 48px sans-serif';
        ctx.fillText('LokiDocument Studio OCR', 80, 140);
        ctx.font = '32px sans-serif';
        ctx.fillText('Invoice #2026-0418', 80, 230);
        ctx.fillText('Document processed 100% locally in browser.', 80, 310);
        ctx.fillText('Total: Rp 1.450.000', 80, 390);
      } else {
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, '#f3ede2');
        grad.addColorStop(0.5, '#d8c3a5');
        grad.addColorStop(1, '#2f4550');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#1b1815';
        ctx.font = 'bold 52px serif';
        ctx.fillText('LokiDocument Sample Image', 80, 160);
        ctx.font = '28px sans-serif';
        ctx.fillText('1200 x 720 px PNG', 80, 220);
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        return {
          id: `sample-img-${Date.now()}`,
          name: forOcr ? 'Contoh-OCR-LokiDocument.png' : 'Contoh-Gambar-LokiDocument.png',
          mimeType: 'image/png',
          bytes,
          sizeBytes: bytes.byteLength,
        };
      }
    }
  }

  return {
    id: `sample-img-${Date.now()}`,
    name: forOcr ? 'Contoh-OCR-LokiDocument.png' : 'Contoh-Gambar-LokiDocument.png',
    mimeType: 'image/png',
    bytes: FALLBACK_SAMPLE_PNG.slice(),
    sizeBytes: FALLBACK_SAMPLE_PNG.byteLength,
  };
}

export const ImageToolsWorkspace: React.FC<ImageToolsWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
  onNavigate,
}) => {
  const { t } = useI18n();
  const ti = t.imageTools;
  const isOcrMode = mode === 'ocr';
  const modeCopy = isOcrMode ? ti.ocr : ti.convert;
  const iconId = isOcrMode ? 'image-to-text' : 'image-convert';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const [inputs, setInputs] = useState<DocumentInput[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [dataClearedNotice, setDataClearedNotice] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: 'reading',
    percent: 0,
    message: '',
  });

  // Convert mode options
  const [target, setTarget] = useState<ImageConvertTarget>('webp');
  const [icoSize, setIcoSize] = useState<IcoSizeOption>(64);
  const [backgroundColor, setBackgroundColor] = useState<string>(WHITE_BG);
  const [qualityPercent, setQualityPercent] = useState<number>(85);
  const [maxWidthInput, setMaxWidthInput] = useState<string>('');
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>('ind+eng');
  const [previewText, setPreviewText] = useState<string>('');

  const {
    result: bundleResult,
    urls: bundleUrls,
    setBundle,
    clear: clearBundle,
  } = useArtifactBundleUrls<ImageConvertResult>();

  const {
    artifact: singleOcrArtifact,
    url: singleOcrUrl,
    setArtifact: setSingleOcrArtifact,
    clear: clearSingleOcr,
  } = useArtifactUrl();

  const clearOutputs = useCallback(() => {
    clearBundle();
    clearSingleOcr();
    setPreviewText('');
    setCopiedPreview(false);
  }, [clearBundle, clearSingleOcr]);

  const handlePurge = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearOutputs();
    setInputs([]);
    setErrorMessage('');
    setIsProcessing(false);
    setIsLoadingFiles(false);
  }, [clearOutputs]);

  const { purgeNow } = usePurgeableSession(handlePurge);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const totalInputBytes = useMemo(
    () => inputs.reduce((sum, item) => sum + item.sizeBytes, 0),
    [inputs]
  );

  const targetOptions = useMemo<Array<{ id: ImageConvertTarget; label: string }>>(
    () => [
      { id: 'png', label: ti.formats.png },
      { id: 'jpg', label: ti.formats.jpg },
      { id: 'webp', label: ti.formats.webp },
      { id: 'bmp', label: ti.formats.bmp },
      { id: 'ico', label: ti.formats.ico },
      { id: 'pdf', label: t.categories.pdf.badge },
      { id: 'docx', label: t.excelTools.excelToWord.docxOption },
      { id: 'txt', label: t.wordTools.toText.plainText },
    ],
    [ti.formats, t.categories.pdf.badge, t.excelTools.excelToWord.docxOption, t.wordTools.toText.plainText]
  );

  const ocrLangLabel = (lang: OcrLanguage): string => {
    if (lang === 'ind') return ti.ocrLangInd;
    if (lang === 'eng') return ti.ocrLangEng;
    return ti.ocrLangIndEng;
  };

  const handleBackClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
    onBackCategory();
  };

  const handlePrivacyNavigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path as RoutePath);
    }
  };

  const handleLoadFiles = async (fileList: FileList | File[], append = false) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) {
      return;
    }
    setDataClearedNotice(false);
    const unsupported = arr.filter((file) => !isSupportedImageFile(file));
    if (unsupported.length > 0) {
      setErrorMessage(
        fmt(ti.unsupportedError, {
          names: unsupported.map((f) => f.name).join(', '),
        })
      );
      return;
    }

    setIsLoadingFiles(true);
    setErrorMessage('');
    clearOutputs();

    try {
      const loaded: DocumentInput[] = [];
      for (const file of arr) {
        const doc = await readFileToDocumentInput(file);
        loaded.push(doc);
      }
      if (!isMountedRef.current) {
        return;
      }
      setInputs((prev) => (append ? [...prev, ...loaded] : loaded));
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : t.common.readFileFailed
      );
    } finally {
      if (isMountedRef.current) {
        setIsLoadingFiles(false);
      }
    }
  };

  const handleLoadSample = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearOutputs();
    try {
      const sample = await createSampleImageInput(isOcrMode);
      if (isMountedRef.current) {
        setInputs([sample]);
      }
    } catch {
      if (isMountedRef.current) {
        setErrorMessage(t.common.createSampleFailed);
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingFiles(false);
      }
    }
  };

  const handleRemoveInput = (id: string) => {
    clearOutputs();
    setInputs((prev) => prev.filter((item) => item.id !== id));
  };

  const handleResetAll = () => {
    setDataClearedNotice(false);
    handlePurge();
  };

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
  };

  const handleCancelProcessing = () => {
    abortControllerRef.current?.abort();
  };

  const handleCopyPreview = async () => {
    if (!previewText) {
      return;
    }
    const ok = await copyTextToClipboard(previewText);
    setCopiedPreview(ok);
    if (ok) {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPreview(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleExecute = async () => {
    if (inputs.length === 0) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setDataClearedNotice(false);
    setErrorMessage('');
    clearOutputs();
    setIsProcessing(true);
    setProgress({ stage: 'reading', percent: 5, message: '' });

    const effectiveTarget: ImageConvertTarget = isOcrMode ? 'txt' : target;
    const parsedMaxWidth = Number.parseInt(maxWidthInput.trim(), 10);
    const options: ImageConvertOptions = {
      target: effectiveTarget,
      quality:
        effectiveTarget === 'jpg' || effectiveTarget === 'webp'
          ? Math.min(1, Math.max(0.1, qualityPercent / 100))
          : undefined,
      maxWidth:
        Number.isFinite(parsedMaxWidth) && parsedMaxWidth > 0
          ? parsedMaxWidth
          : undefined,
      backgroundColor:
        effectiveTarget === 'jpg' || effectiveTarget === 'bmp'
          ? backgroundColor
          : undefined,
      icoSize: effectiveTarget === 'ico' ? icoSize : undefined,
      ocrLanguage: effectiveTarget === 'txt' ? ocrLanguage : undefined,
    };

    try {
      const res = await container.imageToolsUseCase.convertImages(
        inputs,
        options,
        (evt) => {
          if (isMountedRef.current && !controller.signal.aborted) {
            setProgress(evt);
          }
        },
        controller.signal
      );

      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }

      if (isOcrMode && res.individualArtifacts.length === 1) {
        setSingleOcrArtifact(res.primaryArtifact);
      } else {
        setBundle(res);
      }
      setPreviewText(res.previewText ?? '');
      setInputs([]);
    } catch (err) {
      if (!isMountedRef.current || err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : modeCopy.failed
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        if (isMountedRef.current) {
          setIsProcessing(false);
        }
      }
    }
  };

  const primaryArtifact = isOcrMode && singleOcrArtifact
    ? singleOcrArtifact
    : bundleResult?.primaryArtifact ?? null;
  const primaryUrl = isOcrMode && singleOcrUrl
    ? singleOcrUrl
    : bundleUrls?.primary ?? null;
  const hasResult = Boolean(primaryArtifact && primaryUrl);
  const isUploadStage = !isProcessing && !hasResult && inputs.length === 0;
  const isConfigureStage = !isProcessing && !hasResult && inputs.length > 0;

  const isRasterTarget =
    !isOcrMode &&
    (target === 'png' ||
      target === 'jpg' ||
      target === 'webp' ||
      target === 'bmp' ||
      target === 'ico');

  return (
    <section
      id={`panel-image-${mode}`}
      aria-label={modeCopy.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/gambar"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; {ti.backLabel}
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--png">
            <ToolIcon id={iconId} />
          </div>
          <div>
            <h1 className="workspace-title">{modeCopy.heading}</h1>
            <p className="workspace-desc">{modeCopy.subtitle}</p>
          </div>
        </div>
      </header>

      {!hasResult && (
        <PrivacyNotice variant="local" onNavigate={handlePrivacyNavigate} />
      )}

      <input
        ref={fileInputRef}
        type="file"
        className="file-input-hidden"
        aria-hidden="true"
        tabIndex={-1}
        multiple
        accept={IMAGE_ACCEPT}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleLoadFiles(e.target.files, inputs.length > 0);
          }
          e.target.value = '';
        }}
      />

      {isProcessing && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={modeCopy.loadingTitle}
            subtitle={
              isOcrMode
                ? fmt(ti.ocr.scanningProgress, { percent: progress.percent })
                : progress.message || modeCopy.loadingSubtitle
            }
            percent={progress.percent}
            onCancel={handleCancelProcessing}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {!isProcessing && hasResult && primaryArtifact && primaryUrl && (
        <div className="workflow-result-stage">
          <div
            className="surface-pane workflow-result-card office-result-card"
            role="status"
            aria-live="polite"
          >
            <div className="workflow-result-top">
              <button
                type="button"
                className="workflow-back-circle"
                aria-label={t.common.backToSettings}
                title={t.common.backToSettings}
                onClick={handleResetAll}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">{t.common.done}</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                {isOcrMode
                  ? ti.ocr.readyTitle
                  : bundleResult && bundleResult.individualArtifacts.length > 1
                    ? fmt(ti.convert.readyPlural, {
                        count: bundleResult.individualArtifacts.length,
                      })
                    : ti.convert.readySingle}
              </h2>
              <p className="workflow-result-summary">
                <strong>{primaryArtifact.fileName}</strong> (
                {formatBytes(primaryArtifact.sizeBytes)})
              </p>

              <div className="workflow-result-actions">
                <a
                  href={primaryUrl}
                  download={primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {isOcrMode && !bundleResult
                    ? ti.ocr.downloadTxtButton
                    : fmt(t.common.downloadFile, {
                        name: primaryArtifact.fileName,
                      })}
                </a>
                {previewText && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyPreview()}
                  >
                    {copiedPreview
                      ? t.common.copiedToClipboard
                      : ti.ocr.copyTextButton}
                  </button>
                )}
              </div>

              {bundleResult &&
                bundleUrls &&
                bundleResult.individualArtifacts.length > 1 && (
                  <div className="result-list">
                    {bundleResult.individualArtifacts.map((item, idx) => (
                      <div key={`${item.fileName}-${idx}`} className="result-row">
                        <div className="result-row-info">
                          <span className="result-row-name">{item.fileName}</span>
                          <span className="result-row-meta">
                            {formatBytes(item.sizeBytes)}
                          </span>
                        </div>
                        <a
                          href={bundleUrls.individuals[idx]}
                          download={item.fileName}
                          className="btn-secondary"
                        >
                          {t.common.download}
                        </a>
                      </div>
                    ))}
                  </div>
                )}

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetAll}
                >
                  {modeCopy.anotherButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handlePurgeNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  {ti.backToCategoryButton}
                </button>
              </div>

              <PrivacyNotice variant="done" onNavigate={handlePrivacyNavigate} />
            </div>

            {(isOcrMode || target === 'txt') && (
              <div className="office-preview-block">
                <div className="office-preview-header">
                  <span className="control-label">{ti.ocr.previewTitle}</span>
                </div>
                {previewText ? (
                  <pre className="office-preview-pre">{previewText}</pre>
                ) : (
                  <p className="control-help">{ti.ocr.emptyTextNotice}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {isUploadStage && (
        <div className="workflow-upload-stage surface-pane">
          <div className="workflow-upload-head">
            <div className="workflow-upload-pill">
              <ToolIcon id={iconId} className="workflow-upload-icon" />
              <span>{modeCopy.heading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={modeCopy.stageTag}
            title={ti.noFileLoaded}
            metaLeft={t.common.ready}
            metaRight={isOcrMode ? 'OCR TXT' : 'IMG'}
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
              if (e.dataTransfer.files.length > 0) {
                void handleLoadFiles(e.dataTransfer.files);
              }
            }}
          />

          {isLoadingFiles ? (
            <GeneralLoader
              variant="panel"
              title={t.compress.common.loadingTitle}
              subtitle={t.compress.common.loadingSubtitle}
              motionPaused={motionPaused}
            />
          ) : (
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
                if (e.dataTransfer.files.length > 0) {
                  void handleLoadFiles(e.dataTransfer.files);
                }
              }}
            >
              <div className="dropzone-info">
                <span className="dropzone-title">{modeCopy.dropTitle}</span>
                <span className="dropzone-hint">{modeCopy.dropHint}</span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t.common.chooseFiles}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleLoadSample()}
                >
                  {ti.sampleImageButton}
                </button>
              </div>
            </div>
          )}

          {dataClearedNotice && (
            <div className="state-panel" role="status" aria-live="polite">
              <p className="control-help">{t.privacy.dataClearedNotice}</p>
            </div>
          )}

          {errorMessage && (
            <div className="state-panel state-panel--error" role="alert">
              <div className="state-heading-row">
                <h3 className="state-title">{t.common.checkYourInput}</h3>
              </div>
              <p className="control-help">{errorMessage}</p>
            </div>
          )}
        </div>
      )}

      {isConfigureStage && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode={inputs.length > 1 ? 'fan' : 'folio'}
              formatTag={modeCopy.stageTag}
              title={
                inputs.length === 1
                  ? inputs[0].name
                  : fmt(ti.stageFilesReady, { count: inputs.length })
              }
              metaLeft={formatBytes(totalInputBytes)}
              metaRight={isOcrMode ? 'TXT' : target.toUpperCase()}
              captionLeft={t.common.dropAnotherToReplaceOrAdd}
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
                if (e.dataTransfer.files.length > 0) {
                  void handleLoadFiles(e.dataTransfer.files, true);
                }
              }}
            />

            <ul className="queue-list">
              {inputs.map((item, idx) => (
                <li key={item.id} className="queue-row">
                  <span className="queue-order">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="queue-info">
                    <span className="queue-name" title={item.name}>
                      {item.name}
                    </span>
                    <span className="queue-pages">
                      {formatBytes(item.sizeBytes)}
                    </span>
                  </div>
                  <div className="queue-controls">
                    <button
                      type="button"
                      className="mini-action-btn"
                      aria-label={fmt(t.common.removeItemAria, {
                        name: item.name,
                      })}
                      onClick={() => handleRemoveInput(item.id)}
                    >
                      &times;
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {errorMessage && (
              <div className="state-panel state-panel--error" role="alert">
                <div className="state-heading-row">
                  <h3 className="state-title">{t.common.checkYourInput}</h3>
                </div>
                <p className="control-help">{errorMessage}</p>
              </div>
            )}
          </div>

          <aside className="surface-pane controls-pane">
            <div className="active-file-bar">
              <div className="active-file-meta">
                <span className="active-file-name">
                  {inputs.length === 1
                    ? inputs[0].name
                    : fmt(ti.stageFilesReady, { count: inputs.length })}
                </span>
                <span className="active-file-specs">
                  {formatBytes(totalInputBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLoadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {ti.addImagesButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handlePurgeNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
              </div>
            </div>

            {!isOcrMode && (
              <div className="control-group">
                <span className="control-label">{ti.targetFormatLabel}</span>
                <div
                  className="youtube-audio-mode"
                  role="group"
                  aria-label={ti.targetFormatAria}
                >
                  {targetOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="category-pill"
                      aria-pressed={target === opt.id}
                      onClick={() => setTarget(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!isOcrMode && target === 'ico' && (
              <div className="control-group">
                <span className="control-label">{ti.icoSizeLabel}</span>
                <div
                  className="youtube-audio-mode"
                  role="group"
                  aria-label={ti.icoSizeAria}
                >
                  {ICO_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className="category-pill"
                      aria-pressed={icoSize === sz}
                      onClick={() => setIcoSize(sz)}
                    >
                      {sz} px
                    </button>
                  ))}
                </div>
                <p className="control-help">{ti.icoSizeHelp}</p>
              </div>
            )}

            {!isOcrMode && (target === 'jpg' || target === 'bmp') && (
              <div className="control-group">
                <span className="control-label">{ti.jpgBackgroundLabel}</span>
                <div
                  className="youtube-audio-mode"
                  role="group"
                  aria-label={ti.jpgBackgroundAria}
                >
                  <button
                    type="button"
                    className="category-pill"
                    aria-pressed={backgroundColor === WHITE_BG}
                    onClick={() => setBackgroundColor(WHITE_BG)}
                  >
                    {ti.jpgBgWhite}
                  </button>
                  <button
                    type="button"
                    className="category-pill"
                    aria-pressed={backgroundColor === BLACK_BG}
                    onClick={() => setBackgroundColor(BLACK_BG)}
                  >
                    {ti.jpgBgBlack}
                  </button>
                </div>
                <p className="control-help">{ti.jpgBackgroundHelp}</p>
              </div>
            )}

            {!isOcrMode && (target === 'jpg' || target === 'webp') && (
              <div className="control-group">
                <label htmlFor="img-quality-slider" className="control-label">
                  {fmt(ti.qualityLabel, { percent: qualityPercent })}
                </label>
                <input
                  id="img-quality-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={qualityPercent}
                  onChange={(e) => setQualityPercent(Number(e.target.value))}
                  className="range-slider"
                />
                <p className="control-help">{ti.qualityHelp}</p>
              </div>
            )}

            {isRasterTarget && target !== 'ico' && (
              <div className="control-group">
                <label htmlFor="img-max-width" className="control-label">
                  {ti.widthLabel}
                </label>
                <input
                  id="img-max-width"
                  type="number"
                  min={16}
                  max={8000}
                  step={10}
                  className="text-input"
                  placeholder={ti.resizeOriginal}
                  value={maxWidthInput}
                  onChange={(e) => setMaxWidthInput(e.target.value)}
                />
              </div>
            )}

            {(isOcrMode || target === 'txt') && (
              <div className="control-group">
                <span className="control-label">{ti.ocrLangLabel}</span>
                <div
                  className="youtube-audio-mode"
                  role="group"
                  aria-label={ti.ocrLangAria}
                >
                  {OCR_LANGUAGES.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      className="category-pill"
                      aria-pressed={ocrLanguage === lang}
                      onClick={() => setOcrLanguage(lang)}
                    >
                      {ocrLangLabel(lang)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                disabled={inputs.length === 0 || isLoadingFiles}
                onClick={() => void handleExecute()}
              >
                {isOcrMode
                  ? ti.ocr.startButton
                  : inputs.length > 1
                    ? fmt(ti.convert.startPluralButton, { count: inputs.length })
                    : ti.convert.startButton}
              </button>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
};
