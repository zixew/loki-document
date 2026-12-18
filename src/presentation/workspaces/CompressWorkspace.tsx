import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PDF_COMPRESSION_PRESETS,
  type CompressionStats,
  type ImageBatchCompressionResult,
  type ImageCompressionFormat,
  type ImageCompressionOptions,
  type ImageResizePreset,
  type OfficeCompressionOptions,
  type OfficeCompressionResult,
  type OfficeMaxImageWidth,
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
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import type { CategoryRoutePath, CompressMode, RoutePath } from '../routing/routes';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface CompressWorkspaceProps {
  mode: CompressMode;
  motionPaused: boolean;
  onBackCategory: () => void;
  onNavigate?: (path: RoutePath) => void;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PDF_DPI_OPTIONS: readonly PdfCompressionDpi[] = [72, 96, 120, 150, 200, 300];
const OFFICE_WIDTH_OPTIONS: readonly OfficeMaxImageWidth[] = [
  'original',
  '2000',
  '1600',
  '1200',
  '800',
];

const PIPELINE_STEPS: Array<{ id: ConversionStage; num: string }> = [
  { id: 'reading', num: '01' },
  { id: 'transforming', num: '02' },
  { id: 'exporting', num: '03' },
];

const TECH_LABELS = {
  dpi: 'DPI',
  jpeg: 'JPEG',
  grayscale: 'Grayscale',
  px: 'px',
  webp: 'WebP',
  jpg: 'JPG',
  png: 'PNG',
  resize1920: '1920px',
  resize1280: '1280px',
  resize800: '800px',
} as const;

const SAMPLE_IMAGE_CAPTION = {
  title: 'LokiDocument Sample Studio Photo',
  detail: '1600 x 1000 px PNG',
} as const;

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
      ctx.fillText(SAMPLE_IMAGE_CAPTION.title, 88, 160);
      ctx.font = '28px sans-serif';
      ctx.fillText(SAMPLE_IMAGE_CAPTION.detail, 88, 220);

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

function isSupportedFile(file: File, mode: CompressMode): boolean {
  const ext = getFileExtension(file.name);
  if (mode === 'pdf') {
    return ext === 'pdf' || file.type === 'application/pdf';
  }
  if (mode === 'image') {
    return IMAGE_EXTS.has(ext) || IMAGE_MIMES.has(file.type);
  }
  if (mode === 'word') {
    return ext === 'docx' || file.type === DOCX_MIME;
  }
  return ext === 'xlsx' || file.type === XLSX_MIME;
}

interface ModeMeta {
  iconId: ToolIconId;
  tintKey: 'pdf' | 'webp' | 'word' | 'excel';
  backHref: CategoryRoutePath;
  extBadge: string;
  accept: string;
}

const MODE_META: Record<CompressMode, ModeMeta> = {
  pdf: {
    iconId: 'compress-pdf',
    tintKey: 'pdf',
    backHref: '/kategori/pdf',
    extBadge: '.pdf',
    accept: '.pdf,application/pdf',
  },
  image: {
    iconId: 'compress-image',
    tintKey: 'webp',
    backHref: '/kategori/gambar',
    extBadge: '.png / .jpg / .webp',
    accept: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
  },
  word: {
    iconId: 'compress-word',
    tintKey: 'word',
    backHref: '/kategori/word',
    extBadge: '.docx',
    accept: `.docx,${DOCX_MIME}`,
  },
  excel: {
    iconId: 'compress-excel',
    tintKey: 'excel',
    backHref: '/kategori/excel',
    extBadge: '.xlsx',
    accept: `.xlsx,${XLSX_MIME}`,
  },
};

export const CompressWorkspace: React.FC<CompressWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tcc = t.compress.common;
  const tts = t.compress.targetSize;
  const toc = t.officeCompress;

  const isOfficeMode = mode === 'word' || mode === 'excel';

  const modeCopy = useMemo(() => {
    if (mode === 'pdf') {
      return {
        backLabel: t.compress.pdf.backLabel,
        heading: t.compress.pdf.heading,
        subtitle: t.compress.pdf.subtitle,
        stageTag: t.compress.pdf.stageTag,
        dropTitle: t.compress.pdf.dropTitle,
        dropHint: t.compress.pdf.dropHint,
        sampleLabel: t.compress.pdf.sampleLabel,
        loaderTitle: t.compress.pdf.loaderTitle,
        noFileLoaded: t.compress.pdf.noFileLoaded,
        unsupportedError: t.compress.pdf.unsupportedError,
      };
    }
    if (mode === 'image') {
      return {
        backLabel: t.compress.image.backLabel,
        heading: t.compress.image.heading,
        subtitle: t.compress.image.subtitle,
        stageTag: t.compress.image.stageTag,
        dropTitle: t.compress.image.dropTitle,
        dropHint: t.compress.image.dropHint,
        sampleLabel: t.compress.image.sampleLabel,
        loaderTitle: t.compress.image.loaderTitle,
        noFileLoaded: t.compress.image.noFileLoaded,
        unsupportedError: t.compress.image.unsupportedError,
      };
    }
    if (mode === 'word') {
      return {
        backLabel: toc.backToWordLabel,
        heading: toc.wordHeading,
        subtitle: toc.wordSubtitle,
        stageTag: toc.wordStageTag,
        dropTitle: toc.wordDropTitle,
        dropHint: toc.wordDropHint,
        sampleLabel: t.common.createSampleWord,
        loaderTitle: toc.loaderTitle,
        noFileLoaded: t.convert.noFileLoaded,
        unsupportedError: toc.wordUnsupportedError,
      };
    }
    return {
      backLabel: toc.backToExcelLabel,
      heading: toc.excelHeading,
      subtitle: toc.excelSubtitle,
      stageTag: toc.excelStageTag,
      dropTitle: toc.excelDropTitle,
      dropHint: toc.excelDropHint,
      sampleLabel: t.common.createSampleExcel,
      loaderTitle: toc.loaderTitle,
      noFileLoaded: t.convert.noFileLoaded,
      unsupportedError: toc.excelUnsupportedError,
    };
  }, [mode, t, toc]);

  const meta = { ...MODE_META[mode], ...modeCopy };

  const renderSavingsSummary = (stats: CompressionStats): string =>
    stats.alreadyOptimal
      ? tcc.alreadyOptimalSummary
      : fmt(tcc.savedSummary, {
          bytes: formatBytes(stats.savedBytes),
          percent: stats.savedPercent,
        });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const [inputs, setInputs] = useState<DocumentInput[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [phase, setPhase] = useState<
    'empty' | 'loading' | 'ready' | 'processing' | 'complete' | 'error'
  >('empty');
  const [errorMessage, setErrorMessage] = useState('');
  const [purgedNotice, setPurgedNotice] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: 'reading',
    percent: 0,
    message: '',
  });

  // Target file size controls (all 4 modes)
  const [targetEnabled, setTargetEnabled] = useState<boolean>(false);
  const [targetValue, setTargetValue] = useState<string>('500');
  const [targetUnit, setTargetUnit] = useState<'kb' | 'mb'>('kb');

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

  // Office (Word / Excel) compression controls
  const [officeQualityPct, setOfficeQualityPct] = useState<number>(78);
  const [officeMaxWidth, setOfficeMaxWidth] =
    useState<OfficeMaxImageWidth>('1600');
  const [officeStripMetadata, setOfficeStripMetadata] = useState<boolean>(true);
  const [officeRemoveThumbnail, setOfficeRemoveThumbnail] =
    useState<boolean>(true);
  const [officeResultMeta, setOfficeResultMeta] =
    useState<OfficeCompressionResult | null>(null);

  const {
    artifact: singleArtifact,
    url: singleDownloadUrl,
    setArtifact: setSingleArtifact,
    clear: clearSingleArtifact,
  } = useArtifactUrl();

  const {
    result: imageBatchResult,
    urls: imageBundleUrls,
    setBundle: setImageBundle,
    clear: clearImageBundle,
  } = useArtifactBundleUrls<ImageBatchCompressionResult>();

  const clearOutputs = useCallback(() => {
    clearSingleArtifact();
    clearImageBundle();
    setPdfResultMeta(null);
    setOfficeResultMeta(null);
  }, [clearSingleArtifact, clearImageBundle]);

  const handlePurge = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearOutputs();
    setInputs([]);
    setErrorMessage('');
    setPhase('empty');
  }, [clearOutputs]);

  const { purgeNow } = usePurgeableSession(handlePurge);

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
      label: t.compress.steps[step.id as keyof typeof t.compress.steps],
      state:
        idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending',
    }));
  }, [progress.stage, t]);

  const resolvedTargetSizeKb = useMemo(() => {
    if (!targetEnabled) {
      return undefined;
    }
    const parsed = Number.parseFloat(targetValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return undefined;
    }
    return targetUnit === 'mb' ? Math.round(parsed * 1024) : Math.round(parsed);
  }, [targetEnabled, targetUnit, targetValue]);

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

  const handlePrivacyNavigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path as RoutePath);
    }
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

    setPurgedNotice(false);
    const unsupported = rawFiles.filter((file) => !isSupportedFile(file, mode));
    if (unsupported.length > 0) {
      setErrorMessage(
        fmt(modeCopy.unsupportedError, {
          names: unsupported.map((f) => f.name).join(', '),
        })
      );
      if (inputs.length === 0) {
        setPhase('empty');
      } else {
        setPhase('error');
      }
      return;
    }

    const selected = mode === 'image' ? rawFiles : [rawFiles[0]];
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
        err instanceof DomainError ? err.message : t.common.readFileFailed
      );
      setPhase(inputs.length > 0 ? 'error' : 'empty');
    }
  };

  const handleLoadSample = async () => {
    setPurgedNotice(false);
    setErrorMessage('');
    clearOutputs();
    setPhase('loading');

    try {
      let sample: DocumentInput;
      if (mode === 'pdf') {
        sample = await container.createSamplePdfUseCase.execute();
      } else if (mode === 'image') {
        sample = await createSampleImageInput();
      } else if (mode === 'word') {
        sample = await container.wordToolsUseCase.createSampleDocx();
      } else {
        sample = await container.excelToolsUseCase.createSampleXlsx();
      }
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
        err instanceof Error ? err.message : t.common.createSampleFailed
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
    setPurgedNotice(false);
    handlePurge();
  };

  const handleDeleteDataNow = () => {
    purgeNow();
    setPurgedNotice(true);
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

    setPurgedNotice(false);
    setErrorMessage('');
    clearOutputs();
    setPhase('processing');
    setProgress({
      stage: 'reading',
      percent: 5,
      message: tcc.preparingMessage,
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
          targetSizeKb: resolvedTargetSizeKb,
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
        setSingleArtifact(res.artifact);
        setInputs([]);
        setPhase('complete');
      } else if (mode === 'image') {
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
          targetSizeKb: resolvedTargetSizeKb,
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
        setInputs([]);
        setPhase('complete');
      } else {
        const options: OfficeCompressionOptions = {
          imageQuality: officeQualityPct,
          maxImageWidth: officeMaxWidth,
          stripMetadata: officeStripMetadata,
          removeThumbnail: officeRemoveThumbnail,
          targetSizeKb: resolvedTargetSizeKb,
        };
        const res =
          mode === 'word'
            ? await container.compressFilesUseCase.compressDocx(
                inputs[0],
                options,
                (evt) => {
                  if (isMountedRef.current && !controller.signal.aborted) {
                    setProgress(evt);
                  }
                },
                controller.signal
              )
            : await container.compressFilesUseCase.compressXlsx(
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
        setOfficeResultMeta(res);
        setSingleArtifact(res.artifact);
        setInputs([]);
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
        err instanceof DomainError ? err.message : tcc.compressFailed
      );
      setPhase('error');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const renderTargetFeedback = (stats: CompressionStats) => {
    if (stats.targetSizeBytes === undefined) {
      return null;
    }
    if (stats.targetSizeMet) {
      return (
        <span className="target-size-badge target-size-badge--met">
          {tts.metBadge}
        </span>
      );
    }
    return <p className="control-help target-size-note">{tts.bestEffortNote}</p>;
  };

  const renderTargetSizeControl = () => (
    <div className="control-group target-size-box">
      <span className="control-label">{tts.label}</span>
      <label className="target-size-toggle">
        <input
          type="checkbox"
          checked={targetEnabled}
          onChange={(e) => setTargetEnabled(e.target.checked)}
        />
        <span>{tts.toggle}</span>
      </label>

      {targetEnabled && (
        <div className="target-size-input-row">
          <input
            type="number"
            min={1}
            step="any"
            className="text-input target-size-number"
            placeholder={tts.placeholder}
            aria-label={tts.label}
            value={targetValue}
            onChange={(e) => setTargetValue(e.target.value)}
          />
          <div className="segmented target-size-units" role="group" aria-label={tts.label}>
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={targetUnit === 'kb'}
              onClick={() => setTargetUnit('kb')}
            >
              {tts.unitKb}
            </button>
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={targetUnit === 'mb'}
              onClick={() => setTargetUnit('mb')}
            >
              {tts.unitMb}
            </button>
          </div>
        </div>
      )}
      <p className="control-help">{tts.hint}</p>
    </div>
  );

  const isUploadStage = phase === 'empty' || phase === 'loading';
  const isConfigureStage = phase === 'ready' || phase === 'error';
  const hasPdfResult =
    mode === 'pdf' &&
    phase === 'complete' &&
    Boolean(pdfResultMeta && singleArtifact && singleDownloadUrl);
  const hasImageResult =
    mode === 'image' &&
    phase === 'complete' &&
    Boolean(imageBatchResult && imageBundleUrls);
  const hasOfficeResult =
    isOfficeMode &&
    phase === 'complete' &&
    Boolean(officeResultMeta && singleArtifact && singleDownloadUrl);

  const stageMetaRight =
    mode === 'pdf'
      ? pdfEngineMode === 'structure'
        ? t.compress.pdf.stageModeStructure
        : `${pdfDpi} ${TECH_LABELS.dpi}`
      : mode === 'image'
        ? imgFormat === 'original'
          ? t.compress.image.formatOriginal
          : imgFormat.toUpperCase()
        : `${officeQualityPct}%`;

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

      {hasPdfResult && pdfResultMeta && singleArtifact && singleDownloadUrl && (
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
                aria-label={tcc.backToPdfSettingsAria}
                title={t.common.backToSettings}
                onClick={handleReset}
              >
                &larr;
              </button>
              <div className="workflow-result-badges">
                {pdfResultMeta.stats.targetSizeMet && (
                  <span className="target-size-badge target-size-badge--met">
                    {tts.metBadge}
                  </span>
                )}
                <span className="workflow-result-badge">
                  {pdfResultMeta.stats.alreadyOptimal
                    ? tcc.alreadyOptimalBadge
                    : fmt(tcc.savedBadge, { percent: pdfResultMeta.stats.savedPercent })}
                </span>
              </div>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">{t.compress.pdf.readyTitle}</h2>
              <p className="workflow-result-summary">
                <strong>{singleArtifact.fileName}</strong> ({singleArtifact.pageCount}{' '}
                {t.common.pages})
              </p>

              <div className="state-panel compress-result-panel">
                <div className="state-heading-row">
                  <span className="control-label">{tcc.sizeComparisonLabel}</span>
                  <strong>{renderSavingsSummary(pdfResultMeta.stats)}</strong>
                </div>
                <p className="control-help">
                  {tcc.beforeLabel}{' '}
                  <strong>{formatBytes(pdfResultMeta.stats.originalBytes)}</strong> &rarr;{' '}
                  {tcc.afterLabel}{' '}
                  <strong>{formatBytes(pdfResultMeta.stats.compressedBytes)}</strong>
                  {pdfResultMeta.usedEngineMode === 'raster'
                    ? ` | ${pdfDpi} ${TECH_LABELS.dpi} | ${TECH_LABELS.jpeg} ${pdfQualityPct}%${pdfGrayscale ? ` | ${TECH_LABELS.grayscale}` : ''}`
                    : ` | ${t.compress.pdf.structureSummary}`}
                </p>
                {pdfResultMeta.stats.targetSizeBytes !== undefined &&
                  !pdfResultMeta.stats.targetSizeMet &&
                  renderTargetFeedback(pdfResultMeta.stats)}
                {pdfResultMeta.stats.alreadyOptimal && (
                  <p className="control-help">
                    {pdfResultMeta.usedEngineMode === 'structure'
                      ? t.compress.pdf.optimalStructureHint
                      : t.compress.pdf.optimalRasterHint}
                  </p>
                )}
              </div>

              <PrivacyNotice
                variant="done"
                onNavigate={handlePrivacyNavigate}
                className="workflow-privacy-notice"
              />

              <div className="workflow-result-actions">
                <a
                  href={singleDownloadUrl}
                  download={singleArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: singleArtifact.fileName })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  {t.compress.pdf.compressAnother}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleDeleteDataNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  {fmt(t.common.backToCategory, { category: meta.backLabel })}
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
                aria-label={tcc.backToImageSettingsAria}
                title={t.common.backToSettings}
                onClick={handleReset}
              >
                &larr;
              </button>
              <div className="workflow-result-badges">
                {imageBatchResult.totalStats.targetSizeMet && (
                  <span className="target-size-badge target-size-badge--met">
                    {tts.metBadge}
                  </span>
                )}
                <span className="workflow-result-badge">
                  {imageBatchResult.totalStats.alreadyOptimal
                    ? tcc.alreadyOptimalBadge
                    : fmt(tcc.savedBadge, {
                        percent: imageBatchResult.totalStats.savedPercent,
                      })}
                </span>
              </div>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                {imageBatchResult.items.length === 1
                  ? t.compress.image.readyTitleSingle
                  : fmt(t.compress.image.readyTitlePlural, {
                      count: imageBatchResult.items.length,
                    })}
              </h2>
              <p className="workflow-result-summary">
                <strong>{imageBatchResult.primaryArtifact.fileName}</strong> (
                {formatBytes(imageBatchResult.primaryArtifact.sizeBytes)})
              </p>

              <div className="state-panel compress-result-panel">
                <div className="state-heading-row">
                  <span className="control-label">{tcc.totalSavingsLabel}</span>
                  <strong>{renderSavingsSummary(imageBatchResult.totalStats)}</strong>
                </div>
                <p className="control-help">
                  {tcc.beforeLabel}{' '}
                  <strong>
                    {formatBytes(imageBatchResult.totalStats.originalBytes)}
                  </strong>{' '}
                  &rarr; {tcc.afterLabel}{' '}
                  <strong>
                    {formatBytes(imageBatchResult.totalStats.compressedBytes)}
                  </strong>{' '}
                  | {t.compress.image.exifRemovedNote}
                </p>
                {imageBatchResult.totalStats.targetSizeBytes !== undefined &&
                  !imageBatchResult.totalStats.targetSizeMet &&
                  renderTargetFeedback(imageBatchResult.totalStats)}
              </div>

              <PrivacyNotice
                variant="done"
                onNavigate={handlePrivacyNavigate}
                className="workflow-privacy-notice"
              />

              <div className="workflow-result-actions">
                <a
                  href={imageBundleUrls.primary}
                  download={imageBatchResult.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, {
                    name: imageBatchResult.primaryArtifact.fileName,
                  })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  {t.compress.image.compressAnother}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleDeleteDataNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  {fmt(t.common.backToCategory, { category: meta.backLabel })}
                </button>
              </div>
            </div>

            <div className="result-list">
              {imageBatchResult.items.map((item, idx) => (
                <div key={item.artifact.fileName} className="result-row">
                  <div className="result-row-info">
                    <span className="result-row-name">{item.artifact.fileName}</span>
                    <span className="result-row-meta">
                      {formatBytes(item.stats.originalBytes)} &rarr;{' '}
                      {formatBytes(item.stats.compressedBytes)} (
                      {item.stats.alreadyOptimal
                        ? t.compress.image.optimalShort
                        : `-${item.stats.savedPercent}%`}
                      ) | {item.width}x{item.height} {TECH_LABELS.px}
                    </span>
                  </div>
                  <a
                    href={imageBundleUrls.individuals[idx]}
                    download={item.artifact.fileName}
                    className="btn-secondary download-link"
                  >
                    {t.common.download}
                  </a>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {hasOfficeResult && officeResultMeta && singleArtifact && singleDownloadUrl && (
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
                aria-label={t.common.backToSettings}
                title={t.common.backToSettings}
                onClick={handleReset}
              >
                &larr;
              </button>
              <div className="workflow-result-badges">
                {officeResultMeta.stats.targetSizeMet && (
                  <span className="target-size-badge target-size-badge--met">
                    {tts.metBadge}
                  </span>
                )}
                <span className="workflow-result-badge">
                  {officeResultMeta.stats.alreadyOptimal
                    ? tcc.alreadyOptimalBadge
                    : fmt(tcc.savedBadge, {
                        percent: officeResultMeta.stats.savedPercent,
                      })}
                </span>
              </div>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                {mode === 'word' ? toc.wordReadyTitle : toc.excelReadyTitle}
              </h2>
              <p className="workflow-result-summary">
                <strong>{singleArtifact.fileName}</strong> (
                {formatBytes(singleArtifact.sizeBytes)})
              </p>

              <div className="state-panel compress-result-panel">
                <div className="state-heading-row">
                  <span className="control-label">{tcc.sizeComparisonLabel}</span>
                  <strong>{renderSavingsSummary(officeResultMeta.stats)}</strong>
                </div>
                <p className="control-help">
                  {tcc.beforeLabel}{' '}
                  <strong>{formatBytes(officeResultMeta.stats.originalBytes)}</strong>{' '}
                  &rarr; {tcc.afterLabel}{' '}
                  <strong>{formatBytes(officeResultMeta.stats.compressedBytes)}</strong>{' '}
                  |{' '}
                  {fmt(toc.embeddedImagesSummary, {
                    count: officeResultMeta.imagesRecompressed,
                  })}
                </p>
                {officeResultMeta.stats.targetSizeBytes !== undefined &&
                  !officeResultMeta.stats.targetSizeMet &&
                  renderTargetFeedback(officeResultMeta.stats)}
              </div>

              <PrivacyNotice
                variant="done"
                onNavigate={handlePrivacyNavigate}
                className="workflow-privacy-notice"
              />

              <div className="workflow-result-actions">
                <a
                  href={singleDownloadUrl}
                  download={singleArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: singleArtifact.fileName })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  {mode === 'word' ? toc.wordAnotherButton : toc.excelAnotherButton}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleDeleteDataNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onBackCategory}
                >
                  {fmt(t.common.backToCategory, { category: meta.backLabel })}
                </button>
              </div>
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
            title={modeCopy.noFileLoaded}
            metaLeft={t.common.ready}
            metaRight={stageMetaRight}
            captionLeft={t.common.dropOrPickFile}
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
                void handleLoadFiles(e.dataTransfer.files);
              }
            }}
          />

          {phase === 'loading' ? (
            <GeneralLoader
              variant="panel"
              title={tcc.loadingTitle}
              subtitle={tcc.loadingSubtitle}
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
                  {t.common.chooseFile}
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

          <PrivacyNotice
            variant="local"
            onNavigate={handlePrivacyNavigate}
            className="workflow-privacy-notice"
          />

          {purgedNotice && (
            <div className="state-panel" role="status" aria-live="polite">
              <p className="control-help">{t.privacy.dataClearedNotice}</p>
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
                  : fmt(t.compress.image.stageFilesReady, { count: inputs.length })
              }
              metaLeft={formatBytes(totalInputBytes)}
              metaRight={stageMetaRight}
              captionLeft={t.common.dropAnotherToReplaceOrAdd}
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
                  void handleLoadFiles(e.dataTransfer.files, mode === 'image');
                }
              }}
            />

            <div className="active-file-bar">
              <div className="active-file-meta">
                <span className="active-file-name">
                  {inputs.length === 1
                    ? inputs[0].name
                    : `${inputs[0].name} (${fmt(t.common.moreFiles, { count: inputs.length - 1 })})`}
                </span>
                <span className="active-file-specs">
                  {inputs.length} {t.common.files} | {formatBytes(totalInputBytes)}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {mode === 'image'
                    ? t.compress.image.addButton
                    : mode === 'pdf'
                      ? t.compress.pdf.replaceButton
                      : t.common.replaceFile}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleDeleteDataNow}
                >
                  {t.privacy.deleteDataNow}
                </button>
              </div>
            </div>

            {mode === 'image' && inputs.length > 0 && (
              <div className="result-list">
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
                      aria-label={fmt(t.common.removeItemAria, { name: item.name })}
                      onClick={() => handleRemoveInput(item.id)}
                    >
                      {t.common.remove}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <PrivacyNotice
              variant="local"
              onNavigate={handlePrivacyNavigate}
              className="workflow-privacy-notice"
            />

            {phase === 'error' && errorMessage && (
              <div
                className="state-panel state-panel--error"
                role="alert"
                aria-live="assertive"
              >
                <div className="state-heading-row">
                  <h3 className="state-title">{tcc.compressFailed}</h3>
                </div>
                <p className="control-help">{errorMessage}</p>
                <div className="state-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setPhase('ready')}
                  >
                    {t.common.retry}
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="surface-pane controls-pane" aria-label={tcc.controlsAria}>
            {mode === 'pdf' && (
              <>
                <div className="control-group">
                  <span className="control-label">{t.compress.pdf.presetLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={t.compress.pdf.presetAria}
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'low'}
                      onClick={() => applyPdfPreset('low')}
                    >
                      {t.compress.pdf.presetLow}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'recommended'}
                      onClick={() => applyPdfPreset('recommended')}
                    >
                      {t.compress.pdf.presetRecommended}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'extreme'}
                      onClick={() => applyPdfPreset('extreme')}
                    >
                      {t.compress.pdf.presetExtreme}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={pdfPreset === 'custom'}
                      onClick={() => setPdfPreset('custom')}
                    >
                      {t.compress.pdf.presetCustom}
                    </button>
                  </div>
                  <p className="control-help">
                    {pdfPreset === 'low' && t.compress.pdf.presetLowHelp}
                    {pdfPreset === 'recommended' && t.compress.pdf.presetRecommendedHelp}
                    {pdfPreset === 'extreme' && t.compress.pdf.presetExtremeHelp}
                    {pdfPreset === 'custom' && t.compress.pdf.presetCustomHelp}
                  </p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{t.compress.pdf.engineLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={t.compress.pdf.engineAria}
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
                      {t.compress.pdf.engineStructure}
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
                      {t.compress.pdf.engineRaster}
                    </button>
                  </div>
                  <p className="control-help">
                    {pdfEngineMode === 'structure'
                      ? t.compress.pdf.engineStructureHelp
                      : t.compress.pdf.engineRasterHelp}
                  </p>
                </div>

                {pdfEngineMode === 'raster' && (
                  <>
                    <hr className="control-divider" />

                    <div className="control-group">
                      <span className="control-label">{t.compress.pdf.dpiLabel}</span>
                      <div
                        className="segmented"
                        role="group"
                        aria-label={t.compress.pdf.dpiAria}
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
                        {fmt(t.compress.pdf.jpegQualityLabel, { percent: pdfQualityPct })}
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
                        className="range-slider"
                      />
                      <p className="control-help">{t.compress.pdf.jpegQualityHelp}</p>
                    </div>

                    <hr className="control-divider" />

                    <div className="control-group">
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={pdfGrayscale}
                          onChange={(e) => {
                            setPdfGrayscale(e.target.checked);
                            setPdfPreset('custom');
                          }}
                        />
                        <span>{t.compress.pdf.grayscaleLabel}</span>
                      </label>
                    </div>
                  </>
                )}

                <hr className="control-divider" />

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={pdfStripMetadata}
                      onChange={(e) => {
                        setPdfStripMetadata(e.target.checked);
                        setPdfPreset('custom');
                      }}
                    />
                    <span>{t.compress.pdf.stripMetadataLabel}</span>
                  </label>
                </div>
              </>
            )}

            {mode === 'image' && (
              <>
                <div className="control-group">
                  <span className="control-label">{t.compress.image.formatLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={t.compress.image.formatAria}
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'original'}
                      onClick={() => setImgFormat('original')}
                    >
                      {t.compress.image.formatOriginal}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'webp'}
                      onClick={() => setImgFormat('webp')}
                    >
                      {TECH_LABELS.webp}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'jpg'}
                      onClick={() => setImgFormat('jpg')}
                    >
                      {TECH_LABELS.jpg}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgFormat === 'png'}
                      onClick={() => setImgFormat('png')}
                    >
                      {TECH_LABELS.png}
                    </button>
                  </div>
                  <p className="control-help">
                    {imgFormat === 'original' && t.compress.image.formatOriginalHelp}
                    {imgFormat === 'webp' && t.compress.image.formatWebpHelp}
                    {imgFormat === 'jpg' && t.compress.image.formatJpgHelp}
                    {imgFormat === 'png' && t.compress.image.formatPngHelp}
                  </p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label htmlFor="img-quality-slider" className="control-label">
                    {fmt(t.compress.image.qualityLabel, { percent: imgQualityPct })}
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
                    className="range-slider"
                  />
                  <p className="control-help">
                    {imgFormat === 'png'
                      ? t.compress.image.qualityPngHelp
                      : t.compress.image.qualityLossyHelp}
                  </p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{t.compress.image.resizeLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={t.compress.image.resizeAria}
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === 'original'}
                      onClick={() => setImgResizePreset('original')}
                    >
                      {t.compress.image.resizeOriginal}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === '1920'}
                      onClick={() => setImgResizePreset('1920')}
                    >
                      {TECH_LABELS.resize1920}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === '1280'}
                      onClick={() => setImgResizePreset('1280')}
                    >
                      {TECH_LABELS.resize1280}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === '800'}
                      onClick={() => setImgResizePreset('800')}
                    >
                      {TECH_LABELS.resize800}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgResizePreset === 'custom'}
                      onClick={() => setImgResizePreset('custom')}
                    >
                      {t.compress.image.resizeCustom}
                    </button>
                  </div>
                  <p className="control-help">
                    {imgResizePreset === 'original' && t.compress.image.resizeOriginalHelp}
                    {imgResizePreset === '1920' && t.compress.image.resize1920Help}
                    {imgResizePreset === '1280' && t.compress.image.resize1280Help}
                    {imgResizePreset === '800' && t.compress.image.resize800Help}
                    {imgResizePreset === 'custom' && t.compress.image.resizeCustomHelp}
                  </p>

                  {imgResizePreset === 'custom' && (
                    <div className="compress-custom-dims">
                      <div>
                        <label htmlFor="img-custom-w" className="control-label">
                          {t.compress.image.widthLabel}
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
                          {t.compress.image.heightLabel}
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
                      <label className="checkbox-row compress-custom-span">
                        <input
                          type="checkbox"
                          checked={imgLockAspect}
                          onChange={(e) => setImgLockAspect(e.target.checked)}
                        />
                        <span>{t.compress.image.lockAspectLabel}</span>
                      </label>
                    </div>
                  )}
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={imgGrayscale}
                      onChange={(e) => setImgGrayscale(e.target.checked)}
                    />
                    <span>{t.compress.image.grayscaleLabel}</span>
                  </label>
                  <p className="control-help">{t.compress.image.exifHelp}</p>
                </div>
              </>
            )}

            {isOfficeMode && (
              <>
                <div className="control-group">
                  <span className="control-label">{tts.officeTitle}</span>
                  <p className="control-help">{tts.officeSubtitle}</p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label htmlFor="office-img-quality" className="control-label">
                    {fmt(tts.imageQuality, { percent: officeQualityPct })}
                  </label>
                  <input
                    id="office-img-quality"
                    type="range"
                    min={30}
                    max={95}
                    step={1}
                    value={officeQualityPct}
                    onChange={(e) => setOfficeQualityPct(Number(e.target.value))}
                    className="range-slider"
                  />
                  <p className="control-help">{toc.recompressImagesLabel}</p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tts.maxImageWidth}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={tts.maxImageWidth}
                  >
                    {OFFICE_WIDTH_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={officeMaxWidth === opt}
                        onClick={() => setOfficeMaxWidth(opt)}
                      >
                        {opt === 'original' ? tts.originalWidth : `${opt}px`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={officeStripMetadata}
                      onChange={(e) => setOfficeStripMetadata(e.target.checked)}
                    />
                    <span>{toc.stripMetadataLabel}</span>
                  </label>
                </div>

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={officeRemoveThumbnail}
                      onChange={(e) => setOfficeRemoveThumbnail(e.target.checked)}
                    />
                    <span>{toc.removeThumbnailLabel}</span>
                  </label>
                </div>
              </>
            )}

            <hr className="control-divider" />

            {renderTargetSizeControl()}

            <hr className="control-divider" />

            <button
              type="button"
              className="btn-primary controls-cta-full"
              disabled={inputs.length === 0}
              onClick={() => void handleExecuteCompression()}
            >
              {mode === 'pdf'
                ? t.compress.pdf.startButton
                : mode === 'image'
                  ? inputs.length > 1
                    ? fmt(t.compress.image.startPluralButton, { count: inputs.length })
                    : t.compress.image.startSingleButton
                  : mode === 'word'
                    ? toc.wordStartButton
                    : toc.excelStartButton}
            </button>
          </aside>
        </div>
      )}
    </section>
  );
};
