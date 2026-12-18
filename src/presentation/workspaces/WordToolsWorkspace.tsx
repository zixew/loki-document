import React, { useEffect, useRef, useState } from 'react';
import type {
  DocumentInput,
  DpiOption,
  ImageExportFormat,
  OutputArtifact,
} from '@/domain/entities/Document';
import type {
  WordExportTarget,
  WordSourceKind,
} from '@/domain/entities/OfficeTools';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import type { WordToolMode } from '../routing/routes';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function isDocxFile(file: File): boolean {
  return getFileExtension(file.name) === 'docx' || file.type === DOCX_MIME;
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

interface WordToolsWorkspaceProps {
  mode: WordToolMode;
  motionPaused: boolean;
  onBackCategory: () => void;
  onNavigate?: (path: string) => void;
}

const SAMPLE_MARKDOWN = `# Laporan Ringkas Redaksi Kuartal I

Dokumen ini disusun menggunakan format Markdown di studio lokal LokiDocument untuk dikonversi menjadi berkas Microsoft Word (.docx).

## Ringkasan Kegiatan
- Penyelesaian tata letak 14 edisi cetak tanpa keterlambatan jadwal.
- Otomatisasi arsip digital lokal untuk seluruh naskah editorial.
- Audit kualitas berkas dilakukan langsung di perangkat tanpa server luar.

## Tabel Rekapitulasi Produksi
| Divisi | Target Edisi | Realisasi | Status |
| --- | --- | --- | --- |
| Redaksi Utama | 6 | 6 | Selesai |
| Riset & Data | 4 | 4 | Selesai |
| Tata Letak | 4 | 4 | Selesai |`;

const MODE_ICON: Record<WordToolMode, ToolIconId> = {
  merge: 'word-merge',
  'to-text': 'word-to-text',
  'to-html': 'word-to-html',
  'from-markdown': 'text-to-word',
  'to-image': 'word-to-image',
};

const WORD_IMAGE_FORMATS: readonly ImageExportFormat[] = ['png', 'jpg', 'webp'];
const WORD_IMAGE_DPIS: readonly DpiOption[] = [150, 300];

const FORMAT_BADGE = {
  docx: 'DOCX',
  html: 'HTML',
  txtMd: 'TXT / MD',
  md: 'MD',
  txt: 'TXT',
  img: 'PNG / JPG / WebP',
} as const;

function inferWordSourceKind(fileName: string): WordSourceKind {
  const ext = getFileExtension(fileName);
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'rtf') return 'rtf';
  if (ext === 'txt') return 'txt';
  return 'md';
}

