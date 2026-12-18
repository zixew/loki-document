import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentInput } from '@/domain/entities/Document';
import type {
  CsvDelimiter,
  ExcelExportTarget,
  ExcelMergeMode,
  ExcelToPdfOptions,
  ExcelWorkbookData,
} from '@/domain/entities/OfficeTools';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactUrl } from '../hooks/useObjectUrl';
import type { ExcelToolMode } from '../routing/routes';
import { formatBytes, readFileToDocumentInput } from '../utils/fileHelpers';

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

interface ExcelToolsWorkspaceProps {
  mode: ExcelToolMode;
  motionPaused: boolean;
  onBackCategory: () => void;
}

interface QueuedExcelItem {
  doc: DocumentInput;
  workbook: ExcelWorkbookData;
}

type ExportFormatChoice = 'csv-comma' | 'csv-semicolon' | 'json';

const SAMPLE_CSV_DATA = `Kode,Produk,Kategori,Unit Terjual,Harga Satuan,Total (Rp)
SKU-001,Kertas Folio 80gsm,Kertas,120,55000,6600000
SKU-002,Tinta Pigmen Hitam,Tinta,45,185000,8325000
SKU-003,Map Arsip Linen,Perlengkapan,210,14000,2940000
SKU-004,Jilid Spiral Kawat,Jasa Cetak,80,22000,1760000`;

interface ModeMeta {
  iconId: ToolIconId;
  heading: string;
  subtitle: string;
  stageTag: string;
  loaderTitle: string;
  loaderSubtitle: string;
}

const MODE_META: Record<ExcelToolMode, ModeMeta> = {
  'to-csv': {
    iconId: 'excel-to-csv',
    heading: 'Excel ke CSV / JSON',
    subtitle:
      'Pilih sheet dari berkas Excel (.xlsx) lalu ekspor datanya ke CSV koma, CSV titik koma, atau JSON secara lokal.',
    stageTag: 'XLSX KE DATA',
    loaderTitle: 'Mengekspor Data Lembar Kerja',
    loaderSubtitle:
      'Membaca baris dan kolom sheet Excel lalu menyusun keluaran data...',
  },
  'from-csv': {
    iconId: 'csv-to-excel',
    heading: 'CSV / JSON ke Excel',
    subtitle:
      'Unggah atau tempel data CSV dan JSON untuk diubah menjadi berkas lembar kerja Excel (.xlsx) yang terstruktur.',
    stageTag: 'DATA KE XLSX',
    loaderTitle: 'Membuat Berkas Excel (.xlsx)',
    loaderSubtitle:
      'Mengurai data tabel dan menulis lembar kerja OpenXML secara lokal...',
  },
  'to-pdf': {
    iconId: 'excel-to-pdf',
    heading: 'Excel ke PDF',
    subtitle:
      'Cetak seluruh sheet Excel (.xlsx) menjadi dokumen PDF tabel multi-halaman dengan pilihan ukuran kertas dan orientasi.',
    stageTag: 'XLSX KE PDF',
    loaderTitle: 'Merender Tabel Excel ke PDF',
    loaderSubtitle:
      'Menyusun tata letak kolom, baris, dan nomor halaman PDF secara lokal...',
  },
  merge: {
    iconId: 'excel-merge',
    heading: 'Gabung Excel (.xlsx)',
    subtitle:
      'Susun beberapa berkas Excel (.xlsx) dan gabungkan sebagai sheet terpisah atau satukan ke dalam satu sheet.',
    stageTag: 'GABUNG XLSX',
    loaderTitle: 'Menggabungkan Berkas Excel',
    loaderSubtitle:
      'Menyatukan worksheet dari seluruh berkas antrean ke satu workbook .xlsx...',
  },
};

