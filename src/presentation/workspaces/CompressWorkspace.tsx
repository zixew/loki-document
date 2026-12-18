import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PDF_COMPRESSION_PRESETS,
  type CompressionStats,
  type CompressionToolMode,
  type ImageBatchCompressionResult,
  type ImageCompressionFormat,
  type ImageCompressionOptions,
  type ImageResizePreset,
  type PdfCompressionDpi,
  type PdfCompressionEngineMode,
  type PdfCompressionOptions,
  type PdfCompressionPreset,
  type PdfCompressionResult,
} from '@/domain/entities/Compression';
import type {
  ConversionStage,
  DocumentInput,
  ProgressEvent,
} from '@/domain/entities/Document';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader, type GeneralLoaderStep } from '../components/GeneralLoader';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface CompressWorkspaceProps {
  mode: CompressionToolMode;
  motionPaused: boolean;
  onBackCategory: () => void;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const PDF_DPI_OPTIONS: readonly PdfCompressionDpi[] = [72, 96, 120, 150, 200, 300];

const PIPELINE_STEPS: Array<{ id: ConversionStage; num: string; label: string }> = [
  { id: 'reading', num: '01', label: 'Baca' },
  { id: 'transforming', num: '02', label: 'Kompresi' },
  { id: 'exporting', num: '03', label: 'Kemas' },
];

const FALLBACK_SAMPLE_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function createSampleImageInput(): Promise<DocumentInput> {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, '#f3ede2');
      grad.addColorStop(0.5, '#d8c3a5');
      grad.addColorStop(1, '#2f4550');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < 42; i += 1) {
        const x = (i * 197) % canvas.width;
        const y = (i * 131) % canvas.height;
        const r = 36 + (i % 7) * 18;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(184, 59, 36, 0.28)' : 'rgba(29, 49, 79, 0.25)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#1b1815';
      ctx.font = 'bold 54px serif';
      ctx.fillText('LokiDocument Sample Studio Photo', 88, 160);
      ctx.font = '28px sans-serif';
      ctx.fillText('1600 x 1000 px PNG | Uji Kompresi Gambar Lokal', 88, 220);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((res) => resolve(res), 'image/png')
      );
      if (blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        return {
          id: `sample-img-${Date.now()}`,
          name: 'LokiDocument-Contoh-Foto.png',
          mimeType: 'image/png',
          bytes,
          sizeBytes: bytes.byteLength,
        };
      }
    }
  }

  return {
    id: `sample-img-${Date.now()}`,
    name: 'LokiDocument-Contoh-Foto.png',
    mimeType: 'image/png',
    bytes: FALLBACK_SAMPLE_PNG.slice(),
    sizeBytes: FALLBACK_SAMPLE_PNG.byteLength,
  };
}

function isSupportedFile(file: File, mode: CompressionToolMode): boolean {
  const ext = getFileExtension(file.name);
  if (mode === 'pdf') {
    return ext === 'pdf' || file.type === 'application/pdf';
  }
  return IMAGE_EXTS.has(ext) || IMAGE_MIMES.has(file.type);
}

interface ModeMeta {
  iconId: ToolIconId;
  tintKey: 'pdf' | 'webp';
  backHref: '/kategori/pdf' | '/kategori/gambar';
  backLabel: string;
  heading: string;
  subtitle: string;
  stageTag: string;
  extBadge: string;
  accept: string;
  dropTitle: string;
  dropHint: string;
  sampleLabel: string;
  loaderTitle: string;
}

