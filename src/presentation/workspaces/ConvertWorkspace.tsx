import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ConversionFormat,
  ConversionResult,
  ConversionStage,
  DocumentInput,
  DocxLayoutMode,
  DpiOption,
  ImageQualityOption,
  OcrLanguage,
  OcrMode,
  PageMarginOption,
  PageOrientationOption,
  PageSizeOption,
  ProgressEvent,
  TextFontSizeOption,
} from '@/domain/entities/Document';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { PrintLoader } from '../components/PrintLoader';
import { Stage3D, type StageMode } from '../components/Stage3D';
import { useArtifactBundleUrls } from '../hooks/useObjectUrl';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface ConvertWorkspaceProps {
  motionPaused: boolean;
  initialFormat?: ConversionFormat;
  initialOcrMode?: OcrMode;
  presetNonce?: number;
}

const FORMAT_OPTIONS: Array<{
  id: ConversionFormat;
  title: string;
  ext: string;
  tag: string;
}> = [
  { id: 'pdf-to-docx', title: 'PDF ke Word', ext: '.docx', tag: 'PDF -> DOCX' },
  { id: 'pdf-to-xlsx', title: 'PDF ke Excel', ext: '.xlsx', tag: 'PDF -> XLSX' },
  { id: 'pdf-to-png', title: 'PDF ke PNG', ext: '.png / .zip', tag: 'PDF -> PNG' },
  { id: 'pdf-to-jpg', title: 'PDF ke JPG', ext: '.jpg / .zip', tag: 'PDF -> JPG' },
  { id: 'pdf-to-webp', title: 'PDF ke WebP', ext: '.webp / .zip', tag: 'PDF -> WEBP' },
  { id: 'images-to-pdf', title: 'Gambar ke PDF', ext: '.pdf', tag: 'IMG -> PDF' },
  { id: 'text-to-pdf', title: 'Teks / DOCX ke PDF', ext: '.pdf', tag: 'TEKS -> PDF' },
];

const PIPELINE_STEPS: Array<{ id: ConversionStage; num: string; label: string }> = [
  { id: 'reading', num: '01', label: 'Membaca' },
  { id: 'ocr', num: '02', label: 'Pindai OCR' },
  { id: 'transforming', num: '03', label: 'Transformasi' },
  { id: 'exporting', num: '04', label: 'Ekspor' },
];

const ACCEPTED_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'txt',
  'md',
  'rtf',
]);

function isSupportedFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  if (ACCEPTED_EXTENSIONS.has(ext)) {
    return true;
  }
  return (
    file.type === 'application/pdf' ||
    file.type.startsWith('image/') ||
    file.type === 'text/plain' ||
    file.type === 'text/markdown' ||
    file.type === 'application/rtf'
  );
}

function inferDefaultFormat(
  files: DocumentInput[],
  currentFormat: ConversionFormat
): ConversionFormat {
  if (files.length === 0) {
    return currentFormat;
  }
  const first = files[0];
  const ext = getFileExtension(first.name);
  if (ext === 'pdf' || first.mimeType === 'application/pdf') {
    const pdfTargets: ConversionFormat[] = [
      'pdf-to-docx',
      'pdf-to-xlsx',
      'pdf-to-png',
      'pdf-to-jpg',
      'pdf-to-webp',
    ];
    return pdfTargets.includes(currentFormat) ? currentFormat : 'pdf-to-docx';
  }
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || first.mimeType.startsWith('image/')) {
    return 'images-to-pdf';
  }
  return 'text-to-pdf';
}

