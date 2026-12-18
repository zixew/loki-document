import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentInput } from '@/domain/entities/Document';
import type {
  CsvDelimiter,
  ExcelDocumentTarget,
  ExcelExportTarget,
  ExcelMergeMode,
  ExcelToPdfOptions,
  ExcelWorkbookData,
} from '@/domain/entities/OfficeTools';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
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
  onNavigate?: (path: string) => void;
}

interface QueuedExcelItem {
  doc: DocumentInput;
  workbook: ExcelWorkbookData;
}

type ExportFormatChoice = 'csv-comma' | 'csv-semicolon' | 'tsv' | 'json';

const SAMPLE_CSV_DATA = `Kode,Produk,Kategori,Unit Terjual,Harga Satuan,Total (Rp)
SKU-001,Kertas Folio 80gsm,Kertas,120,55000,6600000
SKU-002,Tinta Pigmen Hitam,Tinta,45,185000,8325000
SKU-003,Map Arsip Linen,Perlengkapan,210,14000,2940000
SKU-004,Jilid Spiral Kawat,Jasa Cetak,80,22000,1760000`;

const MODE_ICON: Record<ExcelToolMode, ToolIconId> = {
  'to-csv': 'excel-to-csv',
  'from-csv': 'csv-to-excel',
  'to-pdf': 'excel-to-pdf',
  merge: 'excel-merge',
  'to-word': 'excel-to-word',
};

const FORMAT_BADGE = {
  xlsx: 'XLSX',
  csvJson: 'CSV / TSV / JSON',
  pdf: 'PDF',
  docxHtml: 'DOCX / HTML',
  docx: 'DOCX',
  html: 'HTML',
  csv: 'CSV',
  tsv: 'TSV',
  json: 'JSON',
  csvComma: 'CSV (,)',
  csvSemicolon: 'CSV (;)',
  a4: 'A4',
  letter: 'US Letter',
} as const;