const MODE_META: Record<CompressionToolMode, ModeMeta> = {
  pdf: {
    iconId: 'compress-pdf',
    tintKey: 'pdf',
    backHref: '/kategori/pdf',
    backLabel: 'Kategori PDF',
    heading: 'Kompres PDF',
    subtitle:
      'Kecilkan ukuran berkas PDF secara lokal dengan pilihan optimasi struktur tanpa rasterisasi atau kompresi gambar, DPI, dan grayscale.',
    stageTag: 'KOMPRES PDF',
    extBadge: '.pdf',
    accept: '.pdf,application/pdf',
    dropTitle: 'Pilih Berkas PDF untuk Dikompresi',
    dropHint:
      'Unggah satu dokumen PDF untuk dikecilkan ukurannya langsung di peramban Anda.',
    sampleLabel: 'Buat PDF Contoh Nyata',
    loaderTitle: 'Mengompresi Dokumen PDF',
  },
  image: {
    iconId: 'compress-image',
    tintKey: 'webp',
    backHref: '/kategori/gambar',
    backLabel: 'Kategori Gambar',
    heading: 'Kompres Gambar',
    subtitle:
      'Kecilkan satu atau banyak gambar PNG, JPG, dan WebP sekaligus dengan kontrol format, kualitas, ubah ukuran piksel, serta penghapusan EXIF otomatis.',
    stageTag: 'KOMPRES GAMBAR',
    extBadge: '.png / .jpg / .webp',
    accept: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    dropTitle: 'Pilih Berkas Gambar untuk Dikompresi',
    dropHint:
      'Unggah satu atau beberapa gambar PNG, JPG, atau WebP untuk dikompresi secara batch lokal.',
    sampleLabel: 'Buat Gambar Contoh Nyata',
    loaderTitle: 'Mengompresi Berkas Gambar',
  },
};

function renderSavingsSummary(stats: CompressionStats): string {
  if (stats.alreadyOptimal) {
    return 'Berkas sudah optimal (0% penghematan tambahan)';
  }
  return `Hemat ${formatBytes(stats.savedBytes)} (${stats.savedPercent}%)`;
}

