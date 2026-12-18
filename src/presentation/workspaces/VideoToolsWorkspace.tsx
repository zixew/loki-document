import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentInput } from '@/domain/entities/Document';
import {
  MAX_EXTRACTED_FRAMES,
  MAX_GIF_DURATION_SEC,
  type AudioCompressFormat,
  type AudioCompressOptions,
  type AudioConvertBitrate,
  type AudioConvertFormat,
  type AudioConvertOptions,
  type AudioExportBitrate,
  type AudioExportFormat,
  type MediaProgress,
  type MediaResult,
  type VideoAudioBitrate,
  type VideoCodec,
  type VideoCompressOptions,
  type VideoContainer,
  type VideoConvertOptions,
  type VideoFps,
  type VideoFrameFormat,
  type VideoFramesResult,
  type VideoPreset,
  type VideoResolution,
  type VideoRotation,
  type VideoToAudioOptions,
  type VideoToFramesOptions,
  type VideoToGifOptions,
  type VideoTransformOptions,
  type VideoTrimOptions,
} from '@/domain/entities/Media';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { Stage3D } from '../components/Stage3D';
import { ToolIcon, type ToolIconId } from '../components/ToolIcons';
import { useArtifactBundleUrls, useArtifactUrl } from '../hooks/useObjectUrl';
import { usePurgeableSession } from '../hooks/usePurgeableSession';
import { fmt, useI18n } from '../i18n/I18nContext';
import type { RoutePath, VideoToolMode } from '../routing/routes';
import {
  formatBytes,
  getFileExtension,
  readFileToDocumentInput,
} from '../utils/fileHelpers';

interface VideoToolsWorkspaceProps {
  mode: VideoToolMode;
  motionPaused: boolean;
  onBackCategory: () => void;
  onNavigate?: (path: RoutePath) => void;
}

const VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'webm']);

const VIDEO_ACCEPT =
  '.mp4,.mov,.mkv,.webm,.avi,.m4v,video/mp4,video/quicktime,video/x-matroska,video/webm,video/x-msvideo';
const AUDIO_ACCEPT =
  '.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/aac,audio/flac,audio/webm';

const RESOLUTIONS: readonly VideoResolution[] = [
  'original',
  '1080',
  '720',
  '480',
  '360',
];
const FPS_OPTIONS: readonly VideoFps[] = ['original', '30', '24', '15'];
const VIDEO_CONTAINERS: readonly VideoContainer[] = [
  'mp4',
  'webm',
  'mov',
  'mkv',
  'avi',
];
const VIDEO_AUDIO_BITRATES: readonly VideoAudioBitrate[] = [
  'original',
  '192',
  '128',
  '96',
  '64',
];
const EXTRACT_AUDIO_FORMATS: readonly AudioExportFormat[] = [
  'mp3',
  'm4a',
  'wav',
  'ogg',
];
const EXTRACT_AUDIO_BITRATES: readonly AudioExportBitrate[] = [
  '64',
  '128',
  '192',
  '256',
  '320',
];
const GIF_FPS_OPTIONS: ReadonlyArray<8 | 10 | 12 | 15> = [8, 10, 12, 15];
const GIF_WIDTH_OPTIONS: ReadonlyArray<320 | 480 | 640 | 800> = [
  320, 480, 640, 800,
];
const ROTATION_OPTIONS: readonly VideoRotation[] = [0, 90, 180, 270];
const AUDIO_COMPRESS_FORMATS: readonly AudioCompressFormat[] = [
  'mp3',
  'm4a',
  'ogg',
];
const AUDIO_COMPRESS_BITRATES: ReadonlyArray<'48' | '64' | '96' | '128' | '192'> = [
  '48',
  '64',
  '96',
  '128',
  '192',
];
const SAMPLE_RATE_OPTIONS: ReadonlyArray<'original' | '22050' | '44100'> = [
  'original',
  '22050',
  '44100',
];
const AUDIO_CONVERT_FORMATS: readonly AudioConvertFormat[] = [
  'mp3',
  'wav',
  'm4a',
  'ogg',
  'flac',
];
const AUDIO_CONVERT_BITRATES: readonly AudioConvertBitrate[] = [
  '64',
  '128',
  '192',
  '256',
  '320',
];
const AUDIO_CONVERT_SAMPLE_RATES: ReadonlyArray<
  'original' | '22050' | '44100' | '48000'
> = ['original', '22050', '44100', '48000'];
const FRAME_FORMATS: readonly VideoFrameFormat[] = ['png', 'jpg', 'webp'];

const MODE_ICON_MAP: Record<VideoToolMode, ToolIconId> = {
  compress: 'video-compress',
  convert: 'video-convert',
  trim: 'video-trim',
  'to-audio': 'video-to-audio',
  'to-gif': 'video-to-gif',
  mute: 'video-mute',
  transform: 'video-transform',
  merge: 'video-merge',
  'compress-audio': 'audio-compress',
  'convert-audio': 'audio-convert',
  'to-frames': 'video-to-frames',
};