export const ExcelToolsWorkspace: React.FC<ExcelToolsWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tx = t.excelTools;
  const modeCopy =
    mode === 'to-csv'
      ? tx.toCsv
      : mode === 'from-csv'
        ? tx.fromCsv
        : mode === 'to-pdf'
          ? tx.toPdf
          : mode === 'to-word'
            ? tx.excelToWord
            : tx.merge;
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

  const [wordSourceDoc, setWordSourceDoc] = useState<DocumentInput | null>(null);
  const [wordTarget, setWordTarget] = useState<ExcelDocumentTarget>('docx');
  const [resultSheetCount, setResultSheetCount] = useState(0);
  const [htmlPreviewTab, setHtmlPreviewTab] = useState<'rendered' | 'source'>(
    'rendered'
  );

  const [rawDataText, setRawDataText] = useState(SAMPLE_CSV_DATA);
  const [customSheetName, setCustomSheetName] = useState(() => tx.fromCsv.defaultSheetName);
  const [csvSourceName, setCsvSourceName] = useState('Data-Spreadsheet.csv');

  const [mergeQueue, setMergeQueue] = useState<QueuedExcelItem[]>([]);
  const [mergeMode, setMergeMode] = useState<ExcelMergeMode>('separate-sheets');
  const [mergeOutputName, setMergeOutputName] = useState(
    () => tx.merge.defaultOutputName
  );

  const {
    artifact,
    url: downloadUrl,
    setArtifact,
    clear: clearOutput,
  } = useArtifactUrl();

  const { purgeNow } = usePurgeableSession(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearOutput();
    setPreviewText('');
    setResultRowCount(0);
    setResultColCount(0);
    setResultSheetCount(0);
    setCopiedPreview(false);
    setSourceExcel(null);
    setWordSourceDoc(null);
    setSelectedSheetIndex(0);
    setMergeQueue([]);
    setErrorMessage('');
    setIsProcessing(false);
    setIsLoadingFiles(false);
    if (mode === 'from-csv') {
      setRawDataText('');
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
    setResultSheetCount(0);
    setCopiedPreview(false);
  };

  const handleLoadSingleXlsx = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const doc = await readFileToDocumentInput(file);
      if (mode === 'to-word') {
        const lower = file.name.toLowerCase();
        if (
          !lower.endsWith('.csv') &&
          !lower.endsWith('.tsv') &&
          !lower.endsWith('.json')
        ) {
          await container.excelToolsUseCase.inspectXlsx(doc);
        }
        setWordSourceDoc(doc);
      } else {
        const workbook = await container.excelToolsUseCase.inspectXlsx(doc);
        setSourceExcel({ doc, workbook });
        setSelectedSheetIndex(0);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof DomainError ? err.message : tx.readError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadSampleSingleXlsx = async () => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
    clearResultAndPreview();

    try {
      const doc = await container.excelToolsUseCase.createSampleXlsx();
      if (mode === 'to-word') {
        setWordSourceDoc(doc);
      } else {
        const workbook = await container.excelToolsUseCase.inspectXlsx(doc);
        setSourceExcel({ doc, workbook });
        setSelectedSheetIndex(0);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : tx.sampleError
      );
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleLoadCsvOrJsonFile = async (file: File) => {
    setIsLoadingFiles(true);
    setErrorMessage('');
    setDataClearedNotice(false);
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
      setErrorMessage(tx.readCsvError);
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
    setDataClearedNotice(false);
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
        err instanceof DomainError ? err.message : tx.readError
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
        err instanceof Error ? err.message : tx.sampleError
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

    const target: ExcelExportTarget =
      exportChoice === 'json'
        ? 'json'
        : exportChoice === 'tsv'
          ? 'tsv'
          : 'csv';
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
      setSourceExcel(null);
      setSelectedSheetIndex(0);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tx.toCsv.error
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
        err instanceof DomainError ? err.message : tx.fromCsv.error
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
      setSourceExcel(null);
      setSelectedSheetIndex(0);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tx.toPdf.error
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsProcessing(false);
      }
    }
  };

  const handleExecuteToWord = async () => {
    if (!wordSourceDoc) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setErrorMessage('');
    clearResultAndPreview();

    try {
      const res = await container.excelToolsUseCase.excelToWordOrHtml(
        wordSourceDoc,
        wordTarget,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(res.artifact);
      setPreviewText(res.previewText ?? '');
      setResultSheetCount(res.sheetCount);
      setWordSourceDoc(null);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tx.excelToWord.error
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
        mergeOutputName.trim() || tx.merge.defaultOutputName,
        controller.signal
      );
      if (controller.signal.aborted) {
        return;
      }
      setArtifact(merged);
      setMergeQueue([]);
    } catch (err) {
      if (err instanceof CancelledError) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tx.merge.error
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
    } else if (mode === 'to-csv' || mode === 'to-pdf') {
      setSourceExcel(null);
      setSelectedSheetIndex(0);
    } else if (mode === 'to-word') {
      setWordSourceDoc(null);
    }
  };

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
  };

  const hasResult = Boolean(artifact && downloadUrl);
  const isUploadStage =
    !isProcessing &&
    !hasResult &&
    ((mode === 'merge' && mergeQueue.length === 0) ||
      ((mode === 'to-csv' || mode === 'to-pdf') && !sourceExcel) ||
      (mode === 'to-word' && !wordSourceDoc));

  const acceptAttr =
    mode === 'from-csv'
      ? '.csv,.json,text/csv,application/json,text/plain'
      : mode === 'to-word'
        ? '.xlsx,.csv,.tsv,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values,application/json'
        : '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  return (
    <section
      id={`panel-excel-${mode}`}
      aria-label={modeCopy.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/excel"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; {tx.backLabel}
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--excel">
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
            title={modeCopy.loaderTitle}
            subtitle={modeCopy.loaderSubtitle}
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
                aria-label={t.common.backToSettings}
                title={t.common.backToSettings}
                onClick={
                  mode === 'from-csv' ? clearResultAndPreview : handleResetAll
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
                <strong>{artifact.fileName}</strong> (
                {mode === 'to-csv'
                  ? fmt(tx.toCsv.resultSummary, { rows: resultRowCount })
                  : mode === 'from-csv'
                    ? fmt(tx.fromCsv.resultSummary, {
                        rows: resultRowCount,
                        cols: resultColCount,
                      })
                    : mode === 'to-pdf'
                      ? fmt(tx.toPdf.resultSummary, { pages: artifact.pageCount })
                      : mode === 'to-word'
                        ? fmt(tx.excelToWord.resultSummary, {
                            sheets: resultSheetCount || artifact.pageCount,
                          })
                        : fmt(tx.merge.resultSummary, { sheets: artifact.pageCount })}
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
                    {copiedPreview ? t.common.copiedToClipboard : tx.copyDataButton}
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
                    ? tx.editAgainButton
                    : tx.processAnotherButton}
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
                  {tx.backToCategoryButton}
                </button>
              </div>

              <PrivacyNotice variant="done" onNavigate={onNavigate} />
            </div>

            {previewText && (
              <div className="office-preview-block">
                <div className="office-preview-header">
                  <span className="control-label">
                    {mode === 'to-word'
                      ? tx.excelToWord.previewTitle
                      : fmt(tx.toCsv.previewTitle, { rows: resultRowCount })}
                  </span>
                  {mode === 'to-word' && (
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
                {mode === 'to-word' && htmlPreviewTab === 'rendered' ? (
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
              <ToolIcon id={iconId} className="workflow-upload-icon" />
              <span>{modeCopy.heading}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={modeCopy.stageTag}
            title={
              mode === 'merge'
                ? tx.merge.emptyTitle
                : mode === 'to-pdf'
                  ? tx.toPdf.emptyTitle
                  : mode === 'to-word'
                    ? tx.excelToWord.emptyTitle
                    : tx.toCsv.emptyTitle
            }
            metaLeft={mode === 'merge' ? `0 ${t.common.files}` : FORMAT_BADGE.xlsx}
            metaRight={
              mode === 'to-csv'
                ? FORMAT_BADGE.csvJson
                : mode === 'to-pdf'
                  ? FORMAT_BADGE.pdf
                  : mode === 'to-word'
                    ? FORMAT_BADGE.docxHtml
                    : FORMAT_BADGE.xlsx
            }
            captionLeft={
              mode === 'merge'
                ? tx.merge.emptyCaption
                : mode === 'to-pdf'
                  ? tx.toPdf.emptyCaption
                  : mode === 'to-word'
                    ? tx.excelToWord.emptyCaption
                    : tx.toCsv.emptyCaption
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
                  void handleLoadSingleXlsx(e.dataTransfer.files[0]);
                }
              }
            }}
          />

          {isLoadingFiles ? (
            <GeneralLoader
              variant="panel"
              title={tx.loadingTitle}
              subtitle={tx.loadingSubtitle}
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
                    ? tx.merge.dropTitle
                    : mode === 'to-pdf'
                      ? tx.toPdf.dropTitle
                      : mode === 'to-word'
                        ? tx.excelToWord.dropTitle
                        : tx.toCsv.dropTitle}
                </span>
                <span className="dropzone-hint">
                  {mode === 'merge'
                    ? tx.merge.dropHint
                    : mode === 'to-pdf'
                      ? tx.toPdf.dropHint
                      : mode === 'to-word'
                        ? tx.excelToWord.dropHint
                        : tx.toCsv.dropHint}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {mode === 'merge'
                    ? tx.merge.pickButton
                    : mode === 'to-pdf'
                      ? tx.toPdf.pickButton
                      : mode === 'to-word'
                        ? tx.excelToWord.pickButton
                        : tx.toCsv.pickButton}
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
                    ? tx.merge.sampleButton
                    : mode === 'to-pdf'
                      ? tx.toPdf.sampleButton
                      : mode === 'to-word'
                        ? tx.excelToWord.sampleButton
                        : tx.toCsv.sampleButton}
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

      {!isProcessing && !hasResult && mode === 'to-csv' && sourceExcel && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag={tx.toCsv.stageTag}
              title={sourceExcel.doc.name}
              metaLeft={`${sourceExcel.workbook.sheets.length} ${t.common.sheets}`}
              metaRight={
                exportChoice === 'json'
                  ? FORMAT_BADGE.json
                  : exportChoice === 'tsv'
                    ? FORMAT_BADGE.tsv
                    : FORMAT_BADGE.csv
              }
              captionLeft={tx.toCsv.stageCaption}
              captionRight={formatBytes(sourceExcel.doc.sizeBytes)}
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
                <span className="active-file-name">{sourceExcel.doc.name}</span>
                <span className="active-file-specs">
                  {sourceExcel.workbook.sheets.length} {t.common.sheets} |{' '}
                  {formatBytes(sourceExcel.doc.sizeBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tx.toCsv.replaceButton}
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

            <div className="control-group">
              <span className="control-label">{tx.toCsv.selectSheetLabel}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tx.toCsv.selectSheetAria}
              >
                {sourceExcel.workbook.sheets.map((sheet, idx) => (
                  <button
                    key={`${sheet.name}-${idx}`}
                    type="button"
                    className="category-pill"
                    aria-pressed={selectedSheetIndex === idx}
                    onClick={() => setSelectedSheetIndex(idx)}
                  >
                    {fmt(tx.toCsv.sheetRowCount, {
                      name: sheet.name,
                      rows: sheet.rows.length,
                    })}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group">
              <span className="control-label">{tx.toCsv.exportFormatLabel}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tx.toCsv.exportFormatAria}
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'csv-comma'}
                  onClick={() => setExportChoice('csv-comma')}
                >
                  {FORMAT_BADGE.csvComma}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'csv-semicolon'}
                  onClick={() => setExportChoice('csv-semicolon')}
                >
                  {FORMAT_BADGE.csvSemicolon}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'tsv'}
                  onClick={() => setExportChoice('tsv')}
                >
                  {tx.tsv.label}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={exportChoice === 'json'}
                  onClick={() => setExportChoice('json')}
                >
                  {FORMAT_BADGE.json}
                </button>
              </div>
              <p className="control-help">
                {exportChoice === 'tsv' ? tx.tsv.help : tx.toCsv.semicolonHelp}
              </p>
            </div>

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                onClick={() => void handleExecuteToCsvOrJson()}
              >
                {tx.toCsv.actionButton}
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
                  {tx.fromCsv.sheetNameLabel}
                </label>
                <input
                  id="csv-sheet-name"
                  type="text"
                  maxLength={31}
                  className="text-input"
                  placeholder={tx.fromCsv.sheetNamePlaceholder}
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
                  {tx.fromCsv.uploadButton}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setRawDataText(SAMPLE_CSV_DATA);
                    setCustomSheetName(tx.fromCsv.defaultSheetName);
                    setCsvSourceName('Laporan-Penjualan.csv');
                    setErrorMessage('');
                    setDataClearedNotice(false);
                  }}
                >
                  {tx.fromCsv.sampleButton}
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
                  {tx.fromCsv.emptyButton}
                </button>
              </div>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="csv-data-textarea">
                {tx.fromCsv.dataLabel}
              </label>
              <textarea
                id="csv-data-textarea"
                className="text-input office-code-textarea"
                rows={12}
                placeholder={tx.fromCsv.dataPlaceholder}
                value={rawDataText}
                onChange={(e) => {
                  setRawDataText(e.target.value);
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
                disabled={!rawDataText.trim() || isLoadingFiles}
                onClick={() => void handleExecuteFromCsv()}
              >
                {tx.fromCsv.actionButton}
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
              formatTag={tx.toPdf.stageTag}
              title={sourceExcel.doc.name}
              metaLeft={`${sourceExcel.workbook.sheets.length} ${t.common.sheets}`}
              metaRight={`${pageSize.toUpperCase()} | ${orientation === 'landscape' ? t.common.landscape : t.common.portrait}`}
              captionLeft={tx.toPdf.stageCaption}
              captionRight={formatBytes(sourceExcel.doc.sizeBytes)}
              motionPaused={motionPaused}
            />

            <div className="office-sheet-summary">
              <span className="control-label">
                {fmt(tx.toPdf.summaryTitle, {
                  count: sourceExcel.workbook.sheets.length,
                })}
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
                        {fmt(tx.toPdf.sheetStats, {
                          rows: sheet.rows.length,
                          cols: Math.max(0, ...sheet.rows.map((r) => r.length)),
                        })}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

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
                <span className="active-file-name">{sourceExcel.doc.name}</span>
                <span className="active-file-specs">
                  {sourceExcel.workbook.sheets.length} {t.common.sheets} |{' '}
                  {formatBytes(sourceExcel.doc.sizeBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tx.toPdf.replaceButton}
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

            <div className="control-group">
              <span className="control-label">{t.common.paperSize}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tx.toPdf.paperSizeAria}
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={pageSize === 'a4'}
                  onClick={() => setPageSize('a4')}
                >
                  {FORMAT_BADGE.a4}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={pageSize === 'letter'}
                  onClick={() => setPageSize('letter')}
                >
                  {FORMAT_BADGE.letter}
                </button>
              </div>
            </div>

            <div className="control-group">
              <span className="control-label">{tx.toPdf.orientationLabel}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tx.toPdf.orientationAria}
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={orientation === 'landscape'}
                  onClick={() => setOrientation('landscape')}
                >
                  {t.common.landscape}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={orientation === 'portrait'}
                  onClick={() => setOrientation('portrait')}
                >
                  {t.common.portrait}
                </button>
              </div>
              <p className="control-help">{tx.toPdf.landscapeHelp}</p>
            </div>

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                onClick={() => void handleExecuteToPdf()}
              >
                {tx.toPdf.actionButton}
              </button>
            </div>
          </aside>
        </div>
      )}

      {!isProcessing && !hasResult && mode === 'to-word' && wordSourceDoc && (
        <div className="merge-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode="folio"
              formatTag={tx.excelToWord.stageTag}
              title={wordSourceDoc.name}
              metaLeft={formatBytes(wordSourceDoc.sizeBytes)}
              metaRight={
                wordTarget === 'html' ? FORMAT_BADGE.html : FORMAT_BADGE.docx
              }
              captionLeft={tx.excelToWord.stageCaption}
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
                <span className="active-file-name">{wordSourceDoc.name}</span>
                <span className="active-file-specs">
                  {formatBytes(wordSourceDoc.sizeBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tx.excelToWord.replaceButton}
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

            <div className="control-group">
              <span className="control-label">{tx.excelToWord.formatLabel}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tx.excelToWord.formatAria}
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={wordTarget === 'docx'}
                  onClick={() => setWordTarget('docx')}
                >
                  {tx.excelToWord.docxOption}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={wordTarget === 'html'}
                  onClick={() => setWordTarget('html')}
                >
                  {tx.excelToWord.htmlOption}
                </button>
              </div>
            </div>

            <div className="controls-cta-pin">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                onClick={() => void handleExecuteToWord()}
              >
                {tx.excelToWord.actionButton}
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
              formatTag={tx.merge.stageTag}
              title={fmt(tx.merge.stageTitle, { count: mergeQueue.length })}
              metaLeft={`${totalMergeSheets} ${t.common.sheets}`}
              metaRight={FORMAT_BADGE.xlsx}
              captionLeft={tx.merge.stageCaption}
              captionRight={
                mergeMode === 'separate-sheets'
                  ? tx.merge.separateSheets
                  : tx.merge.singleSheet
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
                  {fmt(tx.merge.queueTitle, { count: mergeQueue.length })}
                </span>
                <span className="dropzone-hint">
                  {fmt(tx.merge.queueHint, { sheets: totalMergeSheets })}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLoadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tx.merge.addButton}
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
                <li key={item.doc.id} className="queue-row">
                  <span className="queue-order">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="queue-info">
                    <span className="queue-name" title={item.doc.name}>
                      {item.doc.name}
                    </span>
                    <span className="queue-pages">
                      {item.workbook.sheets.length} {t.common.sheets} |{' '}
                      {formatBytes(item.doc.sizeBytes)}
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
              <span className="control-label">{tx.merge.mergeModeLabel}</span>
              <div
                className="youtube-audio-mode"
                role="group"
                aria-label={tx.merge.mergeModeAria}
              >
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={mergeMode === 'separate-sheets'}
                  onClick={() => setMergeMode('separate-sheets')}
                >
                  {tx.merge.separateSheets}
                </button>
                <button
                  type="button"
                  className="category-pill"
                  aria-pressed={mergeMode === 'single-sheet'}
                  onClick={() => setMergeMode('single-sheet')}
                >
                  {tx.merge.singleSheet}
                </button>
              </div>
              <p className="control-help">{tx.merge.singleSheetHelp}</p>
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="excel-merge-output-name">
                {t.common.outputFileName}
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
                {tx.merge.actionButton}
              </button>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
};
