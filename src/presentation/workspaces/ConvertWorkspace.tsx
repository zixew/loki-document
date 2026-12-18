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
import { fmt, useI18n } from '../i18n/I18nContext';
import { GeneralLoader, type GeneralLoaderStep } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D, type StageMode } from '../components/Stage3D';
import { ToolIcon } from '../components/ToolIcons';
import { useArtifactBundleUrls } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface ConvertWorkspaceProps {
  format: ConversionFormat;
  motionPaused: boolean;
  onBackHome?: () => void;
  onNavigate?: (path: string) => void;
}

interface ConvertToolConfig {
  ext: string;
  tintKey: 'word' | 'excel' | 'png' | 'jpg' | 'webp' | 'pdf' | 'text';
  accept: string;
  allowMultiple: boolean;
  acceptedExts: ReadonlySet<string>;
  acceptedMimePrefixes: readonly string[];
  supportsSamplePdf: boolean;
}

const PDF_EXTS = new Set(['pdf']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const TEXT_EXTS = new Set(['docx', 'rtf', 'txt', 'md']);

const CONVERT_TOOL_CONFIG: Record<ConversionFormat, ConvertToolConfig> = {
  'pdf-to-docx': {
    ext: '.docx',
    tintKey: 'word',
    accept: '.pdf,application/pdf',
    allowMultiple: false,
    acceptedExts: PDF_EXTS,
    acceptedMimePrefixes: ['application/pdf'],
    supportsSamplePdf: true,
  },
  'pdf-to-xlsx': {
    ext: '.xlsx',
    tintKey: 'excel',
    accept: '.pdf,application/pdf',
    allowMultiple: false,
    acceptedExts: PDF_EXTS,
    acceptedMimePrefixes: ['application/pdf'],
    supportsSamplePdf: true,
  },
  'pdf-to-png': {
    ext: '.png / .zip',
    tintKey: 'png',
    accept: '.pdf,application/pdf',
    allowMultiple: false,
    acceptedExts: PDF_EXTS,
    acceptedMimePrefixes: ['application/pdf'],
    supportsSamplePdf: true,
  },
  'pdf-to-jpg': {
    ext: '.jpg / .zip',
    tintKey: 'jpg',
    accept: '.pdf,application/pdf',
    allowMultiple: false,
    acceptedExts: PDF_EXTS,
    acceptedMimePrefixes: ['application/pdf'],
    supportsSamplePdf: true,
  },
  'pdf-to-webp': {
    ext: '.webp / .zip',
    tintKey: 'webp',
    accept: '.pdf,application/pdf',
    allowMultiple: false,
    acceptedExts: PDF_EXTS,
    acceptedMimePrefixes: ['application/pdf'],
    supportsSamplePdf: true,
  },
  'images-to-pdf': {
    ext: '.pdf',
    tintKey: 'pdf',
    accept: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    allowMultiple: true,
    acceptedExts: IMAGE_EXTS,
    acceptedMimePrefixes: ['image/png', 'image/jpeg', 'image/webp'],
    supportsSamplePdf: false,
  },
  'text-to-pdf': {
    ext: '.pdf',
    tintKey: 'text',
    accept:
      '.docx,.rtf,.txt,.md,text/plain,text/markdown,application/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    allowMultiple: false,
    acceptedExts: TEXT_EXTS,
    acceptedMimePrefixes: [
      'text/plain',
      'text/markdown',
      'application/rtf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    supportsSamplePdf: false,
  },
};

const PIPELINE_STEPS: Array<{ id: ConversionStage; num: string }> = [
  { id: 'reading', num: '01' },
  { id: 'ocr', num: '02' },
  { id: 'transforming', num: '03' },
  { id: 'exporting', num: '04' },
];

const PAPER_LABELS = {
  a4: 'A4',
  letter: 'US Letter',
} as const;

const OCR_LANGUAGE_LABELS = {
  'ind+eng': 'ID + EN',
  ind: 'ID',
  eng: 'EN',
} as const;

const DEFAULT_STAGE_META = 'A4';
const FONT_SIZE_UNIT = 'pt';
const DPI_UNIT = 'DPI';

function isFileSupportedForTool(
  file: File,
  config: Pick<ConvertToolConfig, 'acceptedExts' | 'acceptedMimePrefixes'>
): boolean {
  const ext = getFileExtension(file.name);
  if (config.acceptedExts.has(ext)) {
    return true;
  }
  return config.acceptedMimePrefixes.some((mime) => file.type === mime);
}

export const ConvertWorkspace: React.FC<ConvertWorkspaceProps> = ({
  format,
  motionPaused,
  onBackHome,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tc = t.convert;
  const toolConfig = { ...CONVERT_TOOL_CONFIG[format], ...tc.tools[format] };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const [inputs, setInputs] = useState<DocumentInput[]>([]);
  const [dpi, setDpi] = useState<DpiOption>(150);
  const [imageQuality, setImageQuality] = useState<ImageQualityOption>(0.82);
  const [imgPageSize, setImgPageSize] = useState<PageSizeOption>('a4');
  const [imgOrientation, setImgOrientation] = useState<PageOrientationOption>('portrait');
  const [imgMargin, setImgMargin] = useState<PageMarginOption>('small');
  const [textPageSize, setTextPageSize] = useState<'a4' | 'letter'>('a4');
  const [textMargin, setTextMargin] = useState<PageMarginOption>('small');
  const [textFontSize, setTextFontSize] = useState<TextFontSizeOption>(11);
  const [ocrMode, setOcrMode] = useState<OcrMode>('auto');
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>('ind+eng');
  const [docxLayoutMode, setDocxLayoutMode] = useState<DocxLayoutMode>('structured');
  const [isDragOver, setIsDragOver] = useState(false);

  const [phase, setPhase] = useState<
    'empty' | 'loading' | 'ready' | 'converting' | 'complete' | 'error'
  >('empty');
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: 'reading',
    percent: 0,
    message: '',
  });
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [dataClearedNotice, setDataClearedNotice] = useState(false);
  const {
    result,
    urls: downloadUrls,
    setBundle: setOutputBundle,
    clear: clearOutput,
  } = useArtifactBundleUrls<ConversionResult>();

  const { purgeNow } = usePurgeableSession(() => {
    abortControllerRef.current?.abort();
    clearOutput();
    setErrorMessage('');
    setInputs([]);
    setPhase('empty');
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const handleLoadFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) {
      return;
    }

    const arr = toolConfig.allowMultiple ? incoming : [incoming[0]];
    const unsupported = arr.filter((f) => !isFileSupportedForTool(f, toolConfig));
    if (unsupported.length > 0) {
      setErrorMessage(
        fmt(t.common.formatNotSupported, {
          names: unsupported.map((f) => f.name).join(', '),
          hint: toolConfig.unsupportedHint,
        })
      );
      setPhase('error');
      return;
    }

    setPhase('loading');
    setErrorMessage('');
    setDataClearedNotice(false);
    clearOutput();

    try {
      const loaded = await Promise.all(arr.map((f) => readFileToDocumentInput(f)));
      setInputs(loaded);
      setPhase('ready');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t.common.readFileFailed
      );
      setPhase('error');
    }
  };

  const handleCreateSamplePdf = async () => {
    if (!toolConfig.supportsSamplePdf) {
      return;
    }
    setPhase('loading');
    setErrorMessage('');
    setDataClearedNotice(false);
    clearOutput();

    try {
      const sampleDoc = await container.createSamplePdfUseCase.execute('laporan');
      setInputs([sampleDoc]);
      setPhase('ready');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t.common.createSampleFailed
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
      message: tc.preparingEngine,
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
          if (!controller.signal.aborted && isMountedRef.current) {
            setProgress(evt);
          }
        },
        controller.signal
      );

      if (controller.signal.aborted || !isMountedRef.current) {
        return;
      }

      setOutputBundle(convResult);
      setInputs([]);
      setPhase('complete');
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof CancelledError) {
        setPhase('ready');
        setErrorMessage('');
      } else if (err instanceof DomainError) {
        setErrorMessage(err.message);
        setPhase('error');
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : tc.convertFailed
        );
        setPhase('error');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleReset = () => {
    setDataClearedNotice(false);
    purgeNow();
  };

  const handlePurgeNow = () => {
    purgeNow();
    setDataClearedNotice(true);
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
    label: tc.steps[step.id as keyof typeof tc.steps],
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
      aria-label={toolConfig.heading}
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
            className={`tool-icon-frame tool-icon-frame--${toolConfig.tintKey} tool-page-icon-frame`}
          >
            <ToolIcon id={format} />
          </div>
          <div>
            <h1 className="workspace-title">{toolConfig.heading}</h1>
            <p className="workspace-desc">{toolConfig.subtitle}</p>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        className="file-input-hidden"
        aria-hidden="true"
        tabIndex={-1}
        multiple={toolConfig.allowMultiple}
        accept={toolConfig.accept}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleLoadFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {phase !== 'complete' && (
        <PrivacyNotice variant="local" onNavigate={onNavigate} />
      )}

      {phase === 'converting' && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={fmt(tc.processingTitle, { title: toolConfig.title })}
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
                aria-label={tc.backToSettingsAria}
                title={t.common.backToSettings}
                onClick={handleReset}
              >
                &larr;
              </button>
              <span className="workflow-result-badge">{t.common.done}</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">{t.common.documentReadyToDownload}</h2>
              <p className="workflow-result-summary">
                <strong>{result.primaryArtifact.fileName}</strong> ({result.primaryArtifact.pageCount}{' '}
                {t.common.pages} | {formatBytes(result.primaryArtifact.sizeBytes)})
                {result.usedOcrPages.length > 0
                  ? ` | ${fmt(tc.ocrPagesSummary, { pages: result.usedOcrPages.join(', ') })}`
                  : ''}
              </p>

              <div className="workflow-result-actions">
                <a
                  href={downloadUrls.primary}
                  download={result.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: result.primaryArtifact.fileName })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  {tc.convertAnother}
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
              <ToolIcon id={format} className="workflow-upload-icon" />
              <span>{toolConfig.title}</span>
              <span className="workflow-upload-ext">{toolConfig.ext}</span>
            </div>
          </div>

          <Stage3D
            mode={stageMode}
            formatTag={toolConfig.tag}
            title={tc.noFileLoaded}
            metaLeft={t.common.ready}
            metaRight={showDpiControl ? `${dpi} ${DPI_UNIT}` : DEFAULT_STAGE_META}
            captionLeft={t.common.dropOrPickFile}
            captionRight={toolConfig.ext.toUpperCase()}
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
              title={tc.loadingTitle}
              subtitle={tc.loadingSubtitle}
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
                <span className="dropzone-title">{toolConfig.dropTitle}</span>
                <span className="dropzone-hint">{toolConfig.dropHint}</span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t.common.chooseFile}
                </button>
                {toolConfig.supportsSamplePdf && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCreateSamplePdf()}
                  >
                    {t.common.createSamplePdf}
                  </button>
                )}
              </div>
            </div>
          )}

          {dataClearedNotice && phase === 'empty' && (
            <div className="state-panel" role="status" aria-live="polite">
              <p className="control-help">{t.privacy.dataClearedNotice}</p>
            </div>
          )}

          {phase === 'error' && errorMessage && (
            <div
              className="state-panel state-panel--error"
              role="alert"
              aria-live="assertive"
            >
              <div className="state-heading-row">
                <h3 className="state-title">{t.common.fileCannotLoad}</h3>
              </div>
              <p className="control-help">{errorMessage}</p>
            </div>
          )}
        </div>
      )}

      {!isUploadStage && phase !== 'converting' && phase !== 'complete' && (
        <div className="convert-grid">
          <div className="surface-pane stage-pane">
            <Stage3D
              mode={stageMode}
              formatTag={toolConfig.tag}
              title={
                inputs.length === 1
                  ? inputs[0].name
                  : fmt(tc.stageFilesReady, { count: inputs.length })
              }
              metaLeft={formatBytes(totalInputBytes)}
              metaRight={showDpiControl ? `${dpi} ${DPI_UNIT}` : DEFAULT_STAGE_META}
              captionLeft={t.common.dropAnotherToReplace}
              captionRight={toolConfig.ext.toUpperCase()}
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
                  {t.common.replaceFile}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleReset}
                >
                  {t.common.clearAll}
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
                  <h3 className="state-title">{tc.convertFailed}</h3>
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

          <aside className="surface-pane controls-pane" aria-label={tc.controlsAria}>
            <div className="control-group">
              <span className="control-label">{t.common.activeTool}</span>
              <div className="workflow-upload-pill">
                <ToolIcon id={format} className="workflow-upload-icon" />
                <span>{toolConfig.title}</span>
                <span className="workflow-upload-ext">{toolConfig.ext}</span>
              </div>
            </div>

            {showDocxLayoutControl && (
              <>
                <hr className="control-divider" />
                <div className="control-group">
                  <span className="control-label">{tc.docxLayout.label}</span>
                  <div className="segmented" role="group" aria-label={tc.docxLayout.aria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={docxLayoutMode === 'structured'}
                      onClick={() => setDocxLayoutMode('structured')}
                    >
                      {tc.docxLayout.structured}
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
                      {tc.docxLayout.exactVisual}
                    </button>
                  </div>
                  <p className="control-help">
                    {docxLayoutMode === 'structured'
                      ? tc.docxLayout.structuredHelp
                      : tc.docxLayout.exactVisualHelp}
                  </p>
                </div>
              </>
            )}

            {showDpiControl && (
              <>
                <hr className="control-divider" />
                <div className="control-group">
                  <span className="control-label">{tc.dpi.label}</span>
                  <div className="segmented" role="group" aria-label={tc.dpi.aria}>
                    {!isDocxVisualReplica && (
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={dpi === 72}
                        onClick={() => setDpi(72)}
                      >
                        {tc.dpi.web72}
                      </button>
                    )}
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={dpi === 150}
                      onClick={() => setDpi(150)}
                    >
                      {tc.dpi.screen150}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={dpi === 300}
                      onClick={() => setDpi(300)}
                    >
                      {tc.dpi.print300}
                    </button>
                  </div>
                  <p className="control-help">
                    {tc.dpi.help}
                  </p>
                </div>
              </>
            )}

            {showQualityControl && (
              <>
                <hr className="control-divider" />
                <div className="control-group">
                  <span className="control-label">{tc.imageQuality.label}</span>
                  <div className="segmented" role="group" aria-label={tc.imageQuality.aria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imageQuality === 0.6}
                      onClick={() => setImageQuality(0.6)}
                    >
                      {tc.imageQuality.standard60}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imageQuality === 0.82}
                      onClick={() => setImageQuality(0.82)}
                    >
                      {tc.imageQuality.high82}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imageQuality === 0.95}
                      onClick={() => setImageQuality(0.95)}
                    >
                      {tc.imageQuality.max95}
                    </button>
                  </div>
                </div>
              </>
            )}

            {showImagePdfOptions && (
              <>
                <hr className="control-divider" />
                <div className="control-group">
                  <span className="control-label">{tc.imagePdf.pageSizeLabel}</span>
                  <div className="segmented" role="group" aria-label={tc.imagePdf.pageSizeAria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgPageSize === 'a4'}
                      onClick={() => setImgPageSize('a4')}
                    >
                      {PAPER_LABELS.a4}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgPageSize === 'letter'}
                      onClick={() => setImgPageSize('letter')}
                    >
                      {PAPER_LABELS.letter}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgPageSize === 'fit'}
                      onClick={() => setImgPageSize('fit')}
                    >
                      {tc.imagePdf.fitImage}
                    </button>
                  </div>
                </div>

                {imgPageSize !== 'fit' && (
                  <div className="control-group">
                    <span className="control-label">{tc.imagePdf.orientationLabel}</span>
                    <div className="segmented" role="group" aria-label={tc.imagePdf.orientationAria}>
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={imgOrientation === 'portrait'}
                        onClick={() => setImgOrientation('portrait')}
                      >
                        {t.common.portrait}
                      </button>
                      <button
                        type="button"
                        className="segmented-btn"
                        aria-pressed={imgOrientation === 'landscape'}
                        onClick={() => setImgOrientation('landscape')}
                      >
                        {t.common.landscape}
                      </button>
                    </div>
                  </div>
                )}

                <div className="control-group">
                  <span className="control-label">{tc.imagePdf.marginLabel}</span>
                  <div className="segmented" role="group" aria-label={tc.imagePdf.marginAria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgMargin === 'none'}
                      onClick={() => setImgMargin('none')}
                    >
                      {t.common.marginNone}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgMargin === 'small'}
                      onClick={() => setImgMargin('small')}
                    >
                      {t.common.marginSmall}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={imgMargin === 'large'}
                      onClick={() => setImgMargin('large')}
                    >
                      {t.common.marginLarge}
                    </button>
                  </div>
                </div>
              </>
            )}

            {showTextPdfOptions && (
              <>
                <hr className="control-divider" />
                <div className="control-group">
                  <span className="control-label">{tc.textPdf.pageSizeLabel}</span>
                  <div className="segmented" role="group" aria-label={tc.textPdf.pageSizeAria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={textPageSize === 'a4'}
                      onClick={() => setTextPageSize('a4')}
                    >
                      {PAPER_LABELS.a4}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={textPageSize === 'letter'}
                      onClick={() => setTextPageSize('letter')}
                    >
                      {PAPER_LABELS.letter}
                    </button>
                  </div>
                </div>

                <div className="control-group">
                  <span className="control-label">{tc.textPdf.marginLabel}</span>
                  <div className="segmented" role="group" aria-label={tc.textPdf.marginAria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={textMargin === 'none'}
                      onClick={() => setTextMargin('none')}
                    >
                      {t.common.marginNone}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={textMargin === 'small'}
                      onClick={() => setTextMargin('small')}
                    >
                      {t.common.marginSmall}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={textMargin === 'large'}
                      onClick={() => setTextMargin('large')}
                    >
                      {t.common.marginLarge}
                    </button>
                  </div>
                </div>

                <div className="control-group">
                  <span className="control-label">{tc.textPdf.fontSizeLabel}</span>
                  <div className="segmented" role="group" aria-label={tc.textPdf.fontSizeAria}>
                    {([10, 11, 12, 14] as TextFontSizeOption[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={textFontSize === sz}
                        onClick={() => setTextFontSize(sz)}
                      >
                        {sz} {FONT_SIZE_UNIT}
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
                    <span className="control-label">{tc.ocr.label}</span>
                    <span className="ocr-badge">{tc.ocr.badge}</span>
                  </div>

                  <div className="segmented" role="group" aria-label={tc.ocr.modeAria}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={ocrMode === 'off'}
                      onClick={() => setOcrMode('off')}
                    >
                      {tc.ocr.off}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={ocrMode === 'auto'}
                      onClick={() => setOcrMode('auto')}
                    >
                      {tc.ocr.auto}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={ocrMode === 'force'}
                      onClick={() => setOcrMode('force')}
                    >
                      {tc.ocr.force}
                    </button>
                  </div>

                  {ocrMode !== 'off' && (
                    <div className="control-group">
                      <span className="control-label">{tc.ocr.langLabel}</span>
                      <div className="segmented" role="group" aria-label={tc.ocr.langAria}>
                        <button
                          type="button"
                          className="segmented-btn"
                          aria-pressed={ocrLanguage === 'ind+eng'}
                          onClick={() => setOcrLanguage('ind+eng')}
                        >
                          {OCR_LANGUAGE_LABELS['ind+eng']}
                        </button>
                        <button
                          type="button"
                          className="segmented-btn"
                          aria-pressed={ocrLanguage === 'ind'}
                          onClick={() => setOcrLanguage('ind')}
                        >
                          {OCR_LANGUAGE_LABELS.ind}
                        </button>
                        <button
                          type="button"
                          className="segmented-btn"
                          aria-pressed={ocrLanguage === 'eng'}
                          onClick={() => setOcrLanguage('eng')}
                        >
                          {OCR_LANGUAGE_LABELS.eng}
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="control-help">
                    {tc.ocr.help}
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
                {tc.startButton}
              </button>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
};
