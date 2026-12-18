import React, { useEffect, useRef, useState } from 'react';
import type { DocumentInput } from '@/domain/entities/Document';
import type { WordExportTarget } from '@/domain/entities/OfficeTools';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactUrl } from '../hooks/useObjectUrl';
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

interface ModeMeta {
  iconId: ToolIconId;
  heading: string;
  subtitle: string;
  stageTag: string;
  loaderTitle: string;
  loaderSubtitle: string;
}

const MODE_META: Record<WordToolMode, ModeMeta> = {
  merge: {
    iconId: 'word-merge',
    heading: 'Gabung Word (.docx)',
    subtitle:
      'Susun urutan beberapa berkas Word (.docx) dan gabungkan menjadi satu dokumen utuh di peramban Anda.',
    stageTag: 'GABUNG DOCX',
    loaderTitle: 'Menggabungkan Berkas Word',
    loaderSubtitle:
      'Menyatukan isi paragraf, gaya, dan struktur dokumen .docx secara lokal...',
  },
  'to-text': {
    iconId: 'word-to-text',
    heading: 'Word ke Teks / Markdown',
    subtitle:
      'Ekstrak isi berkas Word (.docx) menjadi teks polos (.txt) atau Markdown (.md) lengkap dengan hitungan kata.',
    stageTag: 'DOCX KE TEKS',
    loaderTitle: 'Mengekstrak Isi Dokumen Word',
    loaderSubtitle:
      'Membaca struktur paragraf dan memformat keluaran teks secara lokal...',
  },
  'to-html': {
    iconId: 'word-to-html',
    heading: 'Word ke HTML',
    subtitle:
      'Konversi dokumen Word (.docx) menjadi berkas HTML mandiri yang bersih dengan pratinjau langsung.',
    stageTag: 'DOCX KE HTML',
    loaderTitle: 'Mengonversi Word ke HTML',
    loaderSubtitle:
      'Menerjemahkan judul, daftar, dan tabel Word menjadi markup HTML mandiri...',
  },
  'from-markdown': {
    iconId: 'text-to-word',
    heading: 'Teks / Markdown ke Word',
    subtitle:
      'Tulis atau unggah Markdown dengan judul, daftar, dan tabel lalu hasilkan berkas Word (.docx) siap sunting.',
    stageTag: 'MD KE DOCX',
    loaderTitle: 'Membuat Dokumen Word (.docx)',
    loaderSubtitle:
      'Menyusun paragraf, judul, daftar, dan tabel ke format OpenXML secara lokal...',
  },
};