export const WordToolsWorkspace: React.FC<WordToolsWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tw = t.wordTools;
  const modeCopy =
    mode === 'merge'
      ? tw.merge
      : mode === 'to-text'
        ? tw.toText
        : mode === 'to-html'
          ? tw.toHtml
          : mode === 'to-image'
            ? tw.wordToImage
            : tw.fromMarkdown;
  const iconId = MODE_ICON[mode];

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [dataClearedNotice, setDataClearedNotice] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);

  const [mergeQueue, setMergeQueue] = useState<DocumentInput[]>([]);
  const [insertPageBreaks, setInsertPageBreaks] = useState(true);
  const [mergeOutputName, setMergeOutputName] = useState(
    () => tw.merge.defaultOutputName
  );

  const [sourceDoc, setSourceDoc] = useState<DocumentInput | null>(null);
  const [textTarget, setTextTarget] = useState<'txt' | 'md'>('txt');
  const [previewText, setPreviewText] = useState('');
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [htmlPreviewTab, setHtmlPreviewTab] = useState<'source' | 'rendered'>(
    'rendered'
  );

  const [docTitle, setDocTitle] = useState('Laporan-Ringkas-Redaksi');
  const [markdownText, setMarkdownText] = useState(SAMPLE_MARKDOWN);
  const [sourceKind, setSourceKind] = useState<WordSourceKind>('md');

  const [imageFormat, setImageFormat] = useState<ImageExportFormat>('png');
  const [imageDpi, setImageDpi] = useState<DpiOption>(150);

  const {
    artifact,
    url: downloadUrl,
    setArtifact,
    clear: clearOutput,
  } = useArtifactUrl();

  const {
    result: imageBundle,
    urls: imageBundleUrls,
    setBundle: setImageBundle,
    clear: clearImageBundle,
  } = useArtifactBundleUrls<{
    primaryArtifact: OutputArtifact;
    individualArtifacts: OutputArtifact[];
  }>();

  const { purgeNow } = usePurgeableSession(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearOutput();
    clearImageBundle();
    setPreviewText('');
    setWordCount(0);
    setCharCount(0);
    setCopiedPreview(false);
    setMergeQueue([]);
    setSourceDoc(null);
    setErrorMessage('');
    setIsProcessing(false);
    setIsLoadingFiles(false);
    if (mode === 'from-markdown') {
      setMarkdownText('');
      setSourceKind('md');
    }
  });

  useEffect(() => {
    return () => {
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

  const handleCancelProcessing = () => {
    abortControllerRef.current?.abort();
  };

  const clearResultAndPreview = () => {
    clearOutput();
    clearImageBundle();
    setPreviewText('');
    setWordCount(0);
    setCharCount(0);
    setCopiedPreview(false);
  };

  const handleAddMergeFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) {
      return;
    }
    const unsupported = arr.filter((file) => !isDocxFile(file));
    if (unsupported.length > 0) {
      setErrorMessage(
        fmt(tw.unsupportedError, {
          names: unsupported.map((f) => f.name).join(', '),
        })
      );
      return;
    }
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const added: DocumentInput[] = [];
      for (const file of arr) {
        const doc = await readFileToDocumentInput(file);
        added.push(doc);
      }
      setMergeQueue((prev) => [...prev, ...added]);
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError ? err.message : tw.readError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleAddSampleMergePair = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const first = await container.wordToolsUseCase.createSampleDocx();
      const secondRaw = await container.wordToolsUseCase.markdownToWord(
        'Lampiran-Catatan-Operasional',
        [
          '# Lampiran Catatan Operasional',
          '',
          'Dokumen kedua ini berisi ringkasan tindak lanjut untuk pengujian penggabungan berkas Word (.docx).',
          '',
          '## Rencana Tindak Lanjut',
          '- Verifikasi hasil cetak uji coba pada minggu pertama.',
          '- Penyesuaian stok kertas folio dan tinta pigmen.',
          '- Distribusi arsip final ke seluruh tim cabang.',
        ].join('\n')
      );
      const second: DocumentInput = {
        id: `sample-docx-2-${Date.now()}`,
        name: secondRaw.fileName,
        mimeType: secondRaw.mimeType,
        bytes: secondRaw.bytes,
        sizeBytes: secondRaw.sizeBytes,
      };
      setMergeQueue((prev) => [...prev, first, second]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : tw.sampleError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleMoveQueueItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= mergeQueue.length) {
      return;
    }
    clearResultAndPreview();
    setMergeQueue((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleRemoveQueueItem = (id: string) => {
    clearResultAndPreview();
    setMergeQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleLoadSingleDocx = async (file: File) => {
    if (!isDocxFile(file)) {
      setErrorMessage(fmt(tw.unsupportedSingleError, { name: file.name }));
      return;
    }
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const doc = await readFileToDocumentInput(file);
      setSourceDoc(doc);
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError ? err.message : tw.readError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadSampleSingleDocx = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const sample = await container.wordToolsUseCase.createSampleDocx();
      setSourceDoc(sample);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : tw.sampleError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadMarkdownFile = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const text = await file.text();
      setMarkdownText(text);
      setSourceKind(inferWordSourceKind(file.name));
      const base = file.name.replace(/\.[^/.]+$/, '').trim();
      if (base) {
        setDocTitle(base);
      }
    } catch {
      setErrorMessage(tw.readTextError);
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleExecuteMerge = async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const output = await container.wordToolsUseCase.mergeDocx(
        mergeQueue,
        mergeOutputName.trim() || tw.merge.defaultOutputName,
        insertPageBreaks,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(output);
      setMergeQueue([]);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tw.merge.error
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleExecuteExtract = async (target: WordExportTarget) => {
    if (!sourceDoc) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const res = await container.wordToolsUseCase.wordToTextOrHtml(
        sourceDoc,
        target,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(res.artifact);
      setPreviewText(res.previewText);
      setWordCount(res.wordCount);
      setCharCount(res.charCount);
      setSourceDoc(null);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : target === 'html'
            ? tw.toHtml.error
            : tw.toText.error
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleExecuteMarkdownToWord = async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const output = await container.wordToolsUseCase.textOrHtmlToWord(
        docTitle.trim() || tw.fromMarkdown.defaultTitle,
        markdownText,
        sourceKind,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(output);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tw.fromMarkdown.error
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleExecuteWordToImage = async () => {
    if (!sourceDoc) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const res = await container.wordToolsUseCase.wordToImages(
        sourceDoc,
        imageFormat,
        imageDpi,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setImageBundle(res);
      setSourceDoc(null);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tw.wordToImage.error
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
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
    setErrorMessage('');
    clearResultAndPreview();
    if (mode === 'merge') {
      setMergeQueue([]);
    } else if (mode === 'to-text' || mode === 'to-html' || mode === 'to-image') {
      setSourceDoc(null);
    }
  };

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
  };

  const activeArtifact =
    mode === 'to-image' ? (imageBundle?.primaryArtifact ?? null) : artifact;
  const activeDownloadUrl =
    mode === 'to-image' ? (imageBundleUrls?.primary ?? null) : downloadUrl;
  const hasResult = Boolean(activeArtifact && activeDownloadUrl);
  const isUploadStage =
    !isProcessing &&
    !hasResult &&
    ((mode === 'merge' && mergeQueue.length === 0) ||
      ((mode === 'to-text' || mode === 'to-html' || mode === 'to-image') && !sourceDoc));

  const acceptAttr =
    mode === 'from-markdown'
      ? '.md,.txt,.html,.htm,.rtf,text/markdown,text/plain,text/html,application/rtf'
      : '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  return (
    <section
      id={`panel-word-${mode}`}
      aria-label={modeCopy.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/word"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; {tw.backLabel}
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--word">
            <ToolIcon id={iconId} />
          </div>
          <div>
            <h1 className="workspace-title">{modeCopy.heading}</h1>
            <p className="workspace-desc">{modeCopy.subtitle}</p>
          </div>
        </div>
      </header>

      {!hasResult && (
        <PrivacyNotice variant="local" onNavigate={onNavigate} />
      )}

      <input
        ref={fileInputRef}
        type="file"
        className="file-input-hidden"
        aria-hidden="true"
        tabIndex={-1}
        multiple={mode === 'merge'}
        accept={acceptAttr}
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            if (mode === 'merge') {
              void handleAddMergeFiles(files);
            } else if (mode === 'from-markdown') {
              void handleLoadMarkdownFile(files[0]);
            } else {
              void handleLoadSingleDocx(files[0]);
            }
          }
          e.target.value = '';
        }}
      />

      {isProcessing && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={modeCopy.loaderTitle}
            subtitle={modeCopy.loaderSubtitle}
            onCancel={handleCancelProcessing}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {!isProcessing && hasResult && activeArtifact && activeDownloadUrl && (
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
                onClick={
                  mode === 'from-markdown'
                    ? clearResultAndPreview
                    : handleResetAll
                }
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
                <strong>{activeArtifact.fileName}</strong> (
                {mode === 'merge'
                  ? fmt(tw.merge.resultSummary, { count: activeArtifact.pageCount })
                  : mode === 'to-image'
                    ? fmt(tw.wordToImage.resultSummary, {
                        count: imageBundle?.individualArtifacts.length ?? 1,
                      })
                    : mode === 'to-text' || mode === 'to-html'
                      ? fmt(tw.toText.resultSummary, { words: wordCount, chars: charCount })
                      : ''}
                {formatBytes(activeArtifact.sizeBytes)})
              </p>

              <div className="workflow-result-actions">
                <a
                  href={activeDownloadUrl}
                  download={activeArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: activeArtifact.fileName })}
                </a>
                {previewText && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyPreview()}
                  >
                    {copiedPreview ? t.common.copiedToClipboard : tw.copyResultButton}
                  </button>
                )}
              </div>

              {mode === 'to-image' &&
                imageBundle &&
                imageBundleUrls &&
                imageBundle.individualArtifacts.length > 1 && (
                  <div className="result-list">
                    {imageBundle.individualArtifacts.map((item, idx) => (
                      <div key={`${item.fileName}-${idx}`} className="result-row">
                        <div className="result-row-info">
                          <span className="result-row-name">{item.fileName}</span>
                          <span className="result-row-meta">
                            {formatBytes(item.sizeBytes)}
                          </span>
                        </div>
                        <a
                          href={imageBundleUrls.individuals[idx]}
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
                  onClick={
                    mode === 'from-markdown'
                      ? clearResultAndPreview
                      : handleResetAll
                  }
                >
                  {mode === 'from-markdown'
                    ? tw.editAgainButton
                    : tw.processAnotherButton}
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
                  {tw.backToCategoryButton}
                </button>
              </div>

              <PrivacyNotice variant="done" onNavigate={onNavigate} />
            </div>

            {previewText && (
              <div className="office-preview-block">
                <div className="office-preview-header">
                  <span className="control-label">
                    {mode === 'to-html'
                      ? tw.toHtml.previewTitle
                      : tw.toText.previewTitle}
                  </span>
                  {mode === 'to-html' && (
                    <div
                      className="youtube-audio-mode"
                      role="group"
                      aria-label={tw.toHtml.previewModeAria}
                    >
                      <button
                        type="button"
                        className="category-pill"
                        aria-pressed={htmlPreviewTab === 'rendered'}
                        onClick={() => setHtmlPreviewTab('rendered')}
                      >
                        {tw.toHtml.renderedTab}
                      </button>
                      <button
                        type="button"
                        className="category-pill"
                        aria-pressed={htmlPreviewTab === 'source'}
                        onClick={() => setHtmlPreviewTab('source')}
                      >
                        {tw.toHtml.sourceTab}
                      </button>
                    </div>
                  )}
                </div>

                {mode === 'to-html' && htmlPreviewTab === 'rendered' ? (
                  <iframe
                    sandbox=""
                    srcDoc={previewText}
                    title={tw.toHtml.iframeTitle}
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
              <ToolIcon id={iconId} className="workflow-upload-icon" />
              <span>{modeCopy.heading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={modeCopy.stageTag}
            title={
              mode === 'merge'
                ? tw.merge.emptyTitle
                : mode === 'to-html'
                  ? tw.toHtml.emptyTitle
                  : mode === 'to-image'
                    ? tw.wordToImage.emptyTitle
                    : tw.toText.emptyTitle
            }
            metaLeft={mode === 'merge' ? `0 ${t.common.files}` : FORMAT_BADGE.docx}
            metaRight={
              mode === 'to-html'
                ? FORMAT_BADGE.html
                : mode === 'to-text'
                  ? FORMAT_BADGE.txtMd
                  : mode === 'to-image'
                    ? FORMAT_BADGE.img
                    : FORMAT_BADGE.docx
            }
            captionLeft={
              mode === 'merge'
                ? tw.merge.emptyCaption
                : mode === 'to-html'
                  ? tw.toHtml.emptyCaption
                  : mode === 'to-image'
                    ? tw.wordToImage.emptyCaption
                    : tw.toText.emptyCaption
            }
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
                if (mode === 'merge') {
                  void handleAddMergeFiles(e.dataTransfer.files);
                } else {
                  void handleLoadSingleDocx(e.dataTransfer.files[0]);
                }
              }
            }}
          />

          {isLoadingFiles ? (
            <GeneralLoader
              variant="panel"
              title={tw.loadingTitle}
              subtitle={tw.loadingSubtitle}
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
                  if (mode === 'merge') {
                    void handleAddMergeFiles(e.dataTransfer.files);
                  } else {
                    void handleLoadSingleDocx(e.dataTransfer.files[0]);
                  }
                }
              }}
            >
              <div className="dropzone-info">
                <span className="dropzone-title">
                  {mode === 'merge'
                    ? tw.merge.dropTitle
                    : mode === 'to-html'
                      ? tw.toHtml.dropTitle
                      : mode === 'to-image'
                        ? tw.wordToImage.dropTitle
                        : tw.toText.dropTitle}
                </span>
                <span className="dropzone-hint">
                  {mode === 'merge'
                    ? tw.merge.dropHint
                    : mode === 'to-html'
                      ? tw.toHtml.dropHint
                      : mode === 'to-image'
                        ? tw.wordToImage.dropHint
                        : tw.toText.dropHint}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {mode === 'merge'
                    ? tw.merge.pickButton
                    : mode === 'to-html'
                      ? tw.toHtml.pickButton
                      : mode === 'to-image'
                        ? tw.wordToImage.pickButton
                        : tw.toText.pickButton}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    mode === 'merge'
                      ? void handleAddSampleMergePair()
                      : void handleLoadSampleSingleDocx()
                  }
                >
                  {mode === 'merge'
                    ? tw.merge.sampleButton
                    : mode === 'to-html'
                      ? tw.toHtml.sampleButton
                      : mode === 'to-image'
                        ? tw.wordToImage.sampleButton
                        : tw.toText.sampleButton}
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

      {!isProcessing && !hasResult && mode === 'merge' && mergeQueue.length > 0 && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag={tw.merge.stageTag}
              title={fmt(tw.merge.stageTitle, { count: mergeQueue.length })}
              metaLeft={`${mergeQueue.length} ${t.common.files}`}
              metaRight={FORMAT_BADGE.docx}
              captionLeft={tw.merge.stageCaption}
              captionRight={
                insertPageBreaks
                  ? tw.merge.withPageBreaks
                  : tw.merge.withoutPageBreaks
              }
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
            <div className="dropzone">
              <div className="dropzone-info">
                <span className="dropzone-title">
                  {fmt(tw.merge.queueTitle, { count: mergeQueue.length })}
                </span>
                <span className="dropzone-hint">{tw.merge.queueHint}</span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLoadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tw.merge.addButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={isLoadingFiles}
                  onClick={handleResetAll}
                >
                  {t.common.clear}
                </button>
              </div>
            </div>

            <ul className="queue-list">
              {mergeQueue.map((item, idx) => (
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
                      aria-label={fmt(t.common.moveUpAria, { name: item.name })}
                      disabled={idx === 0}
                      onClick={() => handleMoveQueueItem(idx, -1)}
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      aria-label={fmt(t.common.moveDownAria, { name: item.name })}
                      disabled={idx === mergeQueue.length - 1}
                      onClick={() => handleMoveQueueItem(idx, 1)}
                    >
                      &darr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      aria-label={fmt(t.common.removeItemAria, { name: item.name })}
                      onClick={() => handleRemoveQueueItem(item.id)}
                    >
                      &times;
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="control-group">
              <label className="youtube-checkbox-row">
                <input
                  type="checkbox"
                  checked={insertPageBreaks}
                  onChange={(e) => setInsertPageBreaks(e.target.checked)}
                />
                <span>{tw.merge.pageBreaksCheckbox}</span>
              </label>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="word-merge-output-name">
                {t.common.outputFileName}
              </label>
              <input
                id="word-merge-output-name"
                type="text"
                className="text-input"
                value={mergeOutputName}
                onChange={(e) => setMergeOutputName(e.target.value)}
              />
            </div>

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                disabled={mergeQueue.length < 2 || isLoadingFiles}
                onClick={() => void handleExecuteMerge()}
              >
                {tw.merge.actionButton}
              </button>
            </div>
          </aside>
        </div>
      )}

      {!isProcessing &&
        !hasResult &&
        (mode === 'to-text' || mode === 'to-html' || mode === 'to-image') &&
        sourceDoc && (
          <div className="merge-grid">
            <div className="surface-pane stage-pane">
              <Stage3D
                mode="folio"
                formatTag={modeCopy.stageTag}
                title={sourceDoc.name}
                metaLeft={formatBytes(sourceDoc.sizeBytes)}
                metaRight={
                  mode === 'to-html'
                    ? FORMAT_BADGE.html
                    : mode === 'to-image'
                      ? `${imageFormat.toUpperCase()} | ${imageDpi} DPI`
                      : textTarget === 'md'
                        ? FORMAT_BADGE.md
                        : FORMAT_BADGE.txt
                }
                captionLeft={
                  mode === 'to-html'
                    ? tw.toHtml.stageCaption
                    : mode === 'to-image'
                      ? tw.wordToImage.stageCaption
                      : tw.toText.stageCaption
                }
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
                  <span className="active-file-name">{sourceDoc.name}</span>
                  <span className="active-file-specs">
                    {formatBytes(sourceDoc.sizeBytes)}
                  </span>
                </div>
                <div className="dropzone-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isLoadingFiles}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {mode === 'to-html'
                      ? tw.toHtml.replaceButton
                      : mode === 'to-image'
                        ? tw.wordToImage.replaceButton
                        : tw.toText.replaceButton}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleResetAll}
                  >
                    {t.common.clear}
                  </button>
                </div>
              </div>

              {mode === 'to-text' ? (
                <div className="control-group">
                  <span className="control-label">{t.common.outputFormat}</span>
                  <div
                    className="youtube-audio-mode"
                    role="group"
                    aria-label={tw.toText.formatAria}
                  >
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={textTarget === 'txt'}
                      onClick={() => setTextTarget('txt')}
                    >
                      {tw.toText.plainText}
                    </button>
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={textTarget === 'md'}
                      onClick={() => setTextTarget('md')}
                    >
                      {tw.toText.markdown}
                    </button>
                  </div>
                  <p className="control-help">{tw.toText.formatHelp}</p>
                </div>
              ) : mode === 'to-image' ? (
                <>
                  <div className="control-group">
                    <span className="control-label">{tw.wordToImage.formatLabel}</span>
                    <div
                      className="youtube-audio-mode"
                      role="group"
                      aria-label={tw.wordToImage.formatAria}
                    >
                      {WORD_IMAGE_FORMATS.map((fmtOpt) => (
                        <button
                          key={fmtOpt}
                          type="button"
                          className="category-pill"
                          aria-pressed={imageFormat === fmtOpt}
                          onClick={() => setImageFormat(fmtOpt)}
                        >
                          {fmtOpt.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="control-group">
                    <span className="control-label">{tw.wordToImage.dpiLabel}</span>
                    <div
                      className="youtube-audio-mode"
                      role="group"
                      aria-label={tw.wordToImage.dpiAria}
                    >
                      {WORD_IMAGE_DPIS.map((dpiOpt) => (
                        <button
                          key={dpiOpt}
                          type="button"
                          className="category-pill"
                          aria-pressed={imageDpi === dpiOpt}
                          onClick={() => setImageDpi(dpiOpt)}
                        >
                          {dpiOpt} DPI
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="control-group">
                  <span className="control-label">{tw.toHtml.standaloneLabel}</span>
                  <p className="control-help">{tw.toHtml.standaloneHelp}</p>
                </div>
              )}

              <div className="controls-cta-pin">
                <button
                  type="button"
                  className="btn-primary controls-cta-full"
                  disabled={isLoadingFiles}
                  onClick={() =>
                    mode === 'to-image'
                      ? void handleExecuteWordToImage()
                      : void handleExecuteExtract(
                          mode === 'to-html' ? 'html' : textTarget
                        )
                  }
                >
                  {mode === 'to-html'
                    ? tw.toHtml.actionButton
                    : mode === 'to-image'
                      ? tw.wordToImage.actionButton
                      : tw.toText.actionButton}
                </button>
              </div>
            </aside>
          </div>
        )}

      {!isProcessing && !hasResult && mode === 'from-markdown' && (
        <div className="office-editor-workbench">
          <div className="surface-pane office-editor-card">
            <div className="office-editor-toolbar">
              <div className="control-group office-title-field">
                <label className="control-label" htmlFor="md-doc-title">
                  {tw.fromMarkdown.titleLabel}
                </label>
                <input
                  id="md-doc-title"
                  type="text"
                  className="text-input"
                  placeholder={tw.fromMarkdown.titlePlaceholder}
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                />
              </div>
              <div className="dropzone-actions office-toolbar-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tw.fromMarkdown.uploadButton}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setMarkdownText(SAMPLE_MARKDOWN);
                    setSourceKind('md');
                    setDocTitle('Laporan-Ringkas-Redaksi');
                    setErrorMessage('');
                    setDataClearedNotice(false);
                  }}
                >
                  {tw.fromMarkdown.sampleButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setMarkdownText('');
                    setSourceKind('md');
                    setErrorMessage('');
                  }}
                >
                  {tw.fromMarkdown.emptyButton}
                </button>
              </div>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="md-editor-textarea">
                {tw.fromMarkdown.editorLabel}
              </label>
              <textarea
                id="md-editor-textarea"
                className="text-input office-code-textarea"
                rows={14}
                placeholder={tw.fromMarkdown.editorPlaceholder}
                value={markdownText}
                onChange={(e) => {
                  setMarkdownText(e.target.value);
                  if (errorMessage) {
                    setErrorMessage('');
                  }
                  if (dataClearedNotice) {
                    setDataClearedNotice(false);
                  }
                }}
              />
            </div>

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

            <div className="youtube-cta-row">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                disabled={!markdownText.trim() || isLoadingFiles}
                onClick={() => void handleExecuteMarkdownToWord()}
              >
                {tw.fromMarkdown.actionButton}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
