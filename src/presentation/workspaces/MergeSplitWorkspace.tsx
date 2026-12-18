import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentInput, SplitResult } from '@/domain/entities/Document';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import { formatBytes, readFileToDocumentInput } from '../utils/fileHelpers';

interface MergeSplitWorkspaceProps {
  mode: 'merge' | 'split';
  motionPaused: boolean;
  onBackHome?: () => void;
  onNavigate?: (path: string) => void;
}

interface QueuedPdfItem {
  doc: DocumentInput;
  pageCount: number;
}

const MERGE_FORMAT_LABEL = 'PDF';
const SPLIT_FORMAT_LABEL = 'PDF / ZIP';

export const MergeSplitWorkspace: React.FC<MergeSplitWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackHome,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tm = t.mergeSplit.merge;
  const ts = t.mergeSplit.split;
  const tmc = t.mergeSplit.common;

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const splitInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [dataClearedNotice, setDataClearedNotice] = useState(false);

  const [mergeQueue, setMergeQueue] = useState<QueuedPdfItem[]>([]);
  const [mergeOutputName, setMergeOutputName] = useState(() => tm.defaultOutputName);
  const {
    artifact: mergeArtifact,
    url: mergeDownloadUrl,
    setArtifact: setMergeArtifact,
    clear: clearMergeOutput,
  } = useArtifactUrl();

  const [splitSource, setSplitSource] = useState<QueuedPdfItem | null>(null);
  const [splitRangeInput, setSplitRangeInput] = useState('1-2, 3');
  const {
    result: splitResult,
    urls: splitUrls,
    setBundle: setSplitBundle,
    clear: clearSplitOutput,
  } = useArtifactBundleUrls<SplitResult>();

  const { purgeNow } = usePurgeableSession(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearMergeOutput();
    clearSplitOutput();
    setMergeQueue([]);
    setSplitSource(null);
    setErrorMessage('');
    setIsProcessing(false);
    setIsLoadingFiles(false);
  });

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const handleCancelProcessing = () => {
    abortControllerRef.current?.abort();
  };

  const handleAddMergeFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) {
      return;
    }
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearMergeOutput();

    try {
      const added: QueuedPdfItem[] = [];
      for (const file of arr) {
        const doc = await readFileToDocumentInput(file);
        const pageCount = await container.mergePdfUseCase.inspectPageCount(doc.bytes);
        added.push({ doc, pageCount });
      }
      setMergeQueue((prev) => [...prev, ...added]);
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : tm.readError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleAddSamplePair = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearMergeOutput();

    try {
      const doc1 = await container.createSamplePdfUseCase.execute('laporan');
      const doc2 = await container.createSamplePdfUseCase.execute('lampiran');
      const p1 = await container.mergePdfUseCase.inspectPageCount(doc1.bytes);
      const p2 = await container.mergePdfUseCase.inspectPageCount(doc2.bytes);
      setMergeQueue((prev) => [
        ...prev,
        { doc: doc1, pageCount: p1 },
        { doc: doc2, pageCount: p2 },
      ]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t.common.createSampleFailed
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
    clearMergeOutput();
    setMergeQueue((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleRemoveQueueItem = (id: string) => {
    clearMergeOutput();
    setMergeQueue((prev) => prev.filter((item) => item.doc.id !== id));
  };

  const handleExecuteMerge = async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearMergeOutput();

    try {
      const artifact = await container.mergePdfUseCase.execute(
        mergeQueue.map((item) => item.doc),
        mergeOutputName.trim() || tm.defaultOutputName,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setMergeArtifact(artifact);
      setMergeQueue([]);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : tm.mergeError
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleLoadSplitFile = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearSplitOutput();

    try {
      const doc = await readFileToDocumentInput(file);
      const pageCount = await container.mergePdfUseCase.inspectPageCount(doc.bytes);
      setSplitSource({ doc, pageCount });
      setSplitRangeInput(
        pageCount > 1 ? `1-${Math.max(1, pageCount - 1)}, ${pageCount}` : '1'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : ts.readError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadSplitSample = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearSplitOutput();

    try {
      const doc = await container.createSamplePdfUseCase.execute('laporan');
      const pageCount = await container.mergePdfUseCase.inspectPageCount(doc.bytes);
      setSplitSource({ doc, pageCount });
      setSplitRangeInput(pageCount >= 3 ? '1-2, 3' : `1-${pageCount}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t.common.createSampleFailed
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleExecuteSplit = async () => {
    if (!splitSource) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearSplitOutput();

    try {
      const result = await container.splitPdfUseCase.execute(
        splitSource.doc,
        splitRangeInput,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setSplitBundle(result);
      setSplitSource(null);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : ts.splitError
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleResetActive = () => {
    setDataClearedNotice(false);
    purgeNow();
  };

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
  };

  const totalMergePages = useMemo(
    () => mergeQueue.reduce((acc, item) => acc + item.pageCount, 0),
    [mergeQueue]
  );

  const hasResult =
    (mode === 'merge' && Boolean(mergeArtifact && mergeDownloadUrl)) ||
    (mode === 'split' && Boolean(splitResult && splitUrls));

  const isUploadStage =
    !isProcessing &&
    !hasResult &&
    ((mode === 'merge' && mergeQueue.length === 0) ||
      (mode === 'split' && !splitSource));

  const pageHeading = mode === 'merge' ? tm.heading : ts.heading;
  const pageSubtitle = mode === 'merge' ? tm.subtitle : ts.subtitle;

  return (
    <section
      id={mode === 'merge' ? 'panel-merge' : 'panel-split'}
      aria-label={pageHeading}
      className="workspace-panel"
    >
      <div className="tool-page-header">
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
          <div
            className={`tool-icon-frame tool-icon-frame--${mode} tool-page-icon-frame`}
          >
            <ToolIcon id={mode} />
          </div>
          <div>
            <h1 className="workspace-title">{pageHeading}</h1>
            <p className="workspace-desc">{pageSubtitle}</p>
          </div>
        </div>
      </div>

      {!hasResult && (
        <PrivacyNotice variant="local" onNavigate={onNavigate} />
      )}

      {mode === 'merge' ? (
        <input
          ref={mergeInputRef}
          type="file"
          className="file-input-hidden"
          aria-hidden="true"
          tabIndex={-1}
          multiple
          accept=".pdf,application/pdf"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void handleAddMergeFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />
      ) : (
        <input
          ref={splitInputRef}
          type="file"
          className="file-input-hidden"
          aria-hidden="true"
          tabIndex={-1}
          accept=".pdf,application/pdf"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void handleLoadSplitFile(file);
            }
            e.target.value = '';
          }}
        />
      )}

      {isProcessing && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={mode === 'merge' ? tm.loaderTitle : ts.loaderTitle}
            subtitle={tmc.processingSubtitle}
            onCancel={handleCancelProcessing}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {!isProcessing && mode === 'merge' && mergeArtifact && mergeDownloadUrl && (
        <div className="workflow-result-stage">
          <div
            className="surface-pane workflow-result-card"
            role="status"
            aria-live="polite"
          >
            <div className="workflow-result-top">
              <button
                type="button"
                className="workflow-back-circle"
                aria-label={tm.backAria}
                title={t.common.backToSettings}
                onClick={handleResetActive}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">{t.common.done}</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">{t.common.documentReadyToDownload}</h2>
              <p className="workflow-result-summary">
                <strong>{mergeArtifact.fileName}</strong> (
                {fmt(tm.resultSummary, {
                  pages: mergeArtifact.pageCount,
                  size: formatBytes(mergeArtifact.sizeBytes),
                })}
                )
              </p>

              <div className="workflow-result-actions">
                <a
                  href={mergeDownloadUrl}
                  download={mergeArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: mergeArtifact.fileName })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetActive}
                >
                  {tm.anotherButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handlePurgeNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                {onBackHome && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={onBackHome}
                  >
                    {t.common.backToHome}
                  </button>
                )}
              </div>

              <PrivacyNotice variant="done" onNavigate={onNavigate} />
            </div>
          </div>
        </div>
      )}

      {!isProcessing && mode === 'split' && splitResult && splitUrls && (
        <div className="workflow-result-stage">
          <div
            className="surface-pane workflow-result-card"
            role="status"
            aria-live="polite"
          >
            <div className="workflow-result-top">
              <button
                type="button"
                className="workflow-back-circle"
                aria-label={ts.backAria}
                title={t.common.backToSettings}
                onClick={handleResetActive}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">{t.common.done}</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">{t.common.documentReadyToDownload}</h2>
              <p className="workflow-result-summary">
                <strong>{splitResult.primaryArtifact.fileName}</strong> (
                {fmt(ts.resultSummary, {
                  count: splitResult.individualArtifacts.length,
                  size: formatBytes(splitResult.primaryArtifact.sizeBytes),
                })}
                )
              </p>

              <div className="workflow-result-actions">
                <a
                  href={splitUrls.primary}
                  download={splitResult.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: splitResult.primaryArtifact.fileName })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetActive}
                >
                  {ts.anotherButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handlePurgeNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                {onBackHome && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={onBackHome}
                  >
                    {t.common.backToHome}
                  </button>
                )}
              </div>

              <PrivacyNotice variant="done" onNavigate={onNavigate} />
            </div>

            {splitResult.individualArtifacts.length > 1 && (
              <div className="result-list">
                {splitResult.individualArtifacts.map((art, idx) => (
                  <div key={`${art.fileName}-${idx}`} className="result-row">
                    <div className="result-row-info">
                      <span className="result-row-name">{art.fileName}</span>
                      <span className="result-row-meta">
                        {art.pageCount} {t.common.pages} | {formatBytes(art.sizeBytes)}
                      </span>
                    </div>
                    <a
                      href={splitUrls.individuals[idx]}
                      download={art.fileName}
                      className="btn-secondary download-link"
                    >
                      {t.common.download}
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {isUploadStage && (
        <div className="workflow-upload-stage surface-pane">
          <div className="workflow-upload-head">
            <div className="workflow-upload-pill">
              <ToolIcon id={mode} className="workflow-upload-icon" />
              <span>{pageHeading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={mode === 'merge' ? tm.stageTag : ts.stageTag}
            title={mode === 'merge' ? tm.emptyTitle : ts.emptyTitle}
            metaLeft={`0 ${t.common.pagesShort}`}
            metaRight={mode === 'merge' ? MERGE_FORMAT_LABEL : SPLIT_FORMAT_LABEL}
            captionLeft={mode === 'merge' ? tm.emptyCaption : ts.emptyCaption}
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
                  void handleLoadSplitFile(e.dataTransfer.files[0]);
                }
              }
            }}
          />

          {isLoadingFiles ? (
            <GeneralLoader
              variant="panel"
              title={tmc.loadingTitle}
              subtitle={tmc.loadingSubtitle}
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
                    void handleLoadSplitFile(e.dataTransfer.files[0]);
                  }
                }
              }}
            >
              <div className="dropzone-info">
                <span className="dropzone-title">
                  {mode === 'merge' ? tm.dropTitle : ts.dropTitle}
                </span>
                <span className="dropzone-hint">
                  {mode === 'merge' ? tm.dropHint : ts.dropHint}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() =>
                    mode === 'merge'
                      ? mergeInputRef.current?.click()
                      : splitInputRef.current?.click()
                  }
                >
                  {mode === 'merge' ? tm.pickButton : ts.pickButton}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    mode === 'merge'
                      ? void handleAddSamplePair()
                      : void handleLoadSplitSample()
                  }
                >
                  {mode === 'merge' ? tm.sampleButton : ts.sampleButton}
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

      {!isProcessing && !hasResult && !isUploadStage && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            {mode === 'merge' ? (
              <Stage3D
                mode="folio"
                formatTag={tm.stageTag}
                title={fmt(tm.queueStageTitle, { count: mergeQueue.length })}
                metaLeft={`${totalMergePages} ${t.common.pagesShort}`}
                metaRight={MERGE_FORMAT_LABEL}
                captionLeft={tm.queueStageCaption}
                captionRight={`${mergeQueue.length} ${t.common.files}`}
                motionPaused={motionPaused}
              />
            ) : (
              <Stage3D
                mode="fan"
                formatTag={ts.stageTag}
                title={splitSource?.doc.name ?? ''}
                metaLeft={`${splitSource?.pageCount ?? 0} ${t.common.pagesShort}`}
                metaRight={splitRangeInput || '-'}
                captionLeft={ts.stageCaption}
                captionRight={SPLIT_FORMAT_LABEL}
                motionPaused={motionPaused}
              />
            )}

            {isLoadingFiles && (
              <GeneralLoader
                variant="panel"
                title={tmc.inspectingTitle}
                subtitle={tmc.inspectingSubtitle}
                motionPaused={motionPaused}
              />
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

          <aside className="surface-pane controls-pane">
            {mode === 'merge' ? (
              <>
                <div className="dropzone">
                  <div className="dropzone-info">
                    <span className="dropzone-title">
                      {fmt(tm.queueCountTitle, { count: mergeQueue.length })}
                    </span>
                    <span className="dropzone-hint">
                      {fmt(tm.queueHint, { pages: totalMergePages })}
                    </span>
                  </div>
                  <div className="dropzone-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={isLoadingFiles}
                      onClick={() => mergeInputRef.current?.click()}
                    >
                      {tm.addMoreButton}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={isLoadingFiles}
                      onClick={handleResetActive}
                    >
                      {t.common.clear}
                    </button>
                  </div>
                </div>

                <ul className="queue-list">
                  {mergeQueue.map((item, idx) => (
                    <li key={item.doc.id} className="queue-row">
                      <span className="queue-order">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="queue-info">
                        <span className="queue-name" title={item.doc.name}>
                          {item.doc.name}
                        </span>
                        <span className="queue-pages">
                          {item.pageCount} {t.common.pages} | {formatBytes(item.doc.sizeBytes)}
                        </span>
                      </div>
                      <div className="queue-controls">
                        <button
                          type="button"
                          className="mini-action-btn"
                          aria-label={fmt(t.common.moveUpAria, { name: item.doc.name })}
                          disabled={idx === 0}
                          onClick={() => handleMoveQueueItem(idx, -1)}
                        >
                          &uarr;
                        </button>
                        <button
                          type="button"
                          className="mini-action-btn"
                          aria-label={fmt(t.common.moveDownAria, { name: item.doc.name })}
                          disabled={idx === mergeQueue.length - 1}
                          onClick={() => handleMoveQueueItem(idx, 1)}
                        >
                          &darr;
                        </button>
                        <button
                          type="button"
                          className="mini-action-btn"
                          aria-label={fmt(t.common.removeItemAria, { name: item.doc.name })}
                          onClick={() => handleRemoveQueueItem(item.doc.id)}
                        >
                          &times;
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="control-group">
                  <label className="control-label" htmlFor="merge-output-name">
                    {t.common.outputFileName}
                  </label>
                  <input
                    id="merge-output-name"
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
                    {tm.actionButton}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="active-file-bar">
                  <div className="active-file-meta">
                    <span className="active-file-name">
                      {splitSource?.doc.name}
                    </span>
                    <span className="active-file-specs">
                      {splitSource?.pageCount} {t.common.pages} |{' '}
                      {splitSource ? formatBytes(splitSource.doc.sizeBytes) : ''}
                    </span>
                  </div>
                  <div className="dropzone-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={isLoadingFiles}
                      onClick={() => splitInputRef.current?.click()}
                    >
                      {ts.replaceButton}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={handleResetActive}
                    >
                      {t.common.clear}
                    </button>
                  </div>
                </div>

                <div className="control-group">
                  <label className="control-label" htmlFor="split-range-input">
                    {ts.rangeLabel}
                  </label>
                  <input
                    id="split-range-input"
                    type="text"
                    className="text-input"
                    placeholder={ts.rangePlaceholder}
                    value={splitRangeInput}
                    onChange={(e) => setSplitRangeInput(e.target.value)}
                  />
                  <p className="control-help">
                    {ts.rangeHelpPrefix}{' '}
                    <code>1-2, 3</code> {ts.rangeHelpSuffix}
                  </p>
                </div>

                <div className="controls-cta-pin">
                  <button
                    type="button"
                    className="btn-primary controls-cta-full"
                    disabled={!splitSource || !splitRangeInput.trim() || isLoadingFiles}
                    onClick={() => void handleExecuteSplit()}
                  >
                    {ts.actionButton}
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </section>
  );
};