export const ConvertWorkspace: React.FC<ConvertWorkspaceProps> = ({
  motionPaused,
  initialFormat = 'pdf-to-docx',
  initialOcrMode = 'auto',
  presetNonce = 0,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [inputs, setInputs] = useState<DocumentInput[]>([]);
  const [format, setFormat] = useState<ConversionFormat>(initialFormat);
  const [dpi, setDpi] = useState<DpiOption>(150);
  const [imageQuality, setImageQuality] = useState<ImageQualityOption>(0.82);
  const [imgPageSize, setImgPageSize] = useState<PageSizeOption>('a4');
  const [imgOrientation, setImgOrientation] = useState<PageOrientationOption>('portrait');
  const [imgMargin, setImgMargin] = useState<PageMarginOption>('small');
  const [textPageSize, setTextPageSize] = useState<'a4' | 'letter'>('a4');
  const [textMargin, setTextMargin] = useState<PageMarginOption>('small');
  const [textFontSize, setTextFontSize] = useState<TextFontSizeOption>(11);
  const [ocrMode, setOcrMode] = useState<OcrMode>(initialOcrMode);
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>('ind+eng');
  const [docxLayoutMode, setDocxLayoutMode] = useState<DocxLayoutMode>('structured');
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    setFormat(initialFormat);
    setOcrMode(initialOcrMode);
  }, [initialFormat, initialOcrMode, presetNonce]);

  const [phase, setPhase] = useState<
    'empty' | 'loading' | 'ready' | 'converting' | 'complete' | 'error'
  >('empty');
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: 'reading',
    percent: 0,
    message: '',
  });
  const [errorMessage, setErrorMessage] = useState<string>('');
  const {
    result,
    urls: downloadUrls,
    setBundle: setOutputBundle,
    clear: clearOutput,
  } = useArtifactBundleUrls<ConversionResult>();

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleLoadFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) {
      return;
    }

    const unsupported = arr.filter((f) => !isSupportedFile(f));
    if (unsupported.length > 0) {
      setErrorMessage(
        `Format berkas tidak didukung: ${unsupported.map((f) => f.name).join(', ')}. Gunakan PDF, DOCX, PNG, JPG, WebP, TXT, MD, atau RTF.`
      );
      setPhase('error');
      return;
    }

    setPhase('loading');
    setErrorMessage('');
    clearOutput();

    try {
      const loaded = await Promise.all(arr.map((f) => readFileToDocumentInput(f)));
      setInputs(loaded);
      setFormat((prev) => inferDefaultFormat(loaded, prev));
      setPhase('ready');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membaca berkas dari perangkat.'
      );
      setPhase('error');
    }
  };

  const handleCreateSamplePdf = async () => {
    setPhase('loading');
    setErrorMessage('');
    clearOutput();

    try {
      const sampleDoc = await container.createSamplePdfUseCase.execute('laporan');
      setInputs([sampleDoc]);
      setFormat((prev) => inferDefaultFormat([sampleDoc], prev));
      setPhase('ready');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat berkas PDF contoh.'
      );
      setPhase('error');
    }
  };

  const handleStartConversion = async () => {
    if (inputs.length === 0) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    clearOutput();
    setErrorMessage('');
    setPhase('converting');
    setProgress({
      stage: 'reading',
      percent: 5,
      message: 'Menyiapkan mesin konversi lokal...',
    });

    try {
      const convResult = await container.convertDocumentUseCase.execute(
        {
          inputs,
          format,
          dpi,
          ocrMode,
          ocrLanguage,
          docxLayoutMode,
          imageQuality,
          imageToPdfOptions: {
            pageSize: imgPageSize,
            orientation: imgOrientation,
            margin: imgMargin,
          },
          textToPdfOptions: {
            pageSize: textPageSize,
            margin: textMargin,
            fontSize: textFontSize,
          },
        },
        (evt) => {
          setProgress(evt);
        },
        controller.signal
      );

      if (controller.signal.aborted) {
        return;
      }

      setOutputBundle(convResult);
      setPhase('complete');
    } catch (err) {
      if (err instanceof CancelledError) {
        setPhase('ready');
        setErrorMessage('');
      } else if (err instanceof DomainError) {
        setErrorMessage(err.message);
        setPhase('error');
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Konversi gagal dijalankan.'
        );
        setPhase('error');
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    clearOutput();
    setErrorMessage('');
    setInputs([]);
    setPhase('empty');
  };

  const totalInputBytes = useMemo(
    () => inputs.reduce((acc, item) => acc + item.sizeBytes, 0),
    [inputs]
  );

  const stageMode: StageMode = useMemo(() => {
    if (phase === 'empty') {
      return 'empty';
    }
    if (phase === 'converting' && progress.stage === 'ocr') {
      return 'scanning';
    }
    if (format === 'pdf-to-png' || format === 'pdf-to-jpg' || format === 'pdf-to-webp') {
      return 'fan';
    }
    if (format === 'images-to-pdf') {
      return 'folio';
    }
    return 'stack';
  }, [phase, progress.stage, format]);

  const activeFormatMeta =
    FORMAT_OPTIONS.find((opt) => opt.id === format) ?? FORMAT_OPTIONS[0];

  const isPdfImageTarget =
    format === 'pdf-to-png' || format === 'pdf-to-jpg' || format === 'pdf-to-webp';
  const showDocxLayoutControl = format === 'pdf-to-docx';
  const isDocxVisualReplica =
    format === 'pdf-to-docx' && docxLayoutMode === 'exact-visual';
  const showQualityControl = format === 'pdf-to-jpg' || format === 'pdf-to-webp';
  const showOcrControl =
    (format === 'pdf-to-docx' && docxLayoutMode === 'structured') ||
    format === 'pdf-to-xlsx';
  const showDpiControl =
    isPdfImageTarget || isDocxVisualReplica || (showOcrControl && ocrMode !== 'off');
  const showImagePdfOptions = format === 'images-to-pdf';
  const showTextPdfOptions = format === 'text-to-pdf';

  const stageOrderIndex = PIPELINE_STEPS.findIndex((s) => s.id === progress.stage);

  return (
    <section
      id="panel-convert"
      role="tabpanel"
      aria-labelledby="tab-convert"
      className="workspace-panel"
    >
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Konversi &amp; Pindai OCR</h1>
          <p className="workspace-desc">
            Konversi berkas PDF, Word, gambar, dan teks secara lokal dengan dukungan
            pengenalan karakter OCR Bahasa Indonesia dan Inggris.
          </p>
        </div>
      </div>

      <div className="convert-grid">
        <div className="surface-pane stage-pane">
          <Stage3D
            mode={stageMode}
            formatTag={activeFormatMeta.tag}
            title={
              inputs.length === 0
                ? 'Belum ada berkas dimuat'
                : inputs.length === 1
                ? inputs[0].name
                : `${inputs.length} berkas siap diproses`
            }
            metaLeft={inputs.length === 0 ? 'Siap' : formatBytes(totalInputBytes)}
            metaRight={showDpiControl ? `${dpi} DPI` : 'A4'}
            captionLeft={
              phase === 'converting'
                ? progress.message
                : 'Tarik berkas ke panggung atau pilih dari perangkat'
            }
            captionRight={
              phase === 'converting'
                ? `${progress.percent}%`
                : activeFormatMeta.ext.toUpperCase()
            }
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

          <input
            ref={fileInputRef}
            type="file"
            className="file-input-hidden"
            multiple
            accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,.rtf"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleLoadFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />

          <div
            className={`dropzone${isDragOver ? ' is-dragover' : ''}`}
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
              <span className="dropzone-title">
                {inputs.length === 0
                  ? 'Muat Dokumen Sumber'
                  : 'Ganti atau Tambah Dokumen'}
              </span>
              <span className="dropzone-hint">
                Mendukung PDF, DOCX, PNG, JPG, WebP, TXT, MD, dan RTF.
              </span>
            </div>
            <div className="dropzone-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => fileInputRef.current?.click()}
                disabled={phase === 'converting' || phase === 'loading'}
              >
                Pilih Berkas
              </button>
              <button
                type="button"
                className="chip-btn"
                onClick={() => void handleCreateSamplePdf()}
                disabled={phase === 'converting' || phase === 'loading'}
              >
                Buat PDF Contoh Nyata
              </button>
            </div>
          </div>

          {inputs.length > 0 && (
            <div className="active-file-bar">
              <div className="active-file-meta">
                <span className="active-file-name">
                  {inputs.length === 1
                    ? inputs[0].name
                    : `${inputs[0].name} (+${inputs.length - 1} lainnya)`}
                </span>
                <span className="active-file-specs">
                  {inputs.length} berkas | {formatBytes(totalInputBytes)}
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={handleReset}
                disabled={phase === 'converting'}
              >
                Bersihkan
              </button>
            </div>
          )}

          {phase === 'loading' && (
            <PrintLoader
              title="Memuat Berkas Dokumen"
              description="Membaca data biner dan menyiapkan ruang kerja konversi lokal..."
            />
          )}

          {phase === 'converting' && (
            <div className="state-panel" role="status" aria-live="polite">
              <div className="state-heading-row">
                <h3 className="state-title">Memproses Konversi</h3>
                <span className="state-metric">{progress.percent}%</span>
              </div>

              <div className="progress-track" aria-hidden="true">
                <div
                  className="progress-fill"
                  style={{ transform: `scaleX(${progress.percent / 100})` }}
                />
              </div>

              <p className="control-help">{progress.message}</p>

              <ol className="step-list">
                {PIPELINE_STEPS.map((step, idx) => {
                  const state =
                    idx < stageOrderIndex
                      ? 'done'
                      : idx === stageOrderIndex
                      ? 'active'
                      : 'pending';
                  return (
                    <li
                      key={step.id}
                      className="step-item"
                      data-step-state={state}
                    >
                      <span className="step-num">{step.num}</span>
                      <span className="step-name">{step.label}</span>
                    </li>
                  );
                })}
              </ol>

              <div className="state-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleCancel}
                >
                  Batalkan
                </button>
              </div>
            </div>
          )}

          {phase === 'complete' && result && downloadUrls && (
            <div
              className="state-panel state-panel--complete"
              role="status"
              aria-live="polite"
            >
              <div className="state-heading-row">
                <h3 className="state-title">Konversi Selesai</h3>
                <span className="state-metric">
                  {formatBytes(result.primaryArtifact.sizeBytes)}
                </span>
              </div>

              <p className="control-help">
                Berkas <strong>{result.primaryArtifact.fileName}</strong> (
                {result.primaryArtifact.pageCount} halaman) siap diunduh.
                {result.usedOcrPages.length > 0
                  ? ` OCR dijalankan pada halaman: ${result.usedOcrPages.join(', ')}.`
                  : ''}
              </p>

              <div className="state-actions">
                <a
                  href={downloadUrls.primary}
                  download={result.primaryArtifact.fileName}
                  className="btn-primary download-link"
                >
                  Unduh {result.primaryArtifact.fileName}
                </a>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setPhase('ready')}
                >
                  Konversi Ulang
                </button>
              </div>

              {result.individualArtifacts.length > 1 && (
                <div className="result-list">
                  {result.individualArtifacts.map((art, idx) => (
                    <div key={art.fileName} className="result-row">
                      <div className="result-row-info">
                        <span className="result-row-name">{art.fileName}</span>
                        <span className="result-row-meta">
                          {formatBytes(art.sizeBytes)}
                        </span>
                      </div>
                      <a
                        href={downloadUrls.individuals[idx]}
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

          {phase === 'error' && (
            <div
              className="state-panel state-panel--error"
              role="alert"
              aria-live="assertive"
            >
              <div className="state-heading-row">
                <h3 className="state-title">Konversi Gagal</h3>
              </div>
              <p className="control-help">{errorMessage}</p>
              <div className="state-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    setPhase(inputs.length > 0 ? 'ready' : 'empty')
                  }
                >
                  Coba Lagi
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="surface-pane controls-pane" aria-label="Pengaturan konversi">
          <div className="control-group">
            <span className="control-label">Format Keluaran</span>
            <div className="format-grid">
              {FORMAT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="format-option"
                  aria-pressed={format === opt.id}
                  disabled={phase === 'converting'}
                  onClick={() => {
                    setFormat(opt.id);
                    if (phase === 'error') {
                      setErrorMessage('');
                      setPhase(inputs.length > 0 ? 'ready' : 'empty');
                    }
                  }}
                >
                  <span className="format-option-title">{opt.title}</span>
                  <span className="format-option-ext">{opt.ext}</span>
                </button>
              ))}
            </div>
          </div>

          {showDocxLayoutControl && (
            <>
              <hr className="control-divider" />
              <div className="control-group">
                <span className="control-label">Mode Tata Letak Word</span>
                <div className="segmented" role="group" aria-label="Mode tata letak Word">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={docxLayoutMode === 'structured'}
                    disabled={phase === 'converting'}
                    onClick={() => setDocxLayoutMode('structured')}
                  >
                    Tata Letak &amp; Tabel
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={docxLayoutMode === 'exact-visual'}
                    disabled={phase === 'converting'}
                    onClick={() => {
                      setDocxLayoutMode('exact-visual');
                      if (dpi === 72) {
                        setDpi(150);
                      }
                    }}
                  >
                    Identik Visual
                  </button>
                </div>
                <p className="control-help">
                  {docxLayoutMode === 'structured'
                    ? 'Merekonstruksi tabel, kolom angka, judul, dan paragraf agar dapat disunting penuh di Word.'
                    : 'Menyematkan render halaman beresolusi tinggi agar tampilan Word identik dengan PDF asli.'}
                </p>
              </div>
            </>
          )}

          {showDpiControl && (
            <>
              <hr className="control-divider" />
              <div className="control-group">
                <span className="control-label">Resolusi Render (DPI)</span>
                <div className="segmented" role="group" aria-label="Pilihan DPI">
                  {!isDocxVisualReplica && (
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={dpi === 72}
                      disabled={phase === 'converting'}
                      onClick={() => setDpi(72)}
                    >
                      72 DPI Web
                    </button>
                  )}
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={dpi === 150}
                    disabled={phase === 'converting'}
                    onClick={() => setDpi(150)}
                  >
                    150 DPI Layar
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={dpi === 300}
                    disabled={phase === 'converting'}
                    onClick={() => setDpi(300)}
                  >
                    300 DPI Cetak
                  </button>
                </div>
                <p className="control-help">
                  Resolusi lebih tinggi menghasilkan teks pindaian dan gambar halaman
                  yang lebih tajam.
                </p>
              </div>
            </>
          )}

          {showQualityControl && (
            <>
              <hr className="control-divider" />
              <div className="control-group">
                <span className="control-label">Kualitas Kompresi Gambar</span>
                <div className="segmented" role="group" aria-label="Kualitas gambar">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imageQuality === 0.6}
                    disabled={phase === 'converting'}
                    onClick={() => setImageQuality(0.6)}
                  >
                    Standar 60%
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imageQuality === 0.82}
                    disabled={phase === 'converting'}
                    onClick={() => setImageQuality(0.82)}
                  >
                    Tinggi 82%
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imageQuality === 0.95}
                    disabled={phase === 'converting'}
                    onClick={() => setImageQuality(0.95)}
                  >
                    Maksimal 95%
                  </button>
                </div>
              </div>
            </>
          )}

          {showImagePdfOptions && (
            <>
              <hr className="control-divider" />
              <div className="control-group">
                <span className="control-label">Ukuran Halaman</span>
                <div className="segmented" role="group" aria-label="Ukuran halaman PDF">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgPageSize === 'a4'}
                    disabled={phase === 'converting'}
                    onClick={() => setImgPageSize('a4')}
                  >
                    A4
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgPageSize === 'letter'}
                    disabled={phase === 'converting'}
                    onClick={() => setImgPageSize('letter')}
                  >
                    US Letter
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgPageSize === 'fit'}
                    disabled={phase === 'converting'}
                    onClick={() => setImgPageSize('fit')}
                  >
                    Sesuai Gambar
                  </button>
                </div>
              </div>

              {imgPageSize !== 'fit' && (
                <div className="control-group">
                  <span className="control-label">Orientasi Kertas</span>
                  <div className="segmented" role="group" aria-label="Orientasi kertas">
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgOrientation === 'portrait'}
                      disabled={phase === 'converting'}
                      onClick={() => setImgOrientation('portrait')}
                    >
                      Potret
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgOrientation === 'landscape'}
                      disabled={phase === 'converting'}
                      onClick={() => setImgOrientation('landscape')}
                    >
                      Lanskap
                    </button>
                  </div>
                </div>
              )}

              <div className="control-group">
                <span className="control-label">Margin Halaman</span>
                <div className="segmented" role="group" aria-label="Margin halaman gambar">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgMargin === 'none'}
                    disabled={phase === 'converting'}
                    onClick={() => setImgMargin('none')}
                  >
                    Tanpa
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgMargin === 'small'}
                    disabled={phase === 'converting'}
                    onClick={() => setImgMargin('small')}
                  >
                    Kecil
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgMargin === 'large'}
                    disabled={phase === 'converting'}
                    onClick={() => setImgMargin('large')}
                  >
                    Besar
                  </button>
                </div>
              </div>
            </>
          )}

          {showTextPdfOptions && (
            <>
              <hr className="control-divider" />
              <div className="control-group">
                <span className="control-label">Ukuran Kertas</span>
                <div className="segmented" role="group" aria-label="Ukuran kertas teks">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textPageSize === 'a4'}
                    disabled={phase === 'converting'}
                    onClick={() => setTextPageSize('a4')}
                  >
                    A4
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textPageSize === 'letter'}
                    disabled={phase === 'converting'}
                    onClick={() => setTextPageSize('letter')}
                  >
                    US Letter
                  </button>
                </div>
              </div>

              <div className="control-group">
                <span className="control-label">Margin Dokumen</span>
                <div className="segmented" role="group" aria-label="Margin dokumen teks">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textMargin === 'none'}
                    disabled={phase === 'converting'}
                    onClick={() => setTextMargin('none')}
                  >
                    Tanpa
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textMargin === 'small'}
                    disabled={phase === 'converting'}
                    onClick={() => setTextMargin('small')}
                  >
                    Kecil
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textMargin === 'large'}
                    disabled={phase === 'converting'}
                    onClick={() => setTextMargin('large')}
                  >
                    Besar
                  </button>
                </div>
              </div>

              <div className="control-group">
                <span className="control-label">Ukuran Huruf Isi</span>
                <div className="segmented" role="group" aria-label="Ukuran huruf isi">
                  {([10, 11, 12, 14] as TextFontSizeOption[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className="segmented-btn"
                      aria-pressed={textFontSize === sz}
                      disabled={phase === 'converting'}
                      onClick={() => setTextFontSize(sz)}
                    >
                      {sz} pt
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {showOcrControl && (
            <>
              <hr className="control-divider" />
              <div
                className={`ocr-section${ocrMode !== 'off' ? ' is-highlighted' : ''}`}
              >
                <div className="ocr-header">
                  <span className="control-label">Pengenalan Teks OCR</span>
                  <span className="ocr-badge">Tesseract Lokal</span>
                </div>

                <div className="segmented" role="group" aria-label="Mode OCR">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={ocrMode === 'off'}
                    disabled={phase === 'converting'}
                    onClick={() => setOcrMode('off')}
                  >
                    Mati
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={ocrMode === 'auto'}
                    disabled={phase === 'converting'}
                    onClick={() => setOcrMode('auto')}
                  >
                    Otomatis
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={ocrMode === 'force'}
                    disabled={phase === 'converting'}
                    onClick={() => setOcrMode('force')}
                  >
                    Paksa OCR
                  </button>
                </div>

                {ocrMode !== 'off' && (
                  <div className="control-group">
                    <span className="control-label">Bahasa OCR</span>
                    <div className="segmented" role="group" aria-label="Bahasa OCR">
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={ocrLanguage === 'ind+eng'}
                        disabled={phase === 'converting'}
                        onClick={() => setOcrLanguage('ind+eng')}
                      >
                        ID + EN
                      </button>
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={ocrLanguage === 'ind'}
                        disabled={phase === 'converting'}
                        onClick={() => setOcrLanguage('ind')}
                      >
                        ID
                      </button>
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={ocrLanguage === 'eng'}
                        disabled={phase === 'converting'}
                        onClick={() => setOcrLanguage('eng')}
                      >
                        EN
                      </button>
                    </div>
                  </div>
                )}

                <p className="control-help">
                  Mode Otomatis menjalankan OCR hanya pada halaman PDF tanpa lapisan
                  teks tertanam (hasil pindai).
                </p>
              </div>
            </>
          )}

          <hr className="control-divider" />

          <button
            type="button"
            className="btn-primary"
            disabled={
              inputs.length === 0 || phase === 'converting' || phase === 'loading'
            }
            onClick={() => void handleStartConversion()}
          >
            {phase === 'converting' ? 'Sedang Mengonversi...' : 'Mulai Konversi'}
          </button>
        </aside>
      </div>
    </section>
  );
};
