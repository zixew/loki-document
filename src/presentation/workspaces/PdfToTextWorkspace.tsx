import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DocumentInput,
  OcrLanguage,
  OcrMode,
  PdfTextExportFormat,
  ProgressEvent,
} from '@/domain/entities/Document';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import type { RoutePath } from '../routing/routes';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface PdfToTextWorkspaceProps {
  motionPaused: boolean;
  onBackCategory: () => void;
  onNavigate?: (path: RoutePath) => void;
}

const OCR_MODES: readonly OcrMode[] = ['off', 'auto', 'force'];
const OCR_LANGUAGES: readonly OcrLanguage[] = ['ind+eng', 'ind', 'eng'];

function isPdfFile(file: File): boolean {
  return (
    getFileExtension(file.name) === 'pdf' || file.type === 'application/pdf'
  );
}

function countWords(text: string): number {
  const cleaned = text.replace(/<[^>]+>/g, ' ').trim();
  if (!cleaned) {
    return 0;
  }
  return cleaned.split(/\s+/).length;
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

export const PdfToTextWorkspace: React.FC<PdfToTextWorkspaceProps> = ({
  motionPaused,
  onBackCategory,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tp = t.convert.pdfToText;
  const tocr = t.convert.ocr;
  const ti = t.imageTools;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const [sourcePdf, setSourcePdf] = useState<DocumentInput | null>(null);
  const [targetFormat, setTargetFormat] = useState<PdfTextExportFormat>('txt');
  const [ocrMode, setOcrMode] = useState<OcrMode>('auto');
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>('ind+eng');

  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [dataClearedNotice, setDataClearedNotice] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [previewText, setPreviewText] = useState('');
  const [wordCount, setWordCount] = useState(0);
  const [htmlPreviewTab, setHtmlPreviewTab] = useState<'rendered' | 'source'>(
    'rendered'
  );
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: 'reading',
    percent: 0,
    message: '',
  });

  const {
    artifact,
    url: downloadUrl,
    setArtifact,
    clear: clearOutput,
  } = useArtifactUrl();

  const clearResultAndPreview = useCallback(() => {
    clearOutput();
    setPreviewText('');
    setWordCount(0);
    setCopiedPreview(false);
  }, [clearOutput]);

  const handlePurge = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearResultAndPreview();
    setSourcePdf(null);
    setErrorMessage('');
    setIsProcessing(false);
    setIsLoadingFile(false);
  }, [clearResultAndPreview]);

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

  const handleLoadPdf = async (file: File) => {
    if (!isPdfFile(file)) {
      setErrorMessage(
        fmt(t.common.formatNotSupported, {
          names: file.name,
          hint: t.compress.pdf.dropHint,
        })
      );
      return;
    }

    setIsLoadingFile(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const doc = await readFileToDocumentInput(file);
      if (isMountedRef.current) {
        setSourcePdf(doc);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMessage(
          err instanceof DomainError ? err.message : t.common.readFileFailed
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingFile(false);
      }
    }
  };

  const handleLoadSamplePdf = async () => {
    setIsLoadingFile(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const sample = await container.createSamplePdfUseCase.execute();
      if (isMountedRef.current) {
        setSourcePdf(sample);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMessage(
          err instanceof Error ? err.message : t.common.createSampleFailed
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingFile(false);
      }
    }
  };

  const handleExecute = async () => {
    if (!sourcePdf) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();
    setProgress({ stage: 'reading', percent: 8, message: '' });

    try {
      const { result, previewText: extracted } =
        await container.convertDocumentUseCase.convertPdfToTextFormat(
          sourcePdf,
          targetFormat,
          ocrMode,
          ocrLanguage,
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

      setArtifact(result.primaryArtifact);
      setPreviewText(extracted);
      setWordCount(countWords(extracted));
      setSourcePdf(null);
    } catch (err) {
      if (!isMountedRef.current || err instanceof CancelledError) {
        return;
      }
      setErrorMessage(err instanceof DomainError ? err.message : tp.error);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        if (isMountedRef.current) {
          setIsProcessing(false);
        }
      }
    }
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

  const handleResetAll = () => {
    setDataClearedNotice(false);
    handlePurge();
  };

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
  };

  const ocrModeLabel = (m: OcrMode): string => {
    if (m === 'off') return tocr.off;
    if (m === 'force') return tocr.force;
    return tocr.auto;
  };

  const ocrLangLabel = (lang: OcrLanguage): string => {
    if (lang === 'ind') return ti.ocrLangInd;
    if (lang === 'eng') return ti.ocrLangEng;
    return ti.ocrLangIndEng;
  };

  const hasResult = Boolean(artifact && downloadUrl);
  const isUploadStage = !isProcessing && !hasResult && !sourcePdf;
  const isHtmlOutput = artifact?.fileName.toLowerCase().endsWith('.html');

  return (
    <section
      id="panel-pdf-to-text"
      aria-label={tp.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/pdf"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; {t.compress.pdf.backLabel}
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--pdf">
            <ToolIcon id="pdf-to-text" />
          </div>
          <div>
            <h1 className="workspace-title">{tp.heading}</h1>
            <p className="workspace-desc">{tp.subtitle}</p>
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
        accept=".pdf,application/pdf"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleLoadPdf(e.target.files[0]);
          }
          e.target.value = '';
        }}
      />

      {isProcessing && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={tp.loaderTitle}
            subtitle={progress.message || tp.loaderSubtitle}
            percent={progress.percent}
            onCancel={() => abortControllerRef.current?.abort()}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {!isProcessing && hasResult && artifact && downloadUrl && (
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
                {t.common.fileReadyToDownload}
              </h2>
              <p className="workflow-result-summary">
                <strong>{artifact.fileName}</strong> (
                {fmt(tp.resultSummary, {
                  pages: artifact.pageCount,
                  words: wordCount,
                })}
                {formatBytes(artifact.sizeBytes)})
              </p>

              <div className="workflow-result-actions">
                <a
                  href={downloadUrl}
                  download={artifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: artifact.fileName })}
                </a>
                {previewText && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyPreview()}
                  >
                    {copiedPreview
                      ? t.common.copiedToClipboard
                      : t.wordTools.copyResultButton}
                  </button>
                )}
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetAll}
                >
                  {t.convert.convertAnother}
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
                  {t.compress.pdf.backLabel}
                </button>
              </div>

              <PrivacyNotice variant="done" onNavigate={handlePrivacyNavigate} />
            </div>

            {previewText && (
              <div className="office-preview-block">
                <div className="office-preview-header">
                  <span className="control-label">{tp.previewTitle}</span>
                  {isHtmlOutput && (
                    <div
                      className="youtube-audio-mode"
                      role="group"
                      aria-label={t.wordTools.toHtml.previewModeAria}
                    >
                      <button
                        type="button"
                        className="category-pill"
                        aria-pressed={htmlPreviewTab === 'rendered'}
                        onClick={() => setHtmlPreviewTab('rendered')}
                      >
                        {t.wordTools.toHtml.renderedTab}
                      </button>
                      <button
                        type="button"
                        className="category-pill"
                        aria-pressed={htmlPreviewTab === 'source'}
                        onClick={() => setHtmlPreviewTab('source')}
                      >
                        {t.wordTools.toHtml.sourceTab}
                      </button>
                    </div>
                  )}
                </div>

                {isHtmlOutput && htmlPreviewTab === 'rendered' ? (
                  <iframe
                    sandbox=""
                    srcDoc={previewText}
                    title={t.wordTools.toHtml.iframeTitle}
                    className="office-html-iframe"
                  />
                ) : (
                  <pre className="office-preview-pre">{previewText}</pre>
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
              <ToolIcon id="pdf-to-text" className="workflow-upload-icon" />
              <span>{tp.heading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={tp.stageTag}
            title={tp.emptyTitle}
            metaLeft="PDF"
            metaRight="TXT / MD / HTML"
            captionLeft={tp.emptyCaption}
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
                void handleLoadPdf(e.dataTransfer.files[0]);
              }
            }}
          />

          {isLoadingFile ? (
            <GeneralLoader
              variant="panel"
              title={t.convert.loadingTitle}
              subtitle={t.convert.loadingSubtitle}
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
                  void handleLoadPdf(e.dataTransfer.files[0]);
                }
              }}
            >
              <div className="dropzone-info">
                <span className="dropzone-title">{tp.dropTitle}</span>
                <span className="dropzone-hint">{tp.dropHint}</span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tp.pickButton}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleLoadSamplePdf()}
                >
                  {tp.sampleButton}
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

      {!isProcessing && !hasResult && sourcePdf && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag={tp.stageTag}
              title={sourcePdf.name}
              metaLeft={formatBytes(sourcePdf.sizeBytes)}
              metaRight={targetFormat.toUpperCase()}
              captionLeft={tp.stageCaption}
              captionRight={t.common.localOnly}
              motionPaused={motionPaused}
            />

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
                <span className="active-file-name">{sourcePdf.name}</span>
                <span className="active-file-specs">
                  {formatBytes(sourcePdf.sizeBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLoadingFile}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tp.replaceButton}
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

            <div className="control-group">
              <span className="control-label">{tp.formatLabel}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tp.formatAria}
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={targetFormat === 'txt'}
                  onClick={() => setTargetFormat('txt')}
                >
                  {tp.txtOption}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={targetFormat === 'md'}
                  onClick={() => setTargetFormat('md')}
                >
                  {tp.mdOption}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={targetFormat === 'html'}
                  onClick={() => setTargetFormat('html')}
                >
                  {tp.htmlOption}
                </button>
              </div>
            </div>

            <div className="control-group">
              <div className="state-heading-row">
                <span className="control-label">{tocr.label}</span>
                <span className="workflow-result-badge">{tocr.badge}</span>
              </div>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tocr.modeAria}
              >
                {OCR_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="category-pill"
                    aria-pressed={ocrMode === m}
                    onClick={() => setOcrMode(m)}
                  >
                    {ocrModeLabel(m)}
                  </button>
                ))}
              </div>
              <p className="control-help">{tocr.help}</p>
            </div>

            {ocrMode !== 'off' && (
              <div className="control-group">
                <span className="control-label">{tocr.langLabel}</span>
                <div
                  className="youtube-audio-mode"
                  role="group"
                  aria-label={tocr.langAria}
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
                disabled={isLoadingFile}
                onClick={() => void handleExecute()}
              >
                {tp.actionButton}
              </button>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
};
