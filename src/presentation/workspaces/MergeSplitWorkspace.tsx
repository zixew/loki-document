import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentInput, SplitResult } from '@/domain/entities/Document';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { PrintLoader } from '../components/PrintLoader';
import { Stage3D } from '../components/Stage3D';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { formatBytes, readFileToDocumentInput } from '../utils/fileHelpers';

interface MergeSplitWorkspaceProps {
  motionPaused: boolean;
  initialMode?: 'merge' | 'split';
  presetNonce?: number;
}

interface QueuedPdfItem {
  doc: DocumentInput;
  pageCount: number;
}

export const MergeSplitWorkspace: React.FC<MergeSplitWorkspaceProps> = ({
  motionPaused,
  initialMode = 'merge',
  presetNonce = 0,
}) => {
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const splitInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [mode, setMode] = useState<'merge' | 'split'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, presetNonce]);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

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

  const handleAddMergeFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) {
      return;
    }
    setIsBusy(true);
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
      setIsBusy(false);
    }
  };

  const handleAddSamplePair = async () => {
    setIsBusy(true);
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
      setIsBusy(false);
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

    setIsBusy(true);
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
        setIsBusy(false);
      }
    }
  };

  const handleLoadSplitFile = async (file: File) => {
    setIsBusy(true);
    setErrorMessage('');
    clearSplitOutput();

    try {
      const doc = await readFileToDocumentInput(file);
      const pageCount = await container.mergePdfUseCase.inspectPageCount(doc.bytes);
      setSplitSource({ doc, pageCount });
      setSplitRangeInput(pageCount > 1 ? `1-${Math.max(1, pageCount - 1)}, ${pageCount}` : '1');
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal memuat berkas PDF untuk dipisahkan.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoadSplitSample = async () => {
    setIsBusy(true);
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
      setIsBusy(false);
    }
  };

  const handleExecuteSplit = async () => {
    if (!splitSource) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsBusy(true);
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
        setIsBusy(false);
      }
    }
  };

  const totalMergePages = useMemo(
    () => mergeQueue.reduce((acc, item) => acc + item.pageCount, 0),
    [mergeQueue]
  );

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

        <div className="segmented" role="group" aria-label="Mode Gabung atau Pisah">
          <button
            type="button"
            className="segmented-btn"
            aria-pressed={mode === 'merge'}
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
            onClick={() => {
              setMode('split');
              setErrorMessage('');
            }}
          >
            Pisah Halaman
          </button>
        </div>
      </div>

      <div className="merge-grid">
        <div className="surface-pane stage-pane">
          {mode === 'merge' ? (
            <Stage3D
              mode={mergeQueue.length === 0 ? 'empty' : 'folio'}
              formatTag="GABUNG PDF"
              title={
                mergeQueue.length === 0
                  ? 'Antrean PDF kosong'
                  : `${mergeQueue.length} berkas dalam antrean`
              }
              metaLeft={`${totalMergePages} hal`}
              metaRight="PDF"
              captionLeft="Susun urutan berkas di panel kanan sebelum menggabungkan"
              captionRight={`${mergeQueue.length} berkas`}
              motionPaused={motionPaused}
            />
          ) : (
            <Stage3D
              mode={splitSource ? 'fan' : 'empty'}
              formatTag="PISAH PDF"
              title={splitSource ? splitSource.doc.name : 'Belum ada PDF dipilih'}
              metaLeft={splitSource ? `${splitSource.pageCount} hal` : '0 hal'}
              metaRight={splitRangeInput || '-'}
              captionLeft="Masukkan rentang halaman dipisahkan tanda koma (contoh: 1-2, 3)"
              captionRight="PDF / ZIP"
              motionPaused={motionPaused}
            />
          )}

          {isBusy && (
            <PrintLoader
              title="Memproses Struktur PDF"
              description="Menyalin dan menyusun halaman dokumen secara lokal..."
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

        <div className="surface-pane controls-pane">
          {mode === 'merge' ? (
            <>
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

              <div className="dropzone">
                <div className="dropzone-info">
                  <span className="dropzone-title">Antrean Penggabungan</span>
                  <span className="dropzone-hint">
                    Tambahkan minimal 2 berkas PDF untuk digabungkan berurutan.
                  </span>
                </div>
                <div className="dropzone-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isBusy}
                    onClick={() => mergeInputRef.current?.click()}
                  >
                    Tambah PDF
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    disabled={isBusy}
                    onClick={() => void handleAddSamplePair()}
                  >
                    Tambah Contoh PDF
                  </button>
                </div>
              </div>

              {mergeQueue.length > 0 && (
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
              )}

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

              <button
                type="button"
                className="btn-primary"
                disabled={mergeQueue.length < 2 || isBusy}
                onClick={() => void handleExecuteMerge()}
              >
                {isBusy ? 'Menggabungkan...' : 'Gabungkan PDF'}
              </button>

              {mergeArtifact && mergeDownloadUrl && (
                <div
                  className="state-panel state-panel--complete"
                  role="status"
                  aria-live="polite"
                >
                  <div className="state-heading-row">
                    <h3 className="state-title">Penggabungan Berhasil</h3>
                    <span className="state-metric">
                      {formatBytes(mergeArtifact.sizeBytes)}
                    </span>
                  </div>
                  <p className="control-help">
                    {mergeArtifact.fileName} terdiri dari {mergeArtifact.pageCount}{' '}
                    halaman gabungan.
                  </p>
                  <a
                    href={mergeDownloadUrl}
                    download={mergeArtifact.fileName}
                    className="btn-primary download-link"
                  >
                    Unduh {mergeArtifact.fileName}
                  </a>
                </div>
              )}
            </>
          ) : (
            <>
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

              <div className="dropzone">
                <div className="dropzone-info">
                  <span className="dropzone-title">
                    {splitSource ? splitSource.doc.name : 'Pilih Berkas PDF Sumber'}
                  </span>
                  <span className="dropzone-hint">
                    {splitSource
                      ? `Total ${splitSource.pageCount} halaman (${formatBytes(
                          splitSource.doc.sizeBytes
                        )})`
                      : 'Muat PDF untuk dipisahkan ke beberapa berkas berdasarkan rentang halaman.'}
                  </span>
                </div>
                <div className="dropzone-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isBusy}
                    onClick={() => splitInputRef.current?.click()}
                  >
                    Pilih PDF
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    disabled={isBusy}
                    onClick={() => void handleLoadSplitSample()}
                  >
                    Buat PDF Contoh Nyata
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

              <button
                type="button"
                className="btn-primary"
                disabled={!splitSource || !splitRangeInput.trim() || isBusy}
                onClick={() => void handleExecuteSplit()}
              >
                {isBusy ? 'Memisahkan...' : 'Pisahkan Halaman'}
              </button>

              {splitResult && splitUrls && (
                <div
                  className="state-panel state-panel--complete"
                  role="status"
                  aria-live="polite"
                >
                  <div className="state-heading-row">
                    <h3 className="state-title">Pemisahan Selesai</h3>
                    <span className="state-metric">
                      {formatBytes(splitResult.primaryArtifact.sizeBytes)}
                    </span>
                  </div>

                  <a
                    href={splitUrls.primary}
                    download={splitResult.primaryArtifact.fileName}
                    className="btn-primary download-link"
                  >
                    Unduh {splitResult.primaryArtifact.fileName}
                  </a>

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
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
};