export const WordToolsWorkspace: React.FC<WordToolsWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const meta = MODE_META[mode];

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedPreview, setCopiedPreview] = useState(false);

  const [mergeQueue, setMergeQueue] = useState<DocumentInput[]>([]);
  const [insertPageBreaks, setInsertPageBreaks] = useState(true);
  const [mergeOutputName, setMergeOutputName] = useState(
    'LokiDocument-Gabungan.docx'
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

  const {
    artifact,
    url: downloadUrl,
    setArtifact,
    clear: clearOutput,
  } = useArtifactUrl();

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
        `Format berkas tidak didukung: ${unsupported.map((f) => f.name).join(', ')}. Gunakan berkas Word (.docx).`
      );
      return;
    }
    setIsLoadingFiles(true);
    setErrorMessage('');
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
        err instanceof DomainError
          ? err.message
          : 'Gagal membaca salah satu berkas Word (.docx).'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleAddSampleMergePair = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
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
        err instanceof Error ? err.message : 'Gagal membuat berkas contoh Word.'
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
      setErrorMessage(
        `Format berkas "${file.name}" tidak didukung. Gunakan berkas Word (.docx).`
      );
      return;
    }
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const doc = await readFileToDocumentInput(file);
      setSourceDoc(doc);
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal membaca berkas Word (.docx).'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadSampleSingleDocx = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const sample = await container.wordToolsUseCase.createSampleDocx();
      setSourceDoc(sample);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat berkas contoh Word.'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadMarkdownFile = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const text = await file.text();
      setMarkdownText(text);
      const base = file.name.replace(/\.[^/.]+$/, '').trim();
      if (base) {
        setDocTitle(base);
      }
    } catch {
      setErrorMessage('Gagal membaca berkas teks atau Markdown.');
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
        mergeOutputName.trim() || 'LokiDocument-Gabungan.docx',
        insertPageBreaks,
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
        err instanceof DomainError
          ? err.message
          : 'Gagal menggabungkan berkas Word.'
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
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal mengekstrak isi berkas Word.'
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
      const output = await container.wordToolsUseCase.markdownToWord(
        docTitle.trim() || 'Dokumen-Markdown',
        markdownText,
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
        err instanceof DomainError
          ? err.message
          : 'Gagal membuat dokumen Word dari Markdown.'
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
    setErrorMessage('');
    clearResultAndPreview();
    if (mode === 'merge') {
      setMergeQueue([]);
    } else if (mode === 'to-text' || mode === 'to-html') {
      setSourceDoc(null);
    }
  };

  const hasResult = Boolean(artifact && downloadUrl);
  const isUploadStage =
    !isProcessing &&
    !hasResult &&
    ((mode === 'merge' && mergeQueue.length === 0) ||
      ((mode === 'to-text' || mode === 'to-html') && !sourceDoc));

  const acceptAttr =
    mode === 'from-markdown'
      ? '.md,.txt,text/markdown,text/plain'
      : '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  return (
    <section
      id={`panel-word-${mode}`}
      aria-label={meta.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/word"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; Kategori Word
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--word">
            <ToolIcon id={meta.iconId} />
          </div>
          <div>
            <h1 className="workspace-title">{meta.heading}</h1>
            <p className="workspace-desc">{meta.subtitle}</p>
          </div>
        </div>
      </header>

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
            title={meta.loaderTitle}
            subtitle={meta.loaderSubtitle}
            onCancel={handleCancelProcessing}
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
                aria-label="Kembali ke pengaturan"
                title="Kembali ke pengaturan"
                onClick={clearResultAndPreview}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">Selesai</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                Berkas Anda siap diunduh
              </h2>
              <p className="workflow-result-summary">
                <strong>{artifact.fileName}</strong> (
                {mode === 'merge'
                  ? `${artifact.pageCount} dokumen digabung | `
                  : mode === 'to-text' || mode === 'to-html'
                    ? `${wordCount} kata | ${charCount} karakter | `
                    : ''}
                {formatBytes(artifact.sizeBytes)})
              </p>

              <div className="workflow-result-actions">
                <a
                  href={downloadUrl}
                  download={artifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  Unduh {artifact.fileName}
                </a>
                {previewText && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyPreview()}
                  >
                    {copiedPreview ? 'Tersalin ke Papan Klip' : 'Salin Hasil'}
                  </button>
                )}
              </div>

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
                    ? 'Sunting Teks Lagi'
                    : 'Proses Berkas Lain'}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  Kembali ke Kategori Word
                </button>
              </div>
            </div>

            {previewText && (
              <div className="office-preview-block">
                <div className="office-preview-header">
                  <span className="control-label">
                    {mode === 'to-html'
                      ? 'Pratinjau Keluaran HTML'
                      : 'Pratinjau Teks Hasil Ekstraksi'}
                  </span>
                  {mode === 'to-html' && (
                    <div
                      className="youtube-audio-mode"
                      role="group"
                      aria-label="Mode Pratinjau HTML"
                    >
                      <button
                        type="button"
                        className="category-pill"
                        aria-pressed={htmlPreviewTab === 'rendered'}
                        onClick={() => setHtmlPreviewTab('rendered')}
                      >
                        Pratinjau Halaman
                      </button>
                      <button
                        type="button"
                        className="category-pill"
                        aria-pressed={htmlPreviewTab === 'source'}
                        onClick={() => setHtmlPreviewTab('source')}
                      >
                        Sumber HTML
                      </button>
                    </div>
                  )}
                </div>

                {mode === 'to-html' && htmlPreviewTab === 'rendered' ? (
                  <iframe
                    sandbox=""
                    srcDoc={previewText}
                    title="Pratinjau Dokumen HTML"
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
              <ToolIcon id={meta.iconId} className="workflow-upload-icon" />
              <span>{meta.heading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={meta.stageTag}
            title={
              mode === 'merge'
                ? 'Antrean Word kosong'
                : 'Belum ada berkas Word dipilih'
            }
            metaLeft={mode === 'merge' ? '0 berkas' : 'DOCX'}
            metaRight={
              mode === 'to-html'
                ? 'HTML'
                : mode === 'to-text'
                  ? 'TXT / MD'
                  : 'DOCX'
            }
            captionLeft={
              mode === 'merge'
                ? 'Tarik beberapa berkas .docx atau pilih dari perangkat'
                : 'Tarik satu berkas Word (.docx) untuk diproses secara lokal'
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
                  void handleLoadSingleDocx(e.dataTransfer.files[0]);
                }
              }
            }}
          />

          {isLoadingFiles ? (
            <GeneralLoader
              variant="panel"
              title="Memuat Berkas Word"
              subtitle="Menyiapkan dokumen .docx secara lokal di peramban..."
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
                    ? 'Pilih Berkas Word (.docx) untuk Digabungkan'
                    : 'Pilih Berkas Word (.docx)'}
                </span>
                <span className="dropzone-hint">
                  {mode === 'merge'
                    ? 'Tambahkan minimal 2 berkas .docx untuk disatukan menjadi satu dokumen.'
                    : 'Unggah berkas .docx atau gunakan contoh nyata untuk mencoba langsung.'}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {mode === 'merge' ? 'Pilih Berkas Word' : 'Pilih Word (.docx)'}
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
                    ? 'Tambah Contoh Word'
                    : 'Buat Word Contoh Nyata'}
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

      {!isProcessing && !hasResult && mode === 'merge' && mergeQueue.length > 0 && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag="GABUNG DOCX"
              title={`${mergeQueue.length} berkas Word dalam antrean`}
              metaLeft={`${mergeQueue.length} berkas`}
              metaRight="DOCX"
              captionLeft="Susun urutan dokumen di panel kanan sebelum digabungkan"
              captionRight={insertPageBreaks ? 'Dengan Pemisah Halaman' : 'Tanpa Pemisah'}
              motionPaused={motionPaused}
            />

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
            <div className="dropzone">
              <div className="dropzone-info">
                <span className="dropzone-title">
                  Antrean Dokumen Word ({mergeQueue.length})
                </span>
                <span className="dropzone-hint">
                  Atur urutan dengan tombol naik atau turun sebelum digabungkan.
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLoadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                >
                  + Tambah Word
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={isLoadingFiles}
                  onClick={handleResetAll}
                >
                  Bersihkan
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
                      aria-label={`Naikkan ${item.name}`}
                      disabled={idx === 0}
                      onClick={() => handleMoveQueueItem(idx, -1)}
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      aria-label={`Turunkan ${item.name}`}
                      disabled={idx === mergeQueue.length - 1}
                      onClick={() => handleMoveQueueItem(idx, 1)}
                    >
                      &darr;
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      aria-label={`Hapus ${item.name}`}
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
                <span>Sisipkan pemisah halaman antar dokumen</span>
              </label>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="word-merge-output-name">
                Nama Berkas Keluaran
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
                Gabungkan Word
              </button>
            </div>
          </aside>
        </div>
      )}

      {!isProcessing &&
        !hasResult &&
        (mode === 'to-text' || mode === 'to-html') &&
        sourceDoc && (
          <div className="merge-grid">
            <div className="surface-pane stage-pane">
              <Stage3D
                mode="folio"
                formatTag={meta.stageTag}
                title={sourceDoc.name}
                metaLeft={formatBytes(sourceDoc.sizeBytes)}
                metaRight={
                  mode === 'to-html'
                    ? 'HTML'
                    : textTarget === 'md'
                      ? 'MD'
                      : 'TXT'
                }
                captionLeft="Siap diekstrak langsung di peramban Anda"
                captionRight="100% Lokal"
                motionPaused={motionPaused}
              />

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
                    Ganti Word
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleResetAll}
                  >
                    Bersihkan
                  </button>
                </div>
              </div>

              {mode === 'to-text' ? (
                <div className="control-group">
                  <span className="control-label">Format Keluaran</span>
                  <div
                    className="youtube-audio-mode"
                    role="group"
                    aria-label="Pilih format keluaran teks"
                  >
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={textTarget === 'txt'}
                      onClick={() => setTextTarget('txt')}
                    >
                      Teks Polos (.txt)
                    </button>
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={textTarget === 'md'}
                      onClick={() => setTextTarget('md')}
                    >
                      Markdown (.md)
                    </button>
                  </div>
                  <p className="control-help">
                    Pilih Markdown (.md) untuk mempertahankan struktur judul, daftar, dan tabel.
                  </p>
                </div>
              ) : (
                <div className="control-group">
                  <span className="control-label">Keluaran HTML Mandiri</span>
                  <p className="control-help">
                    Menghasilkan satu berkas .html lengkap dengan tipografi editorial yang rapi serta siap dibuka di peramban mana pun.
                  </p>
                </div>
              )}

              <div className="controls-cta-pin">
                <button
                  type="button"
                  className="btn-primary controls-cta-full"
                  disabled={isLoadingFiles}
                  onClick={() =>
                    void handleExecuteExtract(
                      mode === 'to-html' ? 'html' : textTarget
                    )
                  }
                >
                  {mode === 'to-html' ? 'Konversi ke HTML' : 'Ekstrak Teks'}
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
                  Judul / Nama Berkas Word
                </label>
                <input
                  id="md-doc-title"
                  type="text"
                  className="text-input"
                  placeholder="Laporan-Ringkas"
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
                  Unggah .md / .txt
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setMarkdownText(SAMPLE_MARKDOWN);
                    setDocTitle('Laporan-Ringkas-Redaksi');
                    setErrorMessage('');
                  }}
                >
                  Isi Contoh Markdown
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setMarkdownText('');
                    setErrorMessage('');
                  }}
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="md-editor-textarea">
                Isi Teks / Markdown (mendukung # Judul, - Daftar, dan | Tabel |)
              </label>
              <textarea
                id="md-editor-textarea"
                className="text-input office-code-textarea"
                rows={14}
                placeholder="# Judul Dokumen&#10;&#10;Tulis paragraf, daftar (- item), atau tabel (| Kolom | Nilai |)..."
                value={markdownText}
                onChange={(e) => {
                  setMarkdownText(e.target.value);
                  if (errorMessage) {
                    setErrorMessage('');
                  }
                }}
              />
            </div>

            {errorMessage && (
              <div className="state-panel state-panel--error" role="alert">
                <div className="state-heading-row">
                  <h3 className="state-title">Periksa Masukan Anda</h3>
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
                Buat Dokumen Word
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