export const CompressWorkspace: React.FC<CompressWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
}) => {
  const meta = MODE_META[mode];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const [inputs, setInputs] = useState<DocumentInput[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [phase, setPhase] = useState<
    'empty' | 'loading' | 'ready' | 'processing' | 'complete' | 'error'
  >('empty');
  const [errorMessage, setErrorMessage] = useState('');
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: 'reading',
    percent: 0,
    message: '',
  });

  // PDF compression controls
  const [pdfPreset, setPdfPreset] = useState<PdfCompressionPreset>('recommended');
  const [pdfEngineMode, setPdfEngineMode] =
    useState<PdfCompressionEngineMode>('raster');
  const [pdfDpi, setPdfDpi] = useState<PdfCompressionDpi>(150);
  const [pdfQualityPct, setPdfQualityPct] = useState<number>(78);
  const [pdfGrayscale, setPdfGrayscale] = useState<boolean>(false);
  const [pdfStripMetadata, setPdfStripMetadata] = useState<boolean>(true);
  const [pdfResultMeta, setPdfResultMeta] = useState<PdfCompressionResult | null>(
    null
  );

  // Image compression controls
  const [imgFormat, setImgFormat] = useState<ImageCompressionFormat>('webp');
  const [imgQualityPct, setImgQualityPct] = useState<number>(80);
  const [imgResizePreset, setImgResizePreset] =
    useState<ImageResizePreset>('original');
  const [imgCustomWidth, setImgCustomWidth] = useState<string>('1280');
  const [imgCustomHeight, setImgCustomHeight] = useState<string>('720');
  const [imgLockAspect, setImgLockAspect] = useState<boolean>(true);
  const [imgGrayscale, setImgGrayscale] = useState<boolean>(false);

  const {
    artifact: pdfArtifact,
    url: pdfDownloadUrl,
    setArtifact: setPdfArtifact,
    clear: clearPdfArtifact,
  } = useArtifactUrl();

  const {
    result: imageBatchResult,
    urls: imageBundleUrls,
    setBundle: setImageBundle,
    clear: clearImageBundle,
  } = useArtifactBundleUrls<ImageBatchCompressionResult>();

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const totalInputBytes = useMemo(
    () => inputs.reduce((sum, item) => sum + item.sizeBytes, 0),
    [inputs]
  );

  const loaderSteps = useMemo<GeneralLoaderStep[]>(() => {
    const activeIdx = PIPELINE_STEPS.findIndex((s) => s.id === progress.stage);
    return PIPELINE_STEPS.map((step, idx) => ({
      id: step.id,
      num: step.num,
      label: step.label,
      state:
        idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending',
    }));
  }, [progress.stage]);

  const clearOutputs = () => {
    clearPdfArtifact();
    clearImageBundle();
    setPdfResultMeta(null);
  };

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

  const applyPdfPreset = (preset: Exclude<PdfCompressionPreset, 'custom'>) => {
    const cfg = PDF_COMPRESSION_PRESETS[preset];
    setPdfPreset(preset);
    setPdfEngineMode(cfg.engineMode);
    setPdfDpi(cfg.dpi);
    setPdfQualityPct(Math.round(cfg.jpegQuality * 100));
    setPdfGrayscale(cfg.grayscale);
    setPdfStripMetadata(cfg.stripMetadata);
  };

  const handleLoadFiles = async (fileList: FileList | File[], append = false) => {
    const rawFiles = Array.from(fileList);
    if (rawFiles.length === 0) {
      return;
    }

    const unsupported = rawFiles.filter((file) => !isSupportedFile(file, mode));
    if (unsupported.length > 0) {
      setErrorMessage(
        mode === 'pdf'
          ? `Format berkas tidak didukung: ${unsupported.map((f) => f.name).join(', ')}. Gunakan berkas PDF (.pdf).`
          : `Format berkas tidak didukung: ${unsupported.map((f) => f.name).join(', ')}. Gunakan gambar PNG, JPG, atau WebP.`
      );
      if (inputs.length === 0) {
        setPhase('empty');
      } else {
        setPhase('error');
      }
      return;
    }

    const selected = mode === 'pdf' ? [rawFiles[0]] : rawFiles;
    setErrorMessage('');
    clearOutputs();
    setPhase('loading');

    try {
      const loaded: DocumentInput[] = [];
      for (const file of selected) {
        const doc = await readFileToDocumentInput(file);
        loaded.push(doc);
      }
      if (!isMountedRef.current) {
        return;
      }
      setInputs((prev) => (append && mode === 'image' ? [...prev, ...loaded] : loaded));
      setPhase('ready');
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Gagal membaca berkas dari perangkat.'
      );
      setPhase(inputs.length > 0 ? 'error' : 'empty');
    }
  };

  const handleLoadSample = async () => {
    setErrorMessage('');
    clearOutputs();
    setPhase('loading');

    try {
      const sample =
        mode === 'pdf'
          ? await container.createSamplePdfUseCase.execute()
          : await createSampleImageInput();
      if (!isMountedRef.current) {
        return;
      }
      setInputs([sample]);
      setPhase('ready');
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat berkas contoh.'
      );
      setPhase('empty');
    }
  };

  const handleRemoveInput = (id: string) => {
    clearOutputs();
    setInputs((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (next.length === 0) {
        setPhase('empty');
      }
      return next;
    });
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearOutputs();
    setInputs([]);
    setErrorMessage('');
    setPhase('empty');
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleExecuteCompression = async () => {
    if (inputs.length === 0) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setErrorMessage('');
    clearOutputs();
    setPhase('processing');
    setProgress({
      stage: 'reading',
      percent: 5,
      message: 'Menyiapkan proses kompresi lokal...',
    });

    try {
      if (mode === 'pdf') {
        const options: PdfCompressionOptions = {
          preset: pdfPreset,
          engineMode: pdfEngineMode,
          dpi: pdfDpi,
          jpegQuality: pdfQualityPct / 100,
          grayscale: pdfGrayscale,
          stripMetadata: pdfStripMetadata,
        };
        const res = await container.compressFilesUseCase.compressPdf(
          inputs[0],
          options,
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
        setPdfResultMeta(res);
        setPdfArtifact(res.artifact);
        setPhase('complete');
      } else {
        const parsedW = Number.parseInt(imgCustomWidth, 10);
        const parsedH = Number.parseInt(imgCustomHeight, 10);
        const options: ImageCompressionOptions = {
          outputFormat: imgFormat,
          quality: imgQualityPct / 100,
          resizePreset: imgResizePreset,
          customWidth: Number.isFinite(parsedW) && parsedW > 0 ? parsedW : undefined,
          customHeight: Number.isFinite(parsedH) && parsedH > 0 ? parsedH : undefined,
          lockAspectRatio: imgLockAspect,
          grayscale: imgGrayscale,
        };
        const res = await container.compressFilesUseCase.compressImages(
          inputs,
          options,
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
        setImageBundle(res);
        setPhase('complete');
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof CancelledError) {
        setPhase('ready');
        return;
      }
      setErrorMessage(
        err instanceof DomainError
          ? err.message
          : 'Terjadi kesalahan saat mengompresi berkas.'
      );
      setPhase('error');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const isUploadStage = phase === 'empty' || phase === 'loading';
  const isConfigureStage = phase === 'ready' || phase === 'error';
  const hasPdfResult =
    mode === 'pdf' &&
    phase === 'complete' &&
    Boolean(pdfResultMeta && pdfArtifact && pdfDownloadUrl);
  const hasImageResult =
    mode === 'image' &&
    phase === 'complete' &&
    Boolean(imageBatchResult && imageBundleUrls);

  return (
    <section
      id={`panel-compress-${mode}`}
      aria-label={meta.heading}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <a
          href={meta.backHref}
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; {meta.backLabel}
        </a>
        <div className="tool-page-title-row">
          <div
            className={`tool-icon-frame tool-page-icon-frame tool-icon-frame--${meta.tintKey}`}
          >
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
        multiple={mode === 'image'}
        accept={meta.accept}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleLoadFiles(e.target.files, mode === 'image' && inputs.length > 0);
          }
          e.target.value = '';
        }}
      />

      {phase === 'processing' && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={meta.loaderTitle}
            subtitle={progress.message}
            percent={progress.percent}
            steps={loaderSteps}
            onCancel={handleCancel}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {hasPdfResult && pdfResultMeta && pdfArtifact && pdfDownloadUrl && (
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
                aria-label="Kembali ke pengaturan kompresi"
                title="Kembali ke pengaturan"
                onClick={() => setPhase('ready')}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">
                {pdfResultMeta.stats.alreadyOptimal
                  ? 'Sudah Optimal'
                  : `Hemat ${pdfResultMeta.stats.savedPercent}%`}
              </span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">PDF terkompresi siap diunduh</h2>
              <p className="workflow-result-summary">
                <strong>{pdfArtifact.fileName}</strong> ({pdfArtifact.pageCount} halaman)
              </p>

              <div
                className="state-panel"
                style={{ width: '100%', textAlign: 'left', marginTop: '0.5rem' }}
              >
                <div className="state-heading-row">
                  <span className="control-label">Perbandingan Ukuran Berkas</span>
                  <strong>{renderSavingsSummary(pdfResultMeta.stats)}</strong>
                </div>
                <p className="control-help" style={{ marginTop: '0.35rem' }}>
                  Sebelum: <strong>{formatBytes(pdfResultMeta.stats.originalBytes)}</strong>{' '}
                  &rarr; Sesudah:{' '}
                  <strong>{formatBytes(pdfResultMeta.stats.compressedBytes)}</strong>
                  {pdfResultMeta.usedEngineMode === 'raster'
                    ? ` | ${pdfDpi} DPI | JPEG ${pdfQualityPct}%${pdfGrayscale ? ' | Grayscale' : ''}`
                    : ' | Optimasi Struktur (teks tetap bisa dipilih)'}
                </p>
                {pdfResultMeta.stats.alreadyOptimal && (
                  <p className="control-help" style={{ marginTop: '0.35rem' }}>
                    {pdfResultMeta.usedEngineMode === 'structure'
                      ? 'Struktur PDF sumber sudah ringkas. Coba mode "Kompresi Gambar & DPI" atau preset Direkomendasikan / Ekstrem untuk pengurangan ukuran lebih besar.'
                      : 'Ukuran berkas sudah mendekati batas optimal untuk pengaturan DPI dan kualitas ini. Coba turunkan DPI atau kualitas JPEG.'}
                  </p>
                )}
              </div>

              <div className="workflow-result-actions">
                <a
                  href={pdfDownloadUrl}
                  download={pdfArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  Unduh {pdfArtifact.fileName}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  Kompres PDF Lain
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  Kembali ke {meta.backLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {hasImageResult && imageBatchResult && imageBundleUrls && (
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
                aria-label="Kembali ke pengaturan kompresi gambar"
                title="Kembali ke pengaturan"
                onClick={() => setPhase('ready')}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">
                {imageBatchResult.totalStats.alreadyOptimal
                  ? 'Sudah Optimal'
                  : `Hemat ${imageBatchResult.totalStats.savedPercent}%`}
              </span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                {imageBatchResult.items.length === 1
                  ? 'Gambar terkompresi siap diunduh'
                  : `${imageBatchResult.items.length} gambar terkompresi siap diunduh`}
              </h2>
              <p className="workflow-result-summary">
                <strong>{imageBatchResult.primaryArtifact.fileName}</strong> (
                {formatBytes(imageBatchResult.primaryArtifact.sizeBytes)})
              </p>

              <div
                className="state-panel"
                style={{ width: '100%', textAlign: 'left', marginTop: '0.5rem' }}
              >
                <div className="state-heading-row">
                  <span className="control-label">Total Penghematan</span>
                  <strong>{renderSavingsSummary(imageBatchResult.totalStats)}</strong>
                </div>
                <p className="control-help" style={{ marginTop: '0.35rem' }}>
                  Sebelum:{' '}
                  <strong>
                    {formatBytes(imageBatchResult.totalStats.originalBytes)}
                  </strong>{' '}
                  &rarr; Sesudah:{' '}
                  <strong>
                    {formatBytes(imageBatchResult.totalStats.compressedBytes)}
                  </strong>{' '}
                  | Metadata EXIF dihapus otomatis
                </p>
              </div>

              <div className="workflow-result-actions">
                <a
                  href={imageBundleUrls.primary}
                  download={imageBatchResult.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  Unduh {imageBatchResult.primaryArtifact.fileName}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  Kompres Gambar Lain
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  Kembali ke {meta.backLabel}
                </button>
              </div>
            </div>

            <div className="result-list">
              {imageBatchResult.items.map((item, idx) => (
                <div key={item.artifact.fileName} className="result-row">
                  <div className="result-row-info">
                    <span className="result-row-name">
                      {item.artifact.fileName}
                    </span>
                    <span className="result-row-meta">
                      {formatBytes(item.stats.originalBytes)} &rarr;{' '}
                      {formatBytes(item.stats.compressedBytes)} (
                      {item.stats.alreadyOptimal
                        ? 'optimal'
                        : `-${item.stats.savedPercent}%`}
                      ) | {item.width}x{item.height} px
                    </span>
                  </div>
                  <a
                    href={imageBundleUrls.individuals[idx]}
                    download={item.artifact.fileName}
                    className="btn-secondary download-link"
                  >
                    Unduh
                  </a>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {isUploadStage && (
        <div className="workflow-upload-stage surface-pane">
          <div className="workflow-upload-head">
            <div className="workflow-upload-pill">
              <ToolIcon id={meta.iconId} className="workflow-upload-icon" />
              <span>{meta.heading}</span>
              <span className="workflow-upload-ext">{meta.extBadge}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={meta.stageTag}
            title={
              mode === 'pdf'
                ? 'Belum ada berkas PDF dimuat'
                : 'Belum ada berkas gambar dimuat'
            }
            metaLeft="Siap"
            metaRight={mode === 'pdf' ? `${pdfDpi} DPI` : imgFormat.toUpperCase()}
            captionLeft="Tarik berkas ke panggung atau pilih dari perangkat"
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
                void handleLoadFiles(e.dataTransfer.files);
              }
            }}
          />

          {phase === 'loading' ? (
            <GeneralLoader
              variant="panel"
              title="Memuat Berkas"
              subtitle="Membaca data biner dan menyiapkan ruang kompresi lokal..."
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
                <span className="dropzone-title">{meta.dropTitle}</span>
                <span className="dropzone-hint">{meta.dropHint}</span>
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
                  onClick={() => void handleLoadSample()}
                >
                  {meta.sampleLabel}
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              className="state-panel state-panel--error"
              role="alert"
              aria-live="assertive"
            >
              <p className="control-help">{errorMessage}</p>
            </div>
          )}
        </div>
      )}

      {isConfigureStage && (
        <div className="workspace-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode={inputs.length > 1 ? 'fan' : 'stack'}
              formatTag={meta.stageTag}
              title={
                inputs.length === 1
                  ? inputs[0].name
                  : `${inputs.length} gambar siap dikompresi`
              }
              metaLeft={formatBytes(totalInputBytes)}
              metaRight={
                mode === 'pdf'
                  ? pdfEngineMode === 'structure'
                    ? 'Struktur'
                    : `${pdfDpi} DPI`
                  : imgFormat === 'original'
                    ? 'Asli'
                    : imgFormat.toUpperCase()
              }
              captionLeft="Tarik berkas lain untuk mengganti atau menambah masukan"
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
                  void handleLoadFiles(e.dataTransfer.files, mode === 'image');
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
                  {mode === 'image' ? 'Tambah Gambar' : 'Ganti PDF'}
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

            {mode === 'image' && inputs.length > 0 && (
              <div className="result-list" style={{ marginTop: '0.75rem' }}>
                {inputs.map((item) => (
                  <div key={item.id} className="result-row">
                    <div className="result-row-info">
                      <span className="result-row-name">{item.name}</span>
                      <span className="result-row-meta">
                        {formatBytes(item.sizeBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-label={`Hapus ${item.name}`}
                      onClick={() => handleRemoveInput(item.id)}
                    >
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            )}

            {phase === 'error' && errorMessage && (
              <div
                className="state-panel state-panel--error"
                role="alert"
                aria-live="assertive"
              >
                <div className="state-heading-row">
                  <h3 className="state-title">Kompresi Gagal</h3>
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

          <aside
            className="surface-pane controls-pane"
            aria-label="Pengaturan kompresi"
          >
            {mode === 'pdf' ? (
              <>
                <div className="control-group">
                  <span className="control-label">Preset Kompresi PDF</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label="Preset kompresi PDF"
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'low'}
                      onClick={() => applyPdfPreset('low')}
                    >
                      Ringan
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'recommended'}
                      onClick={() => applyPdfPreset('recommended')}
                    >
                      Rekomendasi
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'extreme'}
                      onClick={() => applyPdfPreset('extreme')}
                    >
                      Ekstrem
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'custom'}
                      onClick={() => setPdfPreset('custom')}
                    >
                      Kustom
                    </button>
                  </div>
                  <p className="control-help">
                    {pdfPreset === 'low' &&
                      'Optimasi struktur tanpa mengubah teks menjadi gambar. Kualitas maksimal.'}
                    {pdfPreset === 'recommended' &&
                      'Seimbang antara ketajaman bacaan (150 DPI, 78% JPEG) dan penghematan ukuran.'}
                    {pdfPreset === 'extreme' &&
                      'Ukuran sekecil mungkin (96 DPI, 52% JPEG) untuk lampiran email atau unggah cepat.'}
                    {pdfPreset === 'custom' &&
                      'Kendali penuh atas mode mesin, resolusi DPI, kualitas JPEG, grayscale, dan metadata.'}
                  </p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">Mode Mesin Kompresi</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label="Mode mesin kompresi PDF"
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfEngineMode === 'structure'}
                      onClick={() => {
                        setPdfEngineMode('structure');
                        setPdfPreset('custom');
                      }}
                    >
                      Optimasi Struktur
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfEngineMode === 'raster'}
                      onClick={() => {
                        setPdfEngineMode('raster');
                        setPdfPreset('custom');
                      }}
                    >
                      Kompresi Gambar &amp; DPI
                    </button>
                  </div>
                  <p className="control-help">
                    {pdfEngineMode === 'structure'
                      ? 'Optimasi Struktur (Teks tetap bisa dipilih): memadatkan aliran objek PDF dan menghapus metadata tanpa rasterisasi.'
                      : 'Kompresi Gambar & DPI (Hemat Maksimal): merender ulang halaman pada DPI pilihan dan menyandikan ulang JPEG.'}
                  </p>
                </div>

                {pdfEngineMode === 'raster' && (
                  <>
                    <hr className="control-divider" />

                    <div className="control-group">
                      <span className="control-label">Resolusi Halaman (DPI)</span>
                      <div
                        className="segmented"
                        role="group"
                        aria-label="Pilihan DPI kompresi PDF"
                      >
                        {PDF_DPI_OPTIONS.map((dpiVal) => (
                          <button
                            key={dpiVal}
                            type="button"
                            className="segmented-btn"
                            aria-pressed={pdfDpi === dpiVal}
                            onClick={() => {
                              setPdfDpi(dpiVal);
                              setPdfPreset('custom');
                            }}
                          >
                            {dpiVal}
                          </button>
                        ))}
                      </div>
                    </div>

                    <hr className="control-divider" />

                    <div className="control-group">
                      <label htmlFor="pdf-jpeg-quality" className="control-label">
                        Kualitas JPEG: {pdfQualityPct}%
                      </label>
                      <input
                        id="pdf-jpeg-quality"
                        type="range"
                        min={30}
                        max={95}
                        step={1}
                        value={pdfQualityPct}
                        onChange={(e) => {
                          setPdfQualityPct(Number(e.target.value));
                          setPdfPreset('custom');
                        }}
                        style={{ width: '100%', accentColor: 'var(--accent-vermilion)' }}
                      />
                      <p className="control-help">
                        Rentang 30% (paling ringan) hingga 95% (detail sangat tajam).
                      </p>
                    </div>

                    <hr className="control-divider" />

                    <div className="control-group">
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.55rem',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={pdfGrayscale}
                          onChange={(e) => {
                            setPdfGrayscale(e.target.checked);
                            setPdfPreset('custom');
                          }}
                        />
                        <span>Konversi ke Grayscale (Hitam Putih)</span>
                      </label>
                    </div>
                  </>
                )}

                <hr className="control-divider" />

                <div className="control-group">
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.55rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={pdfStripMetadata}
                      onChange={(e) => {
                        setPdfStripMetadata(e.target.checked);
                        setPdfPreset('custom');
                      }}
                    />
                    <span>Hapus Metadata PDF (Judul, Penulis, Produser)</span>
                  </label>
                </div>
              </>
            ) : (
              <>
                <div className="control-group">
                  <span className="control-label">Format Keluaran</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label="Format keluaran gambar"
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'original'}
                      onClick={() => setImgFormat('original')}
                    >
                      Asli
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'webp'}
                      onClick={() => setImgFormat('webp')}
                    >
                      WebP
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'jpg'}
                      onClick={() => setImgFormat('jpg')}
                    >
                      JPG
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'png'}
                      onClick={() => setImgFormat('png')}
                    >
                      PNG
                    </button>
                  </div>
                  <p className="control-help">
                    {imgFormat === 'original' &&
                      'Pertahankan format asli setiap berkas gambar.'}
                    {imgFormat === 'webp' &&
                      'WebP (Paling Ringan): ukuran terkecil untuk web dengan ketajaman modern.'}
                    {imgFormat === 'jpg' &&
                      'JPG (Kompatibel Luas): ideal untuk foto dan berbagi lintas perangkat.'}
                    {imgFormat === 'png' &&
                      'PNG (Lossless): tanpa kehilangan detail kompresi, mendukung transparansi.'}
                  </p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label htmlFor="img-quality-slider" className="control-label">
                    Kualitas Kompresi: {imgQualityPct}%
                  </label>
                  <input
                    id="img-quality-slider"
                    type="range"
                    min={10}
                    max={100}
                    step={1}
                    disabled={imgFormat === 'png'}
                    value={imgQualityPct}
                    onChange={(e) => setImgQualityPct(Number(e.target.value))}
                    style={{ width: '100%', accentColor: 'var(--accent-vermilion)' }}
                  />
                  <p className="control-help">
                    {imgFormat === 'png'
                      ? 'PNG menggunakan kompresi lossless; slider kualitas aktif untuk WebP dan JPG.'
                      : 'Aktif untuk keluaran WebP dan JPG (10% paling ringan hingga 100% tertinggi).'}
                  </p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">Ubah Ukuran (Resize)</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label="Preset ubah ukuran gambar"
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === 'original'}
                      onClick={() => setImgResizePreset('original')}
                    >
                      Asli
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === '1920'}
                      onClick={() => setImgResizePreset('1920')}
                    >
                      1920px
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === '1280'}
                      onClick={() => setImgResizePreset('1280')}
                    >
                      1280px
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === '800'}
                      onClick={() => setImgResizePreset('800')}
                    >
                      800px
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === 'custom'}
                      onClick={() => setImgResizePreset('custom')}
                    >
                      Kustom
                    </button>
                  </div>
                  <p className="control-help">
                    {imgResizePreset === 'original' &&
                      'Pertahankan dimensi piksel asli gambar.'}
                    {imgResizePreset === '1920' &&
                      'Maks 1920px (Full HD) pada sisi terpanjang tanpa memperbesar gambar kecil.'}
                    {imgResizePreset === '1280' &&
                      'Maks 1280px (HD) untuk presentasi dan dokumen digital.'}
                    {imgResizePreset === '800' &&
                      'Maks 800px (Web) untuk unggahan cepat dan ukuran ekstra kecil.'}
                    {imgResizePreset === 'custom' &&
                      'Tentukan lebar dan tinggi target dalam piksel.'}
                  </p>

                  {imgResizePreset === 'custom' && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '0.6rem',
                        marginTop: '0.5rem',
                      }}
                    >
                      <div>
                        <label htmlFor="img-custom-w" className="control-label">
                          Lebar (px)
                        </label>
                        <input
                          id="img-custom-w"
                          type="number"
                          min={1}
                          max={12000}
                          className="text-input"
                          value={imgCustomWidth}
                          onChange={(e) => setImgCustomWidth(e.target.value)}
                        />
                      </div>
                      <div>
                        <label htmlFor="img-custom-h" className="control-label">
                          Tinggi (px)
                        </label>
                        <input
                          id="img-custom-h"
                          type="number"
                          min={1}
                          max={12000}
                          className="text-input"
                          value={imgCustomHeight}
                          onChange={(e) => setImgCustomHeight(e.target.value)}
                        />
                      </div>
                      <label
                        style={{
                          gridColumn: '1 / -1',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={imgLockAspect}
                          onChange={(e) => setImgLockAspect(e.target.checked)}
                        />
                        <span>Kunci rasio aspek proporsional</span>
                      </label>
                    </div>
                  )}
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.55rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={imgGrayscale}
                      onChange={(e) => setImgGrayscale(e.target.checked)}
                    />
                    <span>Konversi ke Grayscale</span>
                  </label>
                  <p className="control-help">
                    Metadata EXIF (lokasi GPS, kamera, waktu) dihapus otomatis saat gambar dirender ulang.
                  </p>
                </div>
              </>
            )}

            <hr className="control-divider" />

            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              disabled={inputs.length === 0}
              onClick={() => void handleExecuteCompression()}
            >
              {mode === 'pdf'
                ? 'Kompres PDF Sekarang'
                : inputs.length > 1
                  ? `Kompres ${inputs.length} Gambar Sekarang`
                  : 'Kompres Gambar Sekarang'}
            </button>
          </aside>
        </div>
      )}
    </section>
  );
};