export const ExcelToolsWorkspace: React.FC<ExcelToolsWorkspaceProps> = ({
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

  const [sourceExcel, setSourceExcel] = useState<QueuedExcelItem | null>(null);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [exportChoice, setExportChoice] =
    useState<ExportFormatChoice>('csv-comma');
  const [previewText, setPreviewText] = useState('');
  const [resultRowCount, setResultRowCount] = useState(0);
  const [resultColCount, setResultColCount] = useState(0);

  const [pageSize, setPageSize] = useState<ExcelToPdfOptions['pageSize']>('a4');
  const [orientation, setOrientation] =
    useState<ExcelToPdfOptions['orientation']>('landscape');

  const [rawDataText, setRawDataText] = useState(SAMPLE_CSV_DATA);
  const [customSheetName, setCustomSheetName] = useState('Laporan Penjualan');
  const [csvSourceName, setCsvSourceName] = useState('Data-Spreadsheet.csv');

  const [mergeQueue, setMergeQueue] = useState<QueuedExcelItem[]>([]);
  const [mergeMode, setMergeMode] = useState<ExcelMergeMode>('separate-sheets');
  const [mergeOutputName, setMergeOutputName] = useState(
    'LokiDocument-Excel-Gabungan.xlsx'
  );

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

  const totalMergeSheets = useMemo(
    () => mergeQueue.reduce((acc, item) => acc + item.workbook.sheets.length, 0),
    [mergeQueue]
  );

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
    setResultRowCount(0);
    setResultColCount(0);
    setCopiedPreview(false);
  };

  const handleLoadSingleXlsx = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const doc = await readFileToDocumentInput(file);
      const workbook = await container.excelToolsUseCase.inspectXlsx(doc);
      setSourceExcel({ doc, workbook });
      setSelectedSheetIndex(0);
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal membaca berkas Excel (.xlsx).'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadSampleSingleXlsx = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const doc = await container.excelToolsUseCase.createSampleXlsx();
      const workbook = await container.excelToolsUseCase.inspectXlsx(doc);
      setSourceExcel({ doc, workbook });
      setSelectedSheetIndex(0);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat berkas contoh Excel.'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadCsvOrJsonFile = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const text = await file.text();
      setRawDataText(text);
      setCsvSourceName(file.name);
      const base = file.name.replace(/\.[^/.]+$/, '').trim();
      if (base) {
        setCustomSheetName(base.slice(0, 31));
      }
    } catch {
      setErrorMessage('Gagal membaca berkas CSV atau JSON.');
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleAddMergeFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) {
      return;
    }
    setIsLoadingFiles(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const added: QueuedExcelItem[] = [];
      for (const file of arr) {
        const doc = await readFileToDocumentInput(file);
        const workbook = await container.excelToolsUseCase.inspectXlsx(doc);
        added.push({ doc, workbook });
      }
      setMergeQueue((prev) => [...prev, ...added]);
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal membaca salah satu berkas Excel (.xlsx).'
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
      const firstDoc = await container.excelToolsUseCase.createSampleXlsx();
      const firstWb = await container.excelToolsUseCase.inspectXlsx(firstDoc);

      const secondCsv = [
        'Kode,Produk,Kategori,Unit Terjual,Harga Satuan,Total (Rp)',
        'SKU-005,Amplop Cokelat Folio,Perlengkapan,160,9500,1520000',
        'SKU-006,Kertas Art Paper 150gsm,Kertas,90,78000,7020000',
        'SKU-007,Laminasi Doff A4,Jasa Cetak,140,12000,1680000',
      ].join('\n');
      const secondCsvBytes = new TextEncoder().encode(secondCsv);
      const secondGenerated = await container.excelToolsUseCase.csvOrJsonToExcel(
        {
          id: `sample-csv-q2-${Date.now()}`,
          name: 'Penjualan-Cabang-B.csv',
          mimeType: 'text/csv',
          bytes: secondCsvBytes,
          sizeBytes: secondCsvBytes.byteLength,
        },
        'Penjualan Cabang B'
      );
      const secondDoc: DocumentInput = {
        id: `sample-xlsx-2-${Date.now()}`,
        name: secondGenerated.artifact.fileName,
        mimeType: secondGenerated.artifact.mimeType,
        bytes: secondGenerated.artifact.bytes,
        sizeBytes: secondGenerated.artifact.sizeBytes,
      };
      const secondWb = await container.excelToolsUseCase.inspectXlsx(secondDoc);

      setMergeQueue((prev) => [
        ...prev,
        { doc: firstDoc, workbook: firstWb },
        { doc: secondDoc, workbook: secondWb },
      ]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat contoh berkas Excel.'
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
    setMergeQueue((prev) => prev.filter((item) => item.doc.id !== id));
  };

  const handleExecuteToCsvOrJson = async () => {
    if (!sourceExcel) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    const target: ExcelExportTarget = exportChoice === 'json' ? 'json' : 'csv';
    const delimiter: CsvDelimiter =
      exportChoice === 'csv-semicolon' ? ';' : ',';

    try {
      const res = await container.excelToolsUseCase.excelToCsvOrJson(
        sourceExcel.doc,
        selectedSheetIndex,
        target,
        delimiter,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(res.artifact);
      setPreviewText(res.previewText);
      setResultRowCount(res.rowCount);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal mengekspor data dari Excel.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleExecuteFromCsv = async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const trimmed = rawDataText.trim();
      const looksJson = trimmed.startsWith('[') || trimmed.startsWith('{');
      const baseName = (csvSourceName.trim() || 'Data-Spreadsheet').replace(
        /\.[^/.]+$/,
        ''
      );
      const inferredName = `${baseName || 'Data-Spreadsheet'}.${
        looksJson ? 'json' : 'csv'
      }`;
      const bytes = new TextEncoder().encode(rawDataText);
      const inputDoc: DocumentInput = {
        id: `csv-input-${Date.now()}`,
        name: inferredName,
        mimeType: looksJson ? 'application/json' : 'text/csv',
        bytes,
        sizeBytes: bytes.byteLength,
      };

      const res = await container.excelToolsUseCase.csvOrJsonToExcel(
        inputDoc,
        customSheetName.trim() || 'Data',
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(res.artifact);
      setResultRowCount(res.rowCount);
      setResultColCount(res.colCount);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal mengonversi CSV atau JSON ke Excel.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleExecuteToPdf = async () => {
    if (!sourceExcel) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const pdfArtifact = await container.excelToolsUseCase.excelToPdf(
        sourceExcel.doc,
        { pageSize, orientation },
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(pdfArtifact);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal mengekspor Excel ke PDF.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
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
      const merged = await container.excelToolsUseCase.mergeExcel(
        mergeQueue.map((item) => item.doc),
        mergeMode,
        mergeOutputName.trim() || 'LokiDocument-Excel-Gabungan.xlsx',
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(merged);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal menggabungkan berkas Excel.'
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
    } else if (mode === 'to-csv' || mode === 'to-pdf') {
      setSourceExcel(null);
      setSelectedSheetIndex(0);
    }
  };

  const hasResult = Boolean(artifact && downloadUrl);
  const isUploadStage =
    !isProcessing &&
    !hasResult &&
    ((mode === 'merge' && mergeQueue.length === 0) ||
      ((mode === 'to-csv' || mode === 'to-pdf') && !sourceExcel));

  const acceptAttr =
    mode === 'from-csv'
      ? '.csv,.json,text/csv,application/json,text/plain'
      : '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  return (
    <section
      id={`panel-excel-${mode}`}
      aria-label={meta.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/excel"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; Kategori Excel
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--excel">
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
            } else if (mode === 'from-csv') {
              void handleLoadCsvOrJsonFile(files[0]);
            } else {
              void handleLoadSingleXlsx(files[0]);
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
                {mode === 'to-csv'
                  ? `${resultRowCount} baris | `
                  : mode === 'from-csv'
                    ? `${resultRowCount} baris | ${resultColCount} kolom | `
                    : mode === 'to-pdf'
                      ? `${artifact.pageCount} halaman PDF | `
                      : `${artifact.pageCount} sheet keluaran | `}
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
                    {copiedPreview ? 'Tersalin ke Papan Klip' : 'Salin Data'}
                  </button>
                )}
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={
                    mode === 'from-csv' ? clearResultAndPreview : handleResetAll
                  }
                >
                  {mode === 'from-csv'
                    ? 'Sunting Data Lagi'
                    : 'Proses Berkas Lain'}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  Kembali ke Kategori Excel
                </button>
              </div>
            </div>

            {previewText && (
              <div className="office-preview-block">
                <div className="office-preview-header">
                  <span className="control-label">
                    Pratinjau Data ({resultRowCount} baris)
                  </span>
                </div>
                <pre className="office-preview-pre">{previewText}</pre>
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
                ? 'Antrean Excel kosong'
                : 'Belum ada berkas Excel dipilih'
            }
            metaLeft={mode === 'merge' ? '0 berkas' : 'XLSX'}
            metaRight={
              mode === 'to-csv'
                ? 'CSV / JSON'
                : mode === 'to-pdf'
                  ? 'PDF'
                  : 'XLSX'
            }
            captionLeft={
              mode === 'merge'
                ? 'Tarik beberapa berkas .xlsx atau pilih dari perangkat'
                : 'Tarik satu berkas Excel (.xlsx) untuk diproses secara lokal'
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
                  void handleLoadSingleXlsx(e.dataTransfer.files[0]);
                }
              }
            }}
          />

          {isLoadingFiles ? (
            <GeneralLoader
              variant="panel"
              title="Membaca Struktur Excel"
              subtitle="Memeriksa daftar sheet dan tabel secara lokal di peramban..."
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
                    void handleLoadSingleXlsx(e.dataTransfer.files[0]);
                  }
                }
              }}
            >
              <div className="dropzone-info">
                <span className="dropzone-title">
                  {mode === 'merge'
                    ? 'Pilih Berkas Excel (.xlsx) untuk Digabungkan'
                    : 'Pilih Berkas Excel (.xlsx)'}
                </span>
                <span className="dropzone-hint">
                  {mode === 'merge'
                    ? 'Tambahkan minimal 2 berkas .xlsx untuk disatukan dalam satu workbook.'
                    : 'Unggah berkas .xlsx atau buat contoh nyata 2 sheet untuk uji langsung.'}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {mode === 'merge'
                    ? 'Pilih Berkas Excel'
                    : 'Pilih Excel (.xlsx)'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    mode === 'merge'
                      ? void handleAddSampleMergePair()
                      : void handleLoadSampleSingleXlsx()
                  }
                >
                  {mode === 'merge'
                    ? 'Tambah Contoh Excel'
                    : 'Buat Excel Contoh Nyata'}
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

      {!isProcessing && !hasResult && mode === 'to-csv' && sourceExcel && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag="XLSX KE DATA"
              title={sourceExcel.doc.name}
              metaLeft={`${sourceExcel.workbook.sheets.length} sheet`}
              metaRight={exportChoice === 'json' ? 'JSON' : 'CSV'}
              captionLeft="Pilih sheet dan format ekspor di panel kanan"
              captionRight={formatBytes(sourceExcel.doc.sizeBytes)}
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
                <span className="active-file-name">{sourceExcel.doc.name}</span>
                <span className="active-file-specs">
                  {sourceExcel.workbook.sheets.length} sheet |{' '}
                  {formatBytes(sourceExcel.doc.sizeBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Ganti Excel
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

            <div className="control-group">
              <span className="control-label">Pilih Worksheet</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label="Pilih worksheet untuk diekspor"
              >
                {sourceExcel.workbook.sheets.map((sheet, idx) => (
                  <button
                    key={`${sheet.name}-${idx}`}
                    type="button"
                    className="category-pill"
                    aria-pressed={selectedSheetIndex === idx}
                    onClick={() => setSelectedSheetIndex(idx)}
                  >
                    {sheet.name} ({sheet.rows.length} baris)
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group">
              <span className="control-label">Format Ekspor</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label="Pilih format ekspor data"
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'csv-comma'}
                  onClick={() => setExportChoice('csv-comma')}
                >
                  CSV (,)
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'csv-semicolon'}
                  onClick={() => setExportChoice('csv-semicolon')}
                >
                  CSV (;)
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'json'}
                  onClick={() => setExportChoice('json')}
                >
                  JSON
                </button>
              </div>
              <p className="control-help">
                Gunakan CSV (;) jika Anda membuka berkas langsung di Excel versi regional Indonesia.
              </p>
            </div>

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                onClick={() => void handleExecuteToCsvOrJson()}
              >
                Ekspor Data
              </button>
            </div>
          </aside>
        </div>
      )}

      {!isProcessing && !hasResult && mode === 'from-csv' && (
        <div className="office-editor-workbench">
          <div className="surface-pane office-editor-card">
            <div className="office-editor-toolbar">
              <div className="control-group office-title-field">
                <label className="control-label" htmlFor="csv-sheet-name">
                  Nama Worksheet (maks. 31 karakter)
                </label>
                <input
                  id="csv-sheet-name"
                  type="text"
                  maxLength={31}
                  className="text-input"
                  placeholder="Data Utama"
                  value={customSheetName}
                  onChange={(e) => setCustomSheetName(e.target.value)}
                />
              </div>
              <div className="dropzone-actions office-toolbar-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Unggah .csv / .json
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setRawDataText(SAMPLE_CSV_DATA);
                    setCustomSheetName('Laporan Penjualan');
                    setCsvSourceName('Laporan-Penjualan.csv');
                    setErrorMessage('');
                  }}
                >
                  Isi Contoh CSV
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setRawDataText('');
                    setCsvSourceName('Data-Spreadsheet.csv');
                    setErrorMessage('');
                  }}
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="csv-data-textarea">
                Data CSV atau Array JSON
              </label>
              <textarea
                id="csv-data-textarea"
                className="text-input office-code-textarea"
                rows={12}
                placeholder="Tempel data CSV (dipisah koma atau titik koma) atau JSON array objek di sini..."
                value={rawDataText}
                onChange={(e) => {
                  setRawDataText(e.target.value);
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
                disabled={!rawDataText.trim() || isLoadingFiles}
                onClick={() => void handleExecuteFromCsv()}
              >
                Buat Berkas Excel
              </button>
            </div>
          </div>
        </div>
      )}

      {!isProcessing && !hasResult && mode === 'to-pdf' && sourceExcel && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag="XLSX KE PDF"
              title={sourceExcel.doc.name}
              metaLeft={`${sourceExcel.workbook.sheets.length} sheet`}
              metaRight={`${pageSize.toUpperCase()} | ${orientation === 'landscape' ? 'Lanskap' : 'Potret'}`}
              captionLeft="Seluruh worksheet akan dicetak rapi menjadi tabel multi-halaman"
              captionRight={formatBytes(sourceExcel.doc.sizeBytes)}
              motionPaused={motionPaused}
            />

            <div className="office-sheet-summary">
              <span className="control-label">
                Ringkasan Worksheet ({sourceExcel.workbook.sheets.length})
              </span>
              <ul className="queue-list">
                {sourceExcel.workbook.sheets.map((sheet, idx) => (
                  <li key={`${sheet.name}-${idx}`} className="queue-row">
                    <span className="queue-order">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="queue-info">
                      <span className="queue-name">{sheet.name}</span>
                      <span className="queue-pages">
                        {sheet.rows.length} baris |{' '}
                        {Math.max(0, ...sheet.rows.map((r) => r.length))} kolom
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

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
                <span className="active-file-name">{sourceExcel.doc.name}</span>
                <span className="active-file-specs">
                  {sourceExcel.workbook.sheets.length} sheet |{' '}
                  {formatBytes(sourceExcel.doc.sizeBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Ganti Excel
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

            <div className="control-group">
              <span className="control-label">Ukuran Kertas</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label="Pilih ukuran kertas PDF"
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={pageSize === 'a4'}
                  onClick={() => setPageSize('a4')}
                >
                  A4
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={pageSize === 'letter'}
                  onClick={() => setPageSize('letter')}
                >
                  US Letter
                </button>
              </div>
            </div>

            <div className="control-group">
              <span className="control-label">Orientasi</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label="Pilih orientasi halaman PDF"
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={orientation === 'landscape'}
                  onClick={() => setOrientation('landscape')}
                >
                  Lanskap
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={orientation === 'portrait'}
                  onClick={() => setOrientation('portrait')}
                >
                  Potret
                </button>
              </div>
              <p className="control-help">
                Orientasi Lanskap disarankan untuk tabel dengan banyak kolom agar teks tetap terbaca lega.
              </p>
            </div>

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                onClick={() => void handleExecuteToPdf()}
              >
                Ekspor ke PDF
              </button>
            </div>
          </aside>
        </div>
      )}

      {!isProcessing && !hasResult && mode === 'merge' && mergeQueue.length > 0 && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag="GABUNG XLSX"
              title={`${mergeQueue.length} berkas Excel dalam antrean`}
              metaLeft={`${totalMergeSheets} sheet`}
              metaRight="XLSX"
              captionLeft="Susun urutan berkas dan pilih mode penggabungan di panel kanan"
              captionRight={
                mergeMode === 'separate-sheets'
                  ? 'Sheet Terpisah'
                  : 'Gabung 1 Sheet'
              }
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
                  Antrean Berkas Excel ({mergeQueue.length})
                </span>
                <span className="dropzone-hint">
                  Total {totalMergeSheets} worksheet siap digabungkan.
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLoadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                >
                  + Tambah Excel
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
                <li key={item.doc.id} className="queue-row">
                  <span className="queue-order">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="queue-info">
                    <span className="queue-name" title={item.doc.name}>
                      {item.doc.name}
                    </span>
                    <span className="queue-pages">
                      {item.workbook.sheets.length} sheet |{' '}
                      {formatBytes(item.doc.sizeBytes)}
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
              <span className="control-label">Mode Penggabungan</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label="Pilih mode penggabungan Excel"
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={mergeMode === 'separate-sheets'}
                  onClick={() => setMergeMode('separate-sheets')}
                >
                  Sheet Terpisah
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={mergeMode === 'single-sheet'}
                  onClick={() => setMergeMode('single-sheet')}
                >
                  Gabung 1 Sheet
                </button>
              </div>
              <p className="control-help">
                Mode Gabung 1 Sheet otomatis menyatukan baris dan menghilangkan duplikasi baris header yang sama.
              </p>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="excel-merge-output-name">
                Nama Berkas Keluaran
              </label>
              <input
                id="excel-merge-output-name"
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
                Gabungkan Excel
              </button>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
};
