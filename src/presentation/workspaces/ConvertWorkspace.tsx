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
import { GeneralLoader, type GeneralLoaderStep } from '../components/GeneralLoader';
import { Stage3D, type StageMode } from '../components/Stage3D';
import { ToolIcon } from '../components/ToolIcons';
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
  onBackHome?: () => void;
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
  { id: 'reading', num: '01', label: 'Baca' },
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
  onBackHome,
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
  const loaderSteps: GeneralLoaderStep[] = PIPELINE_STEPS.map((step, idx) => ({
    id: step.id,
    num: step.num,
    label: step.label,
    state:
      idx < stageOrderIndex
        ? 'done'
        : idx === stageOrderIndex
        ? 'active'
        : 'pending',
  }));

  const isUploadStage =
    phase === 'empty' ||
    phase === 'loading' ||
    (phase === 'error' && inputs.length === 0);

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

      {phase === 'converting' && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={`Memproses ${activeFormatMeta.title}`}
            subtitle={progress.message}
            percent={progress.percent}
            steps={loaderSteps}
            onCancel={handleCancel}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {phase === 'complete' && result && downloadUrls && (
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
                aria-label="Kembali ke pengaturan konversi"
                title="Kembali ke pengaturan"
                onClick={() => setPhase('ready')}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">Selesai</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">Dokumen Anda siap diunduh</h2>
              <p className="workflow-result-summary">
                <strong>{result.primaryArtifact.fileName}</strong> ({result.primaryArtifact.pageCount}{' '}
                halaman | {formatBytes(result.primaryArtifact.sizeBytes)})
                {result.usedOcrPages.length > 0
                  ? ` | OCR halaman ${result.usedOcrPages.join(', ')}`
                  : ''}
              </p>

              <div className="workflow-result-actions">
                <a
                  href={downloadUrls.primary}
                  download={result.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  Unduh {result.primaryArtifact.fileName}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  Konversi Berkas Lain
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
        </div>
      )}

      {isUploadStage && (
        <div className="workflow-upload-stage surface-pane">
          <div className="workflow-upload-head">
            <div className="workflow-upload-pill">
              <ToolIcon id={format} className="workflow-upload-icon" />
              <span>{activeFormatMeta.title}</span>
              <span className="workflow-upload-ext">{activeFormatMeta.ext}</span>
            </div>
          </div>

          <Stage3D
            mode={stageMode}
            formatTag={activeFormatMeta.tag}
            title="Belum ada berkas dimuat"
            metaLeft="Siap"
            metaRight={showDpiControl ? `${dpi} DPI` : 'A4'}
            captionLeft="Tarik berkas ke panggung atau pilih dari perangkat"
            captionRight={activeFormatMeta.ext.toUpperCase()}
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

          {phase === 'loading' ? (
            <GeneralLoader
              variant="panel"
              title="Memuat Berkas Dokumen"
              subtitle="Membaca data biner dan menyiapkan ruang kerja konversi lokal..."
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
                <span className="dropzone-title">Pilih Dokumen Sumber</span>
                <span className="dropzone-hint">
                  Mendukung PDF, DOCX, PNG, JPG, WebP, TXT, MD, dan RTF. Diproses 100% lokal.
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Pilih Berkas
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleCreateSamplePdf()}
                >
                  Buat PDF Contoh Nyata
                </button>
              </div>
            </div>
          )}

          {phase === 'error' && errorMessage && (
            <div
              className="state-panel state-panel--error"
              role="alert"
              aria-live="assertive"
            >
              <div className="state-heading-row">
                <h3 className="state-title">Berkas Tidak Dapat Dimuat</h3>
              </div>
              <p className="control-help">{errorMessage}</p>
            </div>
          )}

          <div className="workflow-format-strip" role="group" aria-label="Pilih format tujuan">
            {FORMAT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="chip-btn"
                aria-pressed={format === opt.id}
                onClick={() => setFormat(opt.id)}
              >
                {opt.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {!isUploadStage && phase !== 'converting' && phase !== 'complete' && (
      <div className="convert-grid">
        <div className="surface-pane stage-pane">
          <Stage3D
            mode={stageMode}
            formatTag={activeFormatMeta.tag}
            title={
              inputs.length === 1
                ? inputs[0].name
                : `${inputs.length} berkas siap diproses`
            }
            metaLeft={formatBytes(totalInputBytes)}
            metaRight={showDpiControl ? `${dpi} DPI` : 'A4'}
            captionLeft="Tarik berkas lain untuk mengganti masukan"
            captionRight={activeFormatMeta.ext.toUpperCase()}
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
            <div className="dropzone-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                Ganti Berkas
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={handleReset}
              >
                Bersihkan
              </button>
            </div>
          </div>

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
                  onClick={() => setPhase('ready')}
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
                      onClick={() => setDocxLayoutMode('structured')}
                  >
                    Tata Letak &amp; Tabel
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={docxLayoutMode === 'exact-visual'}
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
                          onClick={() => setDpi(72)}
                    >
                      72 DPI Web
                    </button>
                  )}
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={dpi === 150}
                      onClick={() => setDpi(150)}
                  >
                    150 DPI Layar
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={dpi === 300}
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
                      onClick={() => setImageQuality(0.6)}
                  >
                    Standar 60%
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imageQuality === 0.82}
                      onClick={() => setImageQuality(0.82)}
                  >
                    Tinggi 82%
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imageQuality === 0.95}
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
                      onClick={() => setImgPageSize('a4')}
                  >
                    A4
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgPageSize === 'letter'}
                      onClick={() => setImgPageSize('letter')}
                  >
                    US Letter
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgPageSize === 'fit'}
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
                          onClick={() => setImgOrientation('portrait')}
                    >
                      Potret
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgOrientation === 'landscape'}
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
                      onClick={() => setImgMargin('none')}
                  >
                    Tanpa
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgMargin === 'small'}
                      onClick={() => setImgMargin('small')}
                  >
                    Kecil
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={imgMargin === 'large'}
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
                      onClick={() => setTextPageSize('a4')}
                  >
                    A4
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textPageSize === 'letter'}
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
                      onClick={() => setTextMargin('none')}
                  >
                    Tanpa
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textMargin === 'small'}
                      onClick={() => setTextMargin('small')}
                  >
                    Kecil
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={textMargin === 'large'}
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
                      onClick={() => setOcrMode('off')}
                  >
                    Mati
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={ocrMode === 'auto'}
                      onClick={() => setOcrMode('auto')}
                  >
                    Otomatis
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={ocrMode === 'force'}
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
                              onClick={() => setOcrLanguage('ind+eng')}
                      >
                        ID + EN
                      </button>
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={ocrLanguage === 'ind'}
                              onClick={() => setOcrLanguage('ind')}
                      >
                        ID
                      </button>
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={ocrLanguage === 'eng'}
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

          <div className="controls-cta-pin">
            <button
              type="button"
              className="btn-primary controls-cta-full"
              disabled={inputs.length === 0}
              onClick={() => void handleStartConversion()}
            >
              Mulai Konversi
            </button>
          </div>
        </aside>
      </div>
      )}
    </section>
  );
};
