import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentInput, SplitResult } from '@/domain/entities/Document';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { formatBytes, readFileToDocumentInput } from '../utils/fileHelpers';

interface MergeSplitWorkspaceProps {
  motionPaused: boolean;
  initialMode?: 'merge' | 'split';
  presetNonce?: number;
  onBackHome?: () => void;
}

interface QueuedPdfItem {
  doc: DocumentInput;
  pageCount: number;
}

export const MergeSplitWorkspace: React.FC<MergeSplitWorkspaceProps> = ({
  motionPaused,
  initialMode = 'merge',
  presetNonce = 0,
  onBackHome,
}) => {
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const splitInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [mode, setMode] = useState<'merge' | 'split'>(initialMode);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, presetNonce]);

  const [mergeQueue, setMergeQueue] = useState<QueuedPdfItem[]>([]);
  const [mergeOutputName, setMergeOutputName] = useState('LokiDocument-Gabungan.pdf');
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

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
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
          : 'Gagal membaca salah satu berkas PDF.'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleAddSamplePair = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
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
        err instanceof Error ? err.message : 'Gagal membuat contoh PDF.'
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
        mergeOutputName.trim() || 'LokiDocument-Gabungan.pdf',
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setMergeArtifact(artifact);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal menggabungkan antrean PDF.'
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
          : 'Gagal memuat berkas PDF untuk dipisahkan.'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadSplitSample = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearSplitOutput();

    try {
      const doc = await container.createSamplePdfUseCase.execute('laporan');
      const pageCount = await container.mergePdfUseCase.inspectPageCount(doc.bytes);
      setSplitSource({ doc, pageCount });
      setSplitRangeInput(pageCount >= 3 ? '1-2, 3' : `1-${pageCount}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat berkas contoh PDF.'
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
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal memisahkan halaman PDF.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleResetActive = () => {
    setErrorMessage('');
    if (mode === 'merge') {
      clearMergeOutput();
      setMergeQueue([]);
    } else {
      clearSplitOutput();
      setSplitSource(null);
    }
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

  return (
    <section
      id="panel-merge"
      role="tabpanel"
      aria-labelledby="tab-merge"
      className="workspace-panel"
    >
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Gabung &amp; Pisah Halaman PDF</h1>
          <p className="workspace-desc">
            Susun beberapa berkas PDF menjadi satu bundel utuh atau pisahkan halaman
            tertentu berdasarkan rentang halaman presisi.
          </p>
        </div>

        <div className="dropzone-actions">
          <div className="segmented" role="group" aria-label="Mode Gabung atau Pisah">
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={mode === 'merge'}
              disabled={isProcessing}
              onClick={() => {
                setMode('merge');
                setErrorMessage('');
              }}
            >
              Gabung PDF
            </button>
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={mode === 'split'}
              disabled={isProcessing}
              onClick={() => {
                setMode('split');
                setErrorMessage('');
              }}
            >
              Pisah Halaman
            </button>
          </div>
          {onBackHome && (
            <button
              type="button"
              className="btn-ghost"
              onClick={onBackHome}
            >
              &larr; Semua Alat
            </button>
          )}
        </div>
      </div>

      <input
        ref={mergeInputRef}
        type="file"
        className="file-input-hidden"
        multiple
        accept=".pdf,application/pdf"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleAddMergeFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <input
        ref={splitInputRef}
        type="file"
        className="file-input-hidden"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleLoadSplitFile(file);
          }
          e.target.value = '';
        }}
      />

      {isProcessing && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={
              mode === 'merge'
                ? 'Menggabungkan Berkas PDF'
                : 'Memisahkan Halaman PDF'
            }
            subtitle="Menyalin dan menyusun struktur halaman PDF secara lokal di peramban..."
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
                aria-label="Kembali ke antrean penggabungan"
                title="Kembali ke pengaturan"
                onClick={clearMergeOutput}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">Selesai</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">Dokumen Anda siap diunduh</h2>
              <p className="workflow-result-summary">
                <strong>{mergeArtifact.fileName}</strong> ({mergeArtifact.pageCount}{' '}
                halaman gabungan | {formatBytes(mergeArtifact.sizeBytes)})
              </p>

              <div className="workflow-result-actions">
                <a
                  href={mergeDownloadUrl}
                  download={mergeArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  Unduh {mergeArtifact.fileName}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetActive}
                >
                  Gabungkan Berkas Lain
                </button>
                {onBackHome && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={onBackHome}
                  >
                    Kembali ke Beranda
                  </button>
                )}
              </div>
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
                aria-label="Kembali ke pengaturan pemisahan"
                title="Kembali ke pengaturan"
                onClick={clearSplitOutput}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">Selesai</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">Dokumen Anda siap diunduh</h2>
              <p className="workflow-result-summary">
                <strong>{splitResult.primaryArtifact.fileName}</strong> (
                {splitResult.individualArtifacts.length} berkas keluaran |{' '}
                {formatBytes(splitResult.primaryArtifact.sizeBytes)})
              </p>

              <div className="workflow-result-actions">
                <a
                  href={splitUrls.primary}
                  download={splitResult.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  Unduh {splitResult.primaryArtifact.fileName}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetActive}
                >
                  Pisahkan Berkas Lain
                </button>
                {onBackHome && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={onBackHome}
                  >
                    Kembali ke Beranda
                  </button>
                )}
              </div>
            </div>

            {splitResult.individualArtifacts.length > 1 && (
              <div className="result-list">
                {splitResult.individualArtifacts.map((art, idx) => (
                  <div key={`${art.fileName}-${idx}`} className="result-row">
                    <div className="result-row-info">
                      <span className="result-row-name">{art.fileName}</span>
                      <span className="result-row-meta">
                        {art.pageCount} halaman | {formatBytes(art.sizeBytes)}
                      </span>
                    </div>
                    <a
                      href={splitUrls.individuals[idx]}
                      download={art.fileName}
                      className="btn-secondary download-link"
                    >
                      Unduh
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
              <ToolIcon
                id={mode === 'merge' ? 'merge' : 'split'}
                className="workflow-upload-icon"
              />
              <span>{mode === 'merge' ? 'Gabung PDF' : 'Pisah Halaman PDF'}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={mode === 'merge' ? 'GABUNG PDF' : 'PISAH PDF'}
            title={
              mode === 'merge' ? 'Antrean PDF kosong' : 'Belum ada PDF dipilih'
            }
            metaLeft="0 hal"
            metaRight={mode === 'merge' ? 'PDF' : 'PDF / ZIP'}
            captionLeft={
              mode === 'merge'
                ? 'Tarik beberapa berkas PDF atau pilih dari perangkat'
                : 'Tarik satu berkas PDF untuk memisahkan rentang halaman'
            }
            captionRight="100% Lokal"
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
              title="Memuat Struktur PDF"
              subtitle="Membaca jumlah halaman dan menyiapkan antrean lokal..."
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
                  {mode === 'merge'
                    ? 'Pilih Berkas PDF untuk Digabungkan'
                    : 'Pilih Berkas PDF untuk Dipisahkan'}
                </span>
                <span className="dropzone-hint">
                  {mode === 'merge'
                    ? 'Tambahkan minimal 2 berkas PDF untuk menyusun satu bundel utuh.'
                    : 'Muat PDF lalu tentukan rentang halaman seperti 1-2, 3.'}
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
                  {mode === 'merge' ? 'Pilih Berkas PDF' : 'Pilih PDF'}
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
                  {mode === 'merge'
                    ? 'Tambah Contoh PDF'
                    : 'Buat PDF Contoh Nyata'}
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="state-panel state-panel--error" role="alert">
              <div className="state-heading-row">
                <h3 className="state-title">Periksa Masukan Anda</h3>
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
                formatTag="GABUNG PDF"
                title={`${mergeQueue.length} berkas dalam antrean`}
                metaLeft={`${totalMergePages} hal`}
                metaRight="PDF"
                captionLeft="Susun urutan berkas di panel kanan sebelum menggabungkan"
                captionRight={`${mergeQueue.length} berkas`}
                motionPaused={motionPaused}
              />
            ) : (
              <Stage3D
                mode="fan"
                formatTag="PISAH PDF"
                title={splitSource?.doc.name ?? ''}
                metaLeft={`${splitSource?.pageCount ?? 0} hal`}
                metaRight={splitRangeInput || '-'}
                captionLeft="Masukkan rentang halaman dipisahkan tanda koma (contoh: 1-2, 3)"
                captionRight="PDF / ZIP"
                motionPaused={motionPaused}
              />
            )}

            {isLoadingFiles && (
              <GeneralLoader
                variant="panel"
                title="Memeriksa Berkas PDF"
                subtitle="Membaca struktur halaman dokumen secara lokal..."
                motionPaused={motionPaused}
              />
            )}

            {errorMessage && (
              <div className="state-panel state-panel--error" role="alert">
                <div className="state-heading-row">
                  <h3 className="state-title">Periksa Masukan Anda</h3>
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
                      Antrean Penggabungan ({mergeQueue.length})
                    </span>
                    <span className="dropzone-hint">
                      Total {totalMergePages} halaman siap disatukan.
                    </span>
                  </div>
                  <div className="dropzone-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={isLoadingFiles}
                      onClick={() => mergeInputRef.current?.click()}
                    >
                      + Tambah PDF
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={isLoadingFiles}
                      onClick={handleResetActive}
                    >
                      Bersihkan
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
                          {item.pageCount} halaman | {formatBytes(item.doc.sizeBytes)}
                        </span>
                      </div>
                      <div className="queue-controls">
                        <button
                          type="button"
                          className="mini-action-btn"
                          aria-label={`Naikkan ${item.doc.name}`}
                          disabled={idx === 0}
                          onClick={() => handleMoveQueueItem(idx, -1)}
                        >
                          &uarr;
                        </button>
                        <button
                          type="button"
                          className="mini-action-btn"
                          aria-label={`Turunkan ${item.doc.name}`}
                          disabled={idx === mergeQueue.length - 1}
                          onClick={() => handleMoveQueueItem(idx, 1)}
                        >
                          &darr;
                        </button>
                        <button
                          type="button"
                          className="mini-action-btn"
                          aria-label={`Hapus ${item.doc.name}`}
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
                    Nama Berkas Keluaran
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
                    Gabungkan PDF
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
                      {splitSource?.pageCount} halaman |{' '}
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
                      Ganti PDF
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={handleResetActive}
                    >
                      Bersihkan
                    </button>
                  </div>
                </div>

                <div className="control-group">
                  <label className="control-label" htmlFor="split-range-input">
                    Rentang Halaman
                  </label>
                  <input
                    id="split-range-input"
                    type="text"
                    className="text-input"
                    placeholder="Contoh: 1-2, 3"
                    value={splitRangeInput}
                    onChange={(e) => setSplitRangeInput(e.target.value)}
                  />
                  <p className="control-help">
                    Pisahkan setiap berkas keluaran dengan koma. Contoh:{' '}
                    <code>1-2, 3</code> menghasilkan 2 berkas PDF terpisah.
                  </p>
                </div>

                <div className="controls-cta-pin">
                  <button
                    type="button"
                    className="btn-primary controls-cta-full"
                    disabled={!splitSource || !splitRangeInput.trim() || isLoadingFiles}
                    onClick={() => void handleExecuteSplit()}
                  >
                    Pisahkan Halaman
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