function isSupportedMediaFile(file: File, isAudioMode: boolean): boolean {
  const ext = getFileExtension(file.name);
  if (isAudioMode) {
    return AUDIO_EXTS.has(ext) || file.type.startsWith('audio/');
  }
  return VIDEO_EXTS.has(ext) || file.type.startsWith('video/');
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const VideoToolsWorkspace: React.FC<VideoToolsWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
  onNavigate,
}) => {
  const { t } = useI18n();
  const tv = t.videoTools;
  const tts = t.compress.targetSize;
  const tcc = t.compress.common;

  const isAudioMode = mode === 'compress-audio' || mode === 'convert-audio';
  const isMergeMode = mode === 'merge';
  const supportsTargetSize = mode === 'compress' || mode === 'compress-audio';

  const modeCopy = useMemo(() => {
    switch (mode) {
      case 'compress':
        return tv.compress;
      case 'convert':
        return tv.convert;
      case 'trim':
        return tv.trim;
      case 'to-audio':
        return tv.toAudio;
      case 'to-gif':
        return tv.toGif;
      case 'mute':
        return tv.mute;
      case 'transform':
        return tv.transform;
      case 'merge':
        return tv.merge;
      case 'compress-audio':
        return tv.audioCompress;
      case 'convert-audio':
        return tv.audioConvert;
      case 'to-frames':
        return tv.videoToFrames;
    }
  }, [mode, tv]);

  const iconId = MODE_ICON_MAP[mode];
  const extBadge = isAudioMode
    ? '.mp3 / .wav / .m4a / .ogg / .flac'
    : '.mp4 / .webm / .mov / .mkv';
  const acceptAttr = isAudioMode ? AUDIO_ACCEPT : VIDEO_ACCEPT;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const [inputs, setInputs] = useState<DocumentInput[]>([]);
  const [probedDuration, setProbedDuration] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [phase, setPhase] = useState<
    'empty' | 'loading' | 'ready' | 'processing' | 'complete' | 'error'
  >('empty');
  const [errorMessage, setErrorMessage] = useState('');
  const [purgedNotice, setPurgedNotice] = useState(false);
  const [progress, setProgress] = useState<MediaProgress>({
    ratio: 0,
    stage: 'preparing',
  });
  const [mediaResult, setMediaResult] = useState<MediaResult | null>(null);

  // Target size controls (compress & compress-audio)
  const [targetEnabled, setTargetEnabled] = useState(false);
  const [targetValue, setTargetValue] = useState('5');
  const [targetUnit, setTargetUnit] = useState<'kb' | 'mb'>('mb');

  // compress video state
  const [crf, setCrf] = useState<number>(28);
  const [resolution, setResolution] = useState<VideoResolution>('original');
  const [fps, setFps] = useState<VideoFps>('original');
  const [codec, setCodec] = useState<VideoCodec>('h264');
  const [videoAudioBitrate, setVideoAudioBitrate] =
    useState<VideoAudioBitrate>('128');
  const [removeAudio, setRemoveAudio] = useState<boolean>(false);
  const [preset, setPreset] = useState<VideoPreset>('medium');

  // convert state
  const [targetContainer, setTargetContainer] = useState<VideoContainer>('mp4');

  // trim state
  const [trimStartSec, setTrimStartSec] = useState<string>('0');
  const [trimEndSec, setTrimEndSec] = useState<string>('10');
  const [trimPrecise, setTrimPrecise] = useState<boolean>(false);

  // to-audio state
  const [extractFormat, setExtractFormat] = useState<AudioExportFormat>('mp3');
  const [extractBitrate, setExtractBitrate] =
    useState<AudioExportBitrate>('192');

  // to-gif state
  const [gifStartSec, setGifStartSec] = useState<string>('0');
  const [gifDurationSec, setGifDurationSec] = useState<string>('5');
  const [gifFps, setGifFps] = useState<8 | 10 | 12 | 15>(10);
  const [gifWidthPx, setGifWidthPx] = useState<320 | 480 | 640 | 800>(480);

  // transform state
  const [transformRes, setTransformRes] = useState<VideoResolution>('original');
  const [rotateDeg, setRotateDeg] = useState<VideoRotation>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);

  // compress-audio state
  const [audioFormat, setAudioFormat] = useState<AudioCompressFormat>('mp3');
  const [audioBitrate, setAudioBitrate] = useState<
    '48' | '64' | '96' | '128' | '192'
  >('96');
  const [audioMono, setAudioMono] = useState<boolean>(false);
  const [audioSampleRate, setAudioSampleRate] = useState<
    'original' | '22050' | '44100'
  >('original');

  // convert-audio state
  const [convertAudioFormat, setConvertAudioFormat] =
    useState<AudioConvertFormat>('mp3');
  const [convertAudioBitrate, setConvertAudioBitrate] =
    useState<AudioConvertBitrate>('192');
  const [convertAudioSampleRate, setConvertAudioSampleRate] = useState<
    'original' | '22050' | '44100' | '48000'
  >('original');
  const [convertAudioMono, setConvertAudioMono] = useState<boolean>(false);

  // to-frames state
  const [frameMode, setFrameMode] = useState<'single' | 'interval'>('single');
  const [frameFormat, setFrameFormat] = useState<VideoFrameFormat>('png');
  const [frameTimestamp, setFrameTimestamp] = useState<string>('0');
  const [frameInterval, setFrameInterval] = useState<string>('2');
  const [frameMaxFrames, setFrameMaxFrames] = useState<string>('10');

  const {
    artifact,
    url: downloadUrl,
    setArtifact,
    clear: clearArtifact,
  } = useArtifactUrl();

  const {
    result: framesResult,
    urls: framesUrls,
    setBundle: setFramesBundle,
    clear: clearFramesBundle,
  } = useArtifactBundleUrls<VideoFramesResult>();

  const clearOutputs = useCallback(() => {
    clearArtifact();
    clearFramesBundle();
    setMediaResult(null);
  }, [clearArtifact, clearFramesBundle]);

  const handlePurge = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearOutputs();
    setInputs([]);
    setProbedDuration(null);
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

  const resolvedTargetSizeKb = useMemo(() => {
    if (!supportsTargetSize || !targetEnabled) {
      return undefined;
    }
    const parsed = Number.parseFloat(targetValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return undefined;
    }
    return targetUnit === 'mb' ? Math.round(parsed * 1024) : Math.round(parsed);
  }, [supportsTargetSize, targetEnabled, targetUnit, targetValue]);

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

  const handleLoadFiles = async (fileList: FileList | File[], append = false) => {
    const rawFiles = Array.from(fileList);
    if (rawFiles.length === 0) {
      return;
    }

    setPurgedNotice(false);
    const unsupported = rawFiles.filter(
      (file) => !isSupportedMediaFile(file, isAudioMode)
    );
    if (unsupported.length > 0) {
      setErrorMessage(
        fmt(isAudioMode ? tv.unsupportedAudioError : tv.unsupportedVideoError, {
          names: unsupported.map((f) => f.name).join(', '),
        })
      );
      setPhase(inputs.length > 0 ? 'error' : 'empty');
      return;
    }

    const selected = isMergeMode ? rawFiles : [rawFiles[0]];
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

      const nextInputs =
        append && isMergeMode ? [...inputs, ...loaded] : loaded;
      setInputs(nextInputs);
      setPhase('ready');

      if (!isMergeMode && loaded.length === 1) {
        try {
          const probe = await container.mediaToolsUseCase.probe(loaded[0]);
          if (isMountedRef.current && Number.isFinite(probe.durationSec) && probe.durationSec > 0) {
            setProbedDuration(probe.durationSec);
            if (mode === 'trim') {
              setTrimEndSec(String(Math.max(1, Math.floor(probe.durationSec))));
            }
          }
        } catch {
          // Probe is best-effort for UI hints; processing still runs cleanly
        }
      }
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

  const handleMoveItem = (index: number, delta: -1 | 1) => {
    setInputs((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) {
        return prev;
      }
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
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

  const handleExecute = async () => {
    if (inputs.length === 0) {
      return;
    }

    if (isMergeMode && inputs.length < 2) {
      setErrorMessage(tv.mergeMinError);
      setPhase('error');
      return;
    }

    if (mode === 'trim') {
      const s = Number.parseFloat(trimStartSec);
      const e = Number.parseFloat(trimEndSec);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) {
        setErrorMessage(tv.timeRangeError);
        setPhase('error');
        return;
      }
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPurgedNotice(false);
    setErrorMessage('');
    clearOutputs();
    setPhase('processing');
    setProgress({ ratio: 0, stage: 'preparing' });

    const onProgress = (evt: MediaProgress) => {
      if (isMountedRef.current && !controller.signal.aborted) {
        setProgress(evt);
      }
    };

    try {
      let result: MediaResult;
      const primary = inputs[0];

      switch (mode) {
        case 'compress': {
          const options: VideoCompressOptions = {
            crf,
            resolution,
            fps,
            codec,
            audioBitrate: videoAudioBitrate,
            removeAudio,
            preset,
            targetSizeKb: resolvedTargetSizeKb,
          };
          result = await container.mediaToolsUseCase.compressVideo(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'convert': {
          const options: VideoConvertOptions = { target: targetContainer };
          result = await container.mediaToolsUseCase.convertVideo(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'trim': {
          const options: VideoTrimOptions = {
            startSec: Number.parseFloat(trimStartSec) || 0,
            endSec: Number.parseFloat(trimEndSec) || 10,
            precise: trimPrecise,
          };
          result = await container.mediaToolsUseCase.trimVideo(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'to-audio': {
          const options: VideoToAudioOptions = {
            format: extractFormat,
            bitrate: extractBitrate,
          };
          result = await container.mediaToolsUseCase.videoToAudio(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'to-gif': {
          const options: VideoToGifOptions = {
            startSec: Math.max(0, Number.parseFloat(gifStartSec) || 0),
            durationSec: Math.min(
              MAX_GIF_DURATION_SEC,
              Math.max(1, Number.parseFloat(gifDurationSec) || 5)
            ),
            fps: gifFps,
            widthPx: gifWidthPx,
          };
          result = await container.mediaToolsUseCase.videoToGif(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'mute': {
          result = await container.mediaToolsUseCase.muteVideo(
            primary,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'transform': {
          const options: VideoTransformOptions = {
            resolution: transformRes,
            rotate: rotateDeg,
            flipH,
            flipV,
          };
          result = await container.mediaToolsUseCase.transformVideo(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'merge': {
          result = await container.mediaToolsUseCase.mergeVideos(
            inputs,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'compress-audio': {
          const options: AudioCompressOptions = {
            format: audioFormat,
            bitrate: audioBitrate,
            mono: audioMono,
            sampleRate: audioSampleRate,
            targetSizeKb: resolvedTargetSizeKb,
          };
          result = await container.mediaToolsUseCase.compressAudio(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'convert-audio': {
          const options: AudioConvertOptions = {
            format: convertAudioFormat,
            bitrate: convertAudioBitrate,
            sampleRate: convertAudioSampleRate,
            mono: convertAudioMono,
          };
          result = await container.mediaToolsUseCase.convertAudio(
            primary,
            options,
            onProgress,
            controller.signal
          );
          break;
        }
        case 'to-frames': {
          const parsedTimestamp = Math.max(
            0,
            Number.parseFloat(frameTimestamp) || 0
          );
          const parsedInterval = Math.max(
            0.5,
            Number.parseFloat(frameInterval) || 2
          );
          const parsedMaxFrames = Math.max(
            1,
            Math.min(
              MAX_EXTRACTED_FRAMES,
              Number.parseInt(frameMaxFrames, 10) || 10
            )
          );
          const options: VideoToFramesOptions = {
            mode: frameMode,
            format: frameFormat,
            timestampSec: frameMode === 'single' ? parsedTimestamp : undefined,
            intervalSec: frameMode === 'interval' ? parsedInterval : undefined,
            maxFrames: frameMode === 'interval' ? parsedMaxFrames : undefined,
          };
          const framesOut = await container.mediaToolsUseCase.videoToFrames(
            primary,
            options,
            onProgress,
            controller.signal
          );
          if (!isMountedRef.current || controller.signal.aborted) {
            return;
          }
          setFramesBundle(framesOut);
          setInputs([]);
          setProbedDuration(null);
          setPhase('complete');
          return;
        }
      }

      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }

      setMediaResult(result);
      setArtifact(result.artifact);
      setInputs([]);
      setProbedDuration(null);
      setPhase('complete');
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof CancelledError) {
        setPhase('ready');
        return;
      }
      setErrorMessage(
        err instanceof DomainError ? err.message : tv.processFailed
      );
      setPhase('error');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const progressPercent = Math.min(100, Math.max(0, Math.round(progress.ratio * 100)));
  const isUploadStage = phase === 'empty' || phase === 'loading';
  const isConfigureStage = phase === 'ready' || phase === 'error';
  const hasMediaResult =
    phase === 'complete' && Boolean(mediaResult && artifact && downloadUrl);
  const hasFramesResult =
    phase === 'complete' && Boolean(framesResult && framesUrls);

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

  return (
    <section
      id={`panel-video-${mode}`}
      aria-label={modeCopy.heading}
      className="workspace-panel video-tools-workspace"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/video"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; {tv.backLabel}
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--video">
            <ToolIcon id={iconId} />
          </div>
          <div>
            <h1 className="workspace-title">{modeCopy.heading}</h1>
            <p className="workspace-desc">{modeCopy.subtitle}</p>
          </div>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        className="file-input-hidden"
        aria-hidden="true"
        tabIndex={-1}
        multiple={isMergeMode}
        accept={acceptAttr}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleLoadFiles(e.target.files, isMergeMode && inputs.length > 0);
          }
          e.target.value = '';
        }}
      />

      {phase === 'processing' && (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={
              progress.stage === 'preparing'
                ? tv.loadingEngineTitle
                : tv.processingTitle
            }
            subtitle={
              progress.stage === 'preparing'
                ? tv.loadingEngineSubtitle
                : fmt(tv.progressLabel, { percent: progressPercent })
            }
            percent={progressPercent}
            onCancel={handleCancel}
            motionPaused={motionPaused}
          />
        </div>
      )}

      {hasMediaResult && mediaResult && artifact && downloadUrl && (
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
                {mediaResult.stats.targetSizeMet && (
                  <span className="target-size-badge target-size-badge--met">
                    {tts.metBadge}
                  </span>
                )}
                <span className="workflow-result-badge">
                  {mediaResult.stats.savedPercent > 0
                    ? fmt(tcc.savedBadge, { percent: mediaResult.stats.savedPercent })
                    : t.common.done}
                </span>
              </div>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">{tv.readyTitle}</h2>
              <p className="workflow-result-summary">
                <strong>{artifact.fileName}</strong> ({formatBytes(artifact.sizeBytes)})
              </p>

              <div className="state-panel compress-result-panel">
                <div className="state-heading-row">
                  <span className="control-label">{tcc.sizeComparisonLabel}</span>
                  <strong>
                    {mediaResult.stats.savedBytes > 0
                      ? fmt(tcc.savedSummary, {
                          bytes: formatBytes(mediaResult.stats.savedBytes),
                          percent: mediaResult.stats.savedPercent,
                        })
                      : formatBytes(mediaResult.stats.outputBytes)}
                  </strong>
                </div>
                <p className="control-help">
                  {tcc.beforeLabel}{' '}
                  <strong>{formatBytes(mediaResult.stats.originalBytes)}</strong> &rarr;{' '}
                  {tcc.afterLabel}{' '}
                  <strong>{formatBytes(mediaResult.stats.outputBytes)}</strong>
                </p>
                {mediaResult.stats.targetSizeBytes !== undefined &&
                  !mediaResult.stats.targetSizeMet && (
                    <p className="control-help target-size-note">
                      {tts.bestEffortNote}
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
                  href={downloadUrl}
                  download={artifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, { name: artifact.fileName })}
                </a>
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  {tv.processAnotherButton}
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
                  {tv.backToCategoryButton}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {hasFramesResult && framesResult && framesUrls && (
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
              <span className="workflow-result-badge">{t.common.done}</span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                {framesResult.frameCount > 1
                  ? fmt(tv.videoToFrames.readyPlural, {
                      count: framesResult.frameCount,
                    })
                  : tv.readyTitle}
              </h2>
              <p className="workflow-result-summary">
                <strong>{framesResult.primaryArtifact.fileName}</strong> (
                {formatBytes(framesResult.primaryArtifact.sizeBytes)})
              </p>

              <PrivacyNotice
                variant="done"
                onNavigate={handlePrivacyNavigate}
                className="workflow-privacy-notice"
              />

              <div className="workflow-result-actions">
                <a
                  href={framesUrls.primary}
                  download={framesResult.primaryArtifact.fileName}
                  className="btn-primary download-link workflow-download-btn"
                >
                  {fmt(t.common.downloadFile, {
                    name: framesResult.primaryArtifact.fileName,
                  })}
                </a>
              </div>

              {framesResult.individualArtifacts.length > 1 && (
                <div className="result-list">
                  {framesResult.individualArtifacts.map((item, idx) => (
                    <div key={`${item.fileName}-${idx}`} className="result-row">
                      <div className="result-row-info">
                        <span className="result-row-name">{item.fileName}</span>
                        <span className="result-row-meta">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      </div>
                      <a
                        href={framesUrls.individuals[idx]}
                        download={item.fileName}
                        className="btn-secondary"
                      >
                        {t.common.download}
                      </a>
                    </div>
                  ))}
                </div>
              )}

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  {tv.processAnotherButton}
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
                  {tv.backToCategoryButton}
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
              <ToolIcon id={iconId} className="workflow-upload-icon" />
              <span>{modeCopy.heading}</span>
              <span className="workflow-upload-ext">{extBadge}</span>
            </div>
          </div>

          <Stage3D
            mode="empty"
            formatTag={modeCopy.stageTag}
            title={t.convert.noFileLoaded}
            metaLeft={t.common.ready}
            metaRight={isAudioMode ? 'AUDIO' : 'VIDEO'}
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
                <span className="dropzone-title">
                  {isAudioMode ? tv.dropAudioTitle : tv.dropVideoTitle}
                </span>
                <span className="dropzone-hint">
                  {mode === 'convert-audio'
                    ? tv.audioConvert.dropHint
                    : isAudioMode
                      ? tv.dropAudioHint
                      : tv.dropVideoHint}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isMergeMode ? t.common.chooseFiles : t.common.chooseFile}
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
              formatTag={modeCopy.stageTag}
              title={
                inputs.length === 1
                  ? inputs[0].name
                  : fmt(tv.mergeQueueTitle, { count: inputs.length })
              }
              metaLeft={formatBytes(totalInputBytes)}
              metaRight={
                probedDuration
                  ? formatDuration(probedDuration)
                  : `${inputs.length} ${t.common.files}`
              }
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
                  void handleLoadFiles(e.dataTransfer.files, isMergeMode);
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
                  {probedDuration
                    ? fmt(tv.metadataSummary, {
                        duration: formatDuration(probedDuration),
                        size: formatBytes(totalInputBytes),
                      })
                    : `${inputs.length} ${t.common.files} | ${formatBytes(totalInputBytes)}`}
                </span>
              </div>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isMergeMode ? tv.mergeAddButton : t.common.replaceFile}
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

            {isMergeMode && inputs.length > 0 && (
              <div className="video-merge-queue">
                <p className="control-help">{tv.mergeQueueHint}</p>
                <div className="result-list">
                  {inputs.map((item, idx) => (
                    <div key={item.id} className="result-row">
                      <div className="result-row-info">
                        <span className="result-row-name">
                          {idx + 1}. {item.name}
                        </span>
                        <span className="result-row-meta">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      </div>
                      <div className="video-queue-actions">
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={idx === 0}
                          aria-label={fmt(t.common.moveUpAria, { name: item.name })}
                          onClick={() => handleMoveItem(idx, -1)}
                        >
                          &uarr;
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={idx === inputs.length - 1}
                          aria-label={fmt(t.common.moveDownAria, { name: item.name })}
                          onClick={() => handleMoveItem(idx, 1)}
                        >
                          &darr;
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          aria-label={fmt(t.common.removeItemAria, { name: item.name })}
                          onClick={() => handleRemoveInput(item.id)}
                        >
                          {t.common.remove}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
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
                  <h3 className="state-title">{tv.processFailed}</h3>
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
            {mode === 'compress' && (
              <>
                <div className="control-group">
                  <label htmlFor="video-crf-slider" className="control-label">
                    {fmt(tv.crfLabel, { crf })}
                  </label>
                  <input
                    id="video-crf-slider"
                    type="range"
                    min={18}
                    max={35}
                    step={1}
                    value={crf}
                    onChange={(e) => setCrf(Number(e.target.value))}
                    className="range-slider"
                  />
                  <p className="control-help">{tv.crfHint}</p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.resolutionLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.resolutionLabel}>
                    {RESOLUTIONS.map((res) => (
                      <button
                        key={res}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={resolution === res}
                        onClick={() => setResolution(res)}
                      >
                        {res === 'original' ? tv.resolutionOriginal : `${res}p`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.fpsLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.fpsLabel}>
                    {FPS_OPTIONS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={fps === f}
                        onClick={() => setFps(f)}
                      >
                        {f === 'original' ? tv.fpsOriginal : `${f} FPS`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.codecLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.codecLabel}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={codec === 'h264'}
                      onClick={() => setCodec('h264')}
                    >
                      H.264
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={codec === 'vp9'}
                      onClick={() => setCodec('vp9')}
                    >
                      VP9
                    </button>
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{t.compress.pdf.presetLabel}</span>
                  <div className="segmented" role="group" aria-label={t.compress.pdf.presetLabel}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={preset === 'fast'}
                      onClick={() => setPreset('fast')}
                    >
                      {t.compress.pdf.presetLow}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={preset === 'medium'}
                      onClick={() => setPreset('medium')}
                    >
                      {t.compress.pdf.presetRecommended}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={preset === 'slow'}
                      onClick={() => setPreset('slow')}
                    >
                      {t.compress.pdf.presetExtreme}
                    </button>
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.audioBitrateLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.audioBitrateLabel}>
                    {VIDEO_AUDIO_BITRATES.map((br) => (
                      <button
                        key={br}
                        type="button"
                        className="segmented-btn"
                        disabled={removeAudio}
                        aria-pressed={videoAudioBitrate === br}
                        onClick={() => setVideoAudioBitrate(br)}
                      >
                        {br === 'original' ? tv.resolutionOriginal : `${br}k`}
                      </button>
                    ))}
                  </div>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={removeAudio}
                      onChange={(e) => setRemoveAudio(e.target.checked)}
                    />
                    <span>{t.youtube.muteAudio}</span>
                  </label>
                </div>

                <hr className="control-divider" />

                {renderTargetSizeControl()}
              </>
            )}

            {mode === 'convert' && (
              <div className="control-group">
                <span className="control-label">{tv.outputFormatLabel}</span>
                <div className="segmented" role="group" aria-label={tv.outputFormatLabel}>
                  {VIDEO_CONTAINERS.map((fmtOpt) => (
                    <button
                      key={fmtOpt}
                      type="button"
                      className="segmented-btn"
                      aria-pressed={targetContainer === fmtOpt}
                      onClick={() => setTargetContainer(fmtOpt)}
                    >
                      {fmtOpt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === 'trim' && (
              <>
                <div className="video-time-grid">
                  <div className="control-group">
                    <label htmlFor="trim-start-sec" className="control-label">
                      {tv.startTimeLabel}
                    </label>
                    <input
                      id="trim-start-sec"
                      type="number"
                      min={0}
                      step="0.5"
                      className="text-input"
                      value={trimStartSec}
                      onChange={(e) => setTrimStartSec(e.target.value)}
                    />
                  </div>
                  <div className="control-group">
                    <label htmlFor="trim-end-sec" className="control-label">
                      {tv.endTimeLabel}
                    </label>
                    <input
                      id="trim-end-sec"
                      type="number"
                      min={0.5}
                      step="0.5"
                      className="text-input"
                      value={trimEndSec}
                      onChange={(e) => setTrimEndSec(e.target.value)}
                    />
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.trimModeLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.trimModeLabel}>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={!trimPrecise}
                      onClick={() => setTrimPrecise(false)}
                    >
                      {tv.trimModeFast}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={trimPrecise}
                      onClick={() => setTrimPrecise(true)}
                    >
                      {tv.trimModeAccurate}
                    </button>
                  </div>
                  <p className="control-help">{tv.trimModeHint}</p>
                </div>
              </>
            )}

            {mode === 'to-audio' && (
              <>
                <div className="control-group">
                  <span className="control-label">{tv.extractAudioFormatLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.extractAudioFormatLabel}>
                    {EXTRACT_AUDIO_FORMATS.map((fmtOpt) => (
                      <button
                        key={fmtOpt}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={extractFormat === fmtOpt}
                        onClick={() => setExtractFormat(fmtOpt)}
                      >
                        {fmtOpt.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.audioBitrateLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.audioBitrateLabel}>
                    {EXTRACT_AUDIO_BITRATES.map((br) => (
                      <button
                        key={br}
                        type="button"
                        className="segmented-btn"
                        disabled={extractFormat === 'wav'}
                        aria-pressed={extractBitrate === br}
                        onClick={() => setExtractBitrate(br)}
                      >
                        {br} kbps
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {mode === 'to-gif' && (
              <>
                <div className="video-time-grid">
                  <div className="control-group">
                    <label htmlFor="gif-start-sec" className="control-label">
                      {tv.startTimeLabel}
                    </label>
                    <input
                      id="gif-start-sec"
                      type="number"
                      min={0}
                      step="0.5"
                      className="text-input"
                      value={gifStartSec}
                      onChange={(e) => setGifStartSec(e.target.value)}
                    />
                  </div>
                  <div className="control-group">
                    <label htmlFor="gif-duration-sec" className="control-label">
                      {tv.endTimeLabel}
                    </label>
                    <input
                      id="gif-duration-sec"
                      type="number"
                      min={1}
                      max={MAX_GIF_DURATION_SEC}
                      step="1"
                      className="text-input"
                      value={gifDurationSec}
                      onChange={(e) => setGifDurationSec(e.target.value)}
                    />
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.gifFpsLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.gifFpsLabel}>
                    {GIF_FPS_OPTIONS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={gifFps === f}
                        onClick={() => setGifFps(f)}
                      >
                        {f} FPS
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.gifWidthLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.gifWidthLabel}>
                    {GIF_WIDTH_OPTIONS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={gifWidthPx === w}
                        onClick={() => setGifWidthPx(w)}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                  <p className="control-help">{tv.gifHint}</p>
                </div>
              </>
            )}

            {mode === 'mute' && (
              <div className="control-group">
                <span className="control-label">{tv.mute.heading}</span>
                <p className="control-help">{tv.muteHint}</p>
              </div>
            )}

            {mode === 'transform' && (
              <>
                <div className="control-group">
                  <span className="control-label">{tv.resolutionLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.resolutionLabel}>
                    {RESOLUTIONS.map((res) => (
                      <button
                        key={res}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={transformRes === res}
                        onClick={() => setTransformRes(res)}
                      >
                        {res === 'original' ? tv.resolutionOriginal : `${res}p`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.rotateLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.rotateLabel}>
                    {ROTATION_OPTIONS.map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={rotateDeg === deg}
                        onClick={() => setRotateDeg(deg)}
                      >
                        {deg === 0 ? tv.rotateNone : `${deg}°`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={flipH}
                      onChange={(e) => setFlipH(e.target.checked)}
                    />
                    <span>{tv.flipHorizontalLabel}</span>
                  </label>
                </div>

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={flipV}
                      onChange={(e) => setFlipV(e.target.checked)}
                    />
                    <span>{tv.flipVerticalLabel}</span>
                  </label>
                </div>
              </>
            )}

            {mode === 'merge' && (
              <div className="control-group">
                <span className="control-label">
                  {fmt(tv.mergeQueueTitle, { count: inputs.length })}
                </span>
                <p className="control-help">{tv.mergeQueueHint}</p>
              </div>
            )}

            {mode === 'compress-audio' && (
              <>
                <div className="control-group">
                  <span className="control-label">{tv.outputFormatLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.outputFormatLabel}>
                    {AUDIO_COMPRESS_FORMATS.map((fmtOpt) => (
                      <button
                        key={fmtOpt}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={audioFormat === fmtOpt}
                        onClick={() => setAudioFormat(fmtOpt)}
                      >
                        {fmtOpt.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.audioBitrateLabel}</span>
                  <div className="segmented" role="group" aria-label={tv.audioBitrateLabel}>
                    {AUDIO_COMPRESS_BITRATES.map((br) => (
                      <button
                        key={br}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={audioBitrate === br}
                        onClick={() => setAudioBitrate(br)}
                      >
                        {br} kbps
                      </button>
                    ))}
                  </div>
                  <p className="control-help">{tv.audioCompressHint}</p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">Sample Rate</span>
                  <div className="segmented" role="group" aria-label="Sample Rate">
                    {SAMPLE_RATE_OPTIONS.map((sr) => (
                      <button
                        key={sr}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={audioSampleRate === sr}
                        onClick={() => setAudioSampleRate(sr)}
                      >
                        {sr === 'original' ? tv.resolutionOriginal : `${sr} Hz`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={audioMono}
                      onChange={(e) => setAudioMono(e.target.checked)}
                    />
                    <span>Mono (1 ch)</span>
                  </label>
                </div>

                <hr className="control-divider" />

                {renderTargetSizeControl()}
              </>
            )}

            {mode === 'convert-audio' && (
              <>
                <div className="control-group">
                  <span className="control-label">{tv.audioConvert.formatLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={tv.audioConvert.formatLabel}
                  >
                    {AUDIO_CONVERT_FORMATS.map((fmtOpt) => (
                      <button
                        key={fmtOpt}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={convertAudioFormat === fmtOpt}
                        onClick={() => setConvertAudioFormat(fmtOpt)}
                      >
                        {fmtOpt.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <p className="control-help">{tv.audioConvert.hint}</p>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">{tv.audioConvert.bitrateLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={tv.audioConvert.bitrateLabel}
                  >
                    {AUDIO_CONVERT_BITRATES.map((br) => (
                      <button
                        key={br}
                        type="button"
                        className="segmented-btn"
                        disabled={
                          convertAudioFormat === 'wav' ||
                          convertAudioFormat === 'flac'
                        }
                        aria-pressed={convertAudioBitrate === br}
                        onClick={() => setConvertAudioBitrate(br)}
                      >
                        {br} kbps
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">
                    {tv.audioConvert.sampleRateLabel}
                  </span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={tv.audioConvert.sampleRateLabel}
                  >
                    {AUDIO_CONVERT_SAMPLE_RATES.map((sr) => (
                      <button
                        key={sr}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={convertAudioSampleRate === sr}
                        onClick={() => setConvertAudioSampleRate(sr)}
                      >
                        {sr === 'original' ? tv.resolutionOriginal : `${sr} Hz`}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={convertAudioMono}
                      onChange={(e) => setConvertAudioMono(e.target.checked)}
                    />
                    <span>Mono (1 ch)</span>
                  </label>
                </div>
              </>
            )}

            {mode === 'to-frames' && (
              <>
                <div className="control-group">
                  <span className="control-label">{tv.videoToFrames.modeLabel}</span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={tv.videoToFrames.modeLabel}
                  >
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={frameMode === 'single'}
                      onClick={() => setFrameMode('single')}
                    >
                      {tv.videoToFrames.modeSingle}
                    </button>
                    <button
                      type="button"
                      className="segmented-btn"
                      aria-pressed={frameMode === 'interval'}
                      onClick={() => setFrameMode('interval')}
                    >
                      {tv.videoToFrames.modeInterval}
                    </button>
                  </div>
                </div>

                <hr className="control-divider" />

                {frameMode === 'single' ? (
                  <div className="control-group">
                    <label htmlFor="frame-timestamp-sec" className="control-label">
                      {tv.videoToFrames.timestampLabel}
                    </label>
                    <input
                      id="frame-timestamp-sec"
                      type="number"
                      min={0}
                      step="0.5"
                      className="text-input"
                      value={frameTimestamp}
                      onChange={(e) => setFrameTimestamp(e.target.value)}
                    />
                  </div>
                ) : (
                  <div className="video-time-grid">
                    <div className="control-group">
                      <label htmlFor="frame-interval-sec" className="control-label">
                        {tv.videoToFrames.intervalLabel}
                      </label>
                      <input
                        id="frame-interval-sec"
                        type="number"
                        min={0.5}
                        step="0.5"
                        className="text-input"
                        value={frameInterval}
                        onChange={(e) => setFrameInterval(e.target.value)}
                      />
                    </div>
                    <div className="control-group">
                      <label htmlFor="frame-max-count" className="control-label">
                        {tv.videoToFrames.maxFramesLabel}
                      </label>
                      <input
                        id="frame-max-count"
                        type="number"
                        min={1}
                        max={MAX_EXTRACTED_FRAMES}
                        step="1"
                        className="text-input"
                        value={frameMaxFrames}
                        onChange={(e) => setFrameMaxFrames(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">
                    {tv.videoToFrames.formatLabel}
                  </span>
                  <div
                    className="segmented"
                    role="group"
                    aria-label={tv.videoToFrames.formatLabel}
                  >
                    {FRAME_FORMATS.map((fmtOpt) => (
                      <button
                        key={fmtOpt}
                        type="button"
                        className="segmented-btn"
                        aria-pressed={frameFormat === fmtOpt}
                        onClick={() => setFrameFormat(fmtOpt)}
                      >
                        {fmtOpt.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <p className="control-help">{tv.videoToFrames.hint}</p>
                </div>
              </>
            )}

            <hr className="control-divider" />

            <button
              type="button"
              className="btn-primary controls-cta-full"
              disabled={inputs.length === 0 || (isMergeMode && inputs.length < 2)}
              onClick={() => void handleExecute()}
            >
              {modeCopy.actionButton}
            </button>
          </aside>
        </div>
      )}
    </section>
  );
};
