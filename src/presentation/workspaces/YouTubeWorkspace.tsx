import React, { useEffect, useRef, useState } from 'react';
import type {
  YouTubeAudioBitrate,
  YouTubeAudioFormat,
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
  YouTubeMode,
  YouTubeVideoCodec,
  YouTubeVideoResolution,
} from '@/domain/entities/YouTubeMedia';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { fetchYouTubePlaylistUseCase } from '@/infrastructure/di/youtubeContainer';
import { GeneralLoader } from '../components/GeneralLoader';
import { ToolIcon } from '../components/ToolIcons';

interface YouTubeWorkspaceProps {
  mode: YouTubeMode;
  motionPaused: boolean;
  onBackCategory: () => void;
}

type InputMode = 'single' | 'bulk';
type BulkItemStatus = 'pending' | 'processing' | 'ready' | 'error';

interface BulkQueueItem {
  metadata: YouTubeMetadata;
  selected: boolean;
  status: BulkItemStatus;
  downloadResult?: YouTubeDownloadResult;
  errorReason?: string;
}

const AUDIO_FORMATS: Array<{ value: YouTubeAudioFormat; label: string }> = [
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A' },
  { value: 'wav', label: 'WAV' },
  { value: 'ogg', label: 'OGG' },
];

const AUDIO_BITRATES: Array<{
  value: YouTubeAudioBitrate;
  label: string;
  hint: string;
}> = [
  {
    value: '64',
    label: '64 kbps',
    hint: 'Sangat hemat data, cocok untuk rekaman suara atau podcast.',
  },
  {
    value: '128',
    label: '128 kbps',
    hint: 'Ukuran ringkas dengan kualitas standar untuk pemutaran harian.',
  },
  {
    value: '192',
    label: '192 kbps',
    hint: 'Keseimbangan ideal antara kejernihan audio dan ukuran berkas.',
  },
  {
    value: '256',
    label: '256 kbps',
    hint: 'Kualitas tinggi mendekati sumber asli untuk pemutar audio.',
  },
  {
    value: '320',
    label: '320 kbps',
    hint: 'Bitrate maksimum untuk detail suara dan musik terbaik.',
  },
];

const VIDEO_RESOLUTIONS: Array<{
  value: YouTubeVideoResolution;
  label: string;
}> = [
  { value: '360', label: '360p' },
  { value: '480', label: '480p' },
  { value: '720', label: '720p HD' },
  { value: '1080', label: '1080p Full HD' },
  { value: '1440', label: '1440p 2K' },
  { value: '2160', label: '2160p 4K' },
];

const VIDEO_CODECS: Array<{ value: YouTubeVideoCodec; label: string }> = [
  { value: 'h264', label: 'H.264' },
  { value: 'vp9', label: 'VP9' },
  { value: 'av1', label: 'AV1' },
];

const STATUS_LABELS: Record<BulkItemStatus, string> = {
  pending: 'Menunggu',
  processing: 'Memproses',
  ready: 'Siap Unduh',
  error: 'Gagal',
};

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const YouTubeWorkspace: React.FC<YouTubeWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
}) => {
  const [inputMode, setInputMode] = useState<InputMode>('single');

  const [urlInput, setUrlInput] = useState('');
  const [metadata, setMetadata] = useState<YouTubeMetadata | null>(null);
  const [isCheckingMetadata, setIsCheckingMetadata] = useState(false);

  const [bulkInput, setBulkInput] = useState('');
  const [bulkTitle, setBulkTitle] = useState<string | null>(null);
  const [bulkQueue, setBulkQueue] = useState<BulkQueueItem[]>([]);
  const [bulkWarnings, setBulkWarnings] = useState<string[]>([]);
  const [isLoadingBulk, setIsLoadingBulk] = useState(false);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [queueProcessedCount, setQueueProcessedCount] = useState(0);
  const [queueTotalCount, setQueueTotalCount] = useState(0);

  const [audioFormat, setAudioFormat] = useState<YouTubeAudioFormat>('mp3');
  const [audioBitrate, setAudioBitrate] = useState<YouTubeAudioBitrate>('192');
  const [includeMetadata, setIncludeMetadata] = useState(true);

  const [videoResolution, setVideoResolution] =
    useState<YouTubeVideoResolution>('1080');
  const [videoCodec, setVideoCodec] = useState<YouTubeVideoCodec>('h264');
  const [muteAudio, setMuteAudio] = useState(false);

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadResult, setDownloadResult] =
    useState<YouTubeDownloadResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const metadataAbortRef = useRef<AbortController | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const bulkLoadAbortRef = useRef<AbortController | null>(null);
  const bulkQueueAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      metadataAbortRef.current?.abort();
      metadataAbortRef.current = null;
      downloadAbortRef.current?.abort();
      downloadAbortRef.current = null;
      bulkLoadAbortRef.current?.abort();
      bulkLoadAbortRef.current = null;
      bulkQueueAbortRef.current?.abort();
      bulkQueueAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    bulkQueueAbortRef.current?.abort();
    bulkQueueAbortRef.current = null;
    setIsDownloading(false);
    setDownloadResult(null);
    setIsProcessingQueue(false);
    setQueueProcessedCount(0);
    setQueueTotalCount(0);
    setErrorMessage(null);
    setBulkQueue((prev) =>
      prev.map((item) => ({
        ...item,
        status: 'pending',
        downloadResult: undefined,
        errorReason: undefined,
      }))
    );
  }, [mode]);

  const isMp3 = mode === 'mp3';
  const selectedBitrateInfo =
    AUDIO_BITRATES.find((item) => item.value === audioBitrate) ??
    AUDIO_BITRATES[2];

  const selectedQueueCount = bulkQueue.filter((item) => item.selected).length;
  const readyQueueCount = bulkQueue.filter(
    (item) => item.status === 'ready'
  ).length;
  const queueProgressPercent =
    queueTotalCount > 0
      ? Math.round((queueProcessedCount / queueTotalCount) * 100)
      : 0;

  const buildDownloadRequest = (targetUrl: string): YouTubeDownloadRequest =>
    isMp3
      ? {
          url: targetUrl,
          mode: 'mp3',
          audioFormat,
          audioBitrate,
          includeMetadata,
        }
      : {
          url: targetUrl,
          mode: 'mp4',
          videoResolution,
          videoCodec,
          muteAudio,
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

  const handleSwitchInputMode = (nextMode: InputMode) => {
    if (nextMode === inputMode || isProcessingQueue) {
      return;
    }
    setErrorMessage(null);
    setDownloadResult(null);
    setInputMode(nextMode);
  };

  const handleCheckMetadata = async (
    event?: React.FormEvent<HTMLFormElement>
  ) => {
    event?.preventDefault();
    setErrorMessage(null);
    setDownloadResult(null);

    metadataAbortRef.current?.abort();
    const controller = new AbortController();
    metadataAbortRef.current = controller;

    setIsCheckingMetadata(true);
    try {
      const info = await container.fetchYouTubeMetadataUseCase.execute(
        urlInput,
        controller.signal
      );
      if (isMountedRef.current && metadataAbortRef.current === controller) {
        setMetadata(info);
      }
    } catch (error) {
      if (error instanceof CancelledError || !isMountedRef.current) {
        return;
      }
      setMetadata(null);
      if (error instanceof DomainError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Gagal memeriksa tautan YouTube. Coba ulangi.');
      }
    } finally {
      if (metadataAbortRef.current === controller) {
        metadataAbortRef.current = null;
        if (isMountedRef.current) {
          setIsCheckingMetadata(false);
        }
      }
    }
  };

  const handleRequestDownload = async () => {
    setErrorMessage(null);
    setDownloadResult(null);

    downloadAbortRef.current?.abort();
    const controller = new AbortController();
    downloadAbortRef.current = controller;

    setIsDownloading(true);
    try {
      const result = await container.requestYouTubeDownloadUseCase.execute(
        buildDownloadRequest(urlInput),
        controller.signal
      );
      if (isMountedRef.current && downloadAbortRef.current === controller) {
        setDownloadResult(result);
      }
    } catch (error) {
      if (error instanceof CancelledError || !isMountedRef.current) {
        return;
      }
      if (error instanceof DomainError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Gagal memproses permintaan unduh YouTube.');
      }
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
        if (isMountedRef.current) {
          setIsDownloading(false);
        }
      }
    }
  };

  const handleCancelDownload = () => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    setIsDownloading(false);
  };

  const handleLoadBulkList = async (
    event?: React.FormEvent<HTMLFormElement>
  ) => {
    event?.preventDefault();
    setErrorMessage(null);
    setBulkWarnings([]);

    bulkLoadAbortRef.current?.abort();
    const controller = new AbortController();
    bulkLoadAbortRef.current = controller;

    setIsLoadingBulk(true);
    try {
      const result = await fetchYouTubePlaylistUseCase.execute(
        bulkInput,
        controller.signal
      );
      if (!isMountedRef.current || bulkLoadAbortRef.current !== controller) {
        return;
      }

      setBulkTitle(result.playlistTitle);
      setBulkQueue(
        result.items.map((item) => ({
          metadata: item,
          selected: true,
          status: 'pending',
        }))
      );

      const warnings: string[] = [];
      if (result.invalidLines.length > 0) {
        warnings.push(
          `${result.invalidLines.length} baris dilewati karena bukan tautan YouTube yang valid.`
        );
      }
      if (result.failedItems.length > 0) {
        warnings.push(
          `${result.failedItems.length} video gagal diambil metadatanya (mungkin privat atau tidak tersedia).`
        );
      }
      setBulkWarnings(warnings);
    } catch (error) {
      if (error instanceof CancelledError || !isMountedRef.current) {
        return;
      }
      setBulkTitle(null);
      setBulkQueue([]);
      if (error instanceof DomainError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Gagal memuat daftar video YouTube. Coba ulangi.');
      }
    } finally {
      if (bulkLoadAbortRef.current === controller) {
        bulkLoadAbortRef.current = null;
        if (isMountedRef.current) {
          setIsLoadingBulk(false);
        }
      }
    }
  };

  const handleToggleQueueItem = (videoId: string) => {
    if (isProcessingQueue) {
      return;
    }
    setBulkQueue((prev) =>
      prev.map((item) =>
        item.metadata.videoId === videoId
          ? { ...item, selected: !item.selected }
          : item
      )
    );
  };

  const handleSelectAllQueue = (selected: boolean) => {
    if (isProcessingQueue) {
      return;
    }
    setBulkQueue((prev) => prev.map((item) => ({ ...item, selected })));
  };

  const handleRemoveQueueItem = (videoId: string) => {
    if (isProcessingQueue) {
      return;
    }
    setBulkQueue((prev) =>
      prev.filter((item) => item.metadata.videoId !== videoId)
    );
  };

  const handleProcessBulkQueue = async () => {
    const selectedItems = bulkQueue.filter((item) => item.selected);
    if (selectedItems.length === 0) {
      setErrorMessage('Pilih minimal satu video di antrean untuk diproses.');
      return;
    }

    setErrorMessage(null);
    bulkQueueAbortRef.current?.abort();
    const controller = new AbortController();
    bulkQueueAbortRef.current = controller;

    const selectedIdSet = new Set(
      selectedItems.map((item) => item.metadata.videoId)
    );

    setBulkQueue((prev) =>
      prev.map((item) =>
        selectedIdSet.has(item.metadata.videoId)
          ? {
              ...item,
              status: 'pending',
              downloadResult: undefined,
              errorReason: undefined,
            }
          : item
      )
    );

    setIsProcessingQueue(true);
    setQueueProcessedCount(0);
    setQueueTotalCount(selectedItems.length);

    try {
      let completed = 0;

      for (const item of selectedItems) {
        if (controller.signal.aborted || !isMountedRef.current) {
          break;
        }

        const currentVideoId = item.metadata.videoId;
        setBulkQueue((prev) =>
          prev.map((entry) =>
            entry.metadata.videoId === currentVideoId
              ? { ...entry, status: 'processing', errorReason: undefined }
              : entry
          )
        );

        try {
          const result = await container.requestYouTubeDownloadUseCase.execute(
            buildDownloadRequest(item.metadata.url),
            controller.signal
          );
          if (!isMountedRef.current || controller.signal.aborted) {
            break;
          }
          setBulkQueue((prev) =>
            prev.map((entry) =>
              entry.metadata.videoId === currentVideoId
                ? {
                    ...entry,
                    status: 'ready',
                    downloadResult: result,
                    errorReason: undefined,
                  }
                : entry
            )
          );
        } catch (error) {
          if (
            error instanceof CancelledError ||
            controller.signal.aborted ||
            !isMountedRef.current
          ) {
            if (isMountedRef.current) {
              setBulkQueue((prev) =>
                prev.map((entry) =>
                  entry.metadata.videoId === currentVideoId
                    ? { ...entry, status: 'pending' }
                    : entry
                )
              );
            }
            break;
          }

          const reason =
            error instanceof DomainError
              ? error.message
              : 'Gagal memproses unduhan video.';

          setBulkQueue((prev) =>
            prev.map((entry) =>
              entry.metadata.videoId === currentVideoId
                ? {
                    ...entry,
                    status: 'error',
                    downloadResult: undefined,
                    errorReason: reason,
                  }
                : entry
            )
          );
        }

        completed += 1;
        if (isMountedRef.current) {
          setQueueProcessedCount(completed);
        }
      }
    } finally {
      if (bulkQueueAbortRef.current === controller) {
        bulkQueueAbortRef.current = null;
        if (isMountedRef.current) {
          setIsProcessingQueue(false);
        }
      }
    }
  };

  const handleCancelBulkQueue = () => {
    bulkQueueAbortRef.current?.abort();
    bulkQueueAbortRef.current = null;
    setIsProcessingQueue(false);
    setBulkQueue((prev) =>
      prev.map((item) =>
        item.status === 'processing' ? { ...item, status: 'pending' } : item
      )
    );
  };

  const handleReset = () => {
    setDownloadResult(null);
    setErrorMessage(null);
  };

  return (
    <section
      id={`panel-youtube-${mode}`}
      aria-label={isMp3 ? 'Unduh YouTube ke MP3' : 'Unduh YouTube ke MP4'}
      className="workspace-panel youtube-workspace"
    >
      <header className="tool-page-header">
        <a
          href="/kategori/youtube"
          className="icon-btn tool-page-back"
          onClick={handleBackClick}
        >
          &larr; Kategori YouTube
        </a>
        <div className="tool-page-title-row">
          <div className="tool-icon-frame tool-page-icon-frame tool-icon-frame--youtube">
            <ToolIcon id={isMp3 ? 'youtube-mp3' : 'youtube-mp4'} />
          </div>
          <div>
            <h1 className="workspace-title">
              {isMp3 ? 'Unduh YouTube ke MP3' : 'Unduh YouTube ke MP4'}
            </h1>
            <p className="workspace-desc">
              {isMp3
                ? 'Tempel satu tautan, daftar tautan, atau playlist YouTube, lalu atur format audio dan bitrate sebelum mengunduh.'
                : 'Tempel satu tautan, daftar tautan, atau playlist YouTube, lalu pilih resolusi, codec, dan mode audio video.'}
            </p>
          </div>
        </div>
      </header>

      {isDownloading && inputMode === 'single' ? (
        <div className="workflow-focused-stage">
          <GeneralLoader
            variant="focused"
            title={
              isMp3
                ? 'Menyiapkan aliran audio YouTube...'
                : 'Menyiapkan aliran video YouTube...'
            }
            subtitle="Menghubungi mesin ekstraksi media di server untuk membuat tautan unduhan langsung."
            onCancel={handleCancelDownload}
            motionPaused={motionPaused}
          />
        </div>
      ) : downloadResult && inputMode === 'single' ? (
        <div className="workflow-result-stage">
          <div className="surface-pane workflow-result-card">
            <div className="workflow-result-top">
              <button
                type="button"
                className="workflow-back-circle"
                onClick={handleReset}
                aria-label="Kembali ke pengaturan YouTube"
              >
                &larr;
              </button>
              <span className="workflow-result-badge">
                {downloadResult.qualityLabel}
              </span>
            </div>

            <div className="workflow-result-body">
              <h2 className="workflow-result-title">
                {isMp3 ? 'Audio siap diunduh' : 'Video siap diunduh'}
              </h2>
              <p className="workflow-result-summary">
                Berkas <strong>{downloadResult.filename}</strong> telah
                disiapkan dari tautan YouTube yang Anda masukkan.
              </p>

              <div className="workflow-result-actions">
                {isSafeHttpUrl(downloadResult.downloadUrl) ? (
                  <a
                    href={downloadResult.downloadUrl}
                    download={downloadResult.filename}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary workflow-download-btn"
                  >
                    {isMp3 ? 'Unduh Berkas Audio' : 'Unduh Berkas Video'}
                  </a>
                ) : (
                  <div className="error-banner" role="alert">
                    Tautan unduhan tidak valid atau tidak aman. Silakan ulangi
                    permintaan.
                  </div>
                )}
              </div>

              <div className="workflow-result-secondary">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                >
                  Ubah Pengaturan
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="youtube-workbench">
          <div className="surface-pane youtube-url-card">
            <div
              role="group"
              aria-label="Mode input YouTube"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 'var(--space-2)',
                marginBottom: 'var(--space-4)',
              }}
            >
              <button
                type="button"
                className="category-pill"
                aria-pressed={inputMode === 'single'}
                disabled={isProcessingQueue}
                onClick={() => handleSwitchInputMode('single')}
              >
                Satu Tautan
              </button>
              <button
                type="button"
                className="category-pill"
                aria-pressed={inputMode === 'bulk'}
                disabled={isProcessingQueue}
                onClick={() => handleSwitchInputMode('bulk')}
              >
                Massal / Playlist
              </button>
            </div>

            {inputMode === 'single' ? (
              <>
                <form
                  className="youtube-url-form"
                  onSubmit={handleCheckMetadata}
                >
                  <div className="youtube-url-field">
                    <label
                      htmlFor="youtube-url-input"
                      className="control-label"
                    >
                      Tautan Video YouTube
                    </label>
                    <div className="youtube-url-row">
                      <input
                        id="youtube-url-input"
                        type="text"
                        inputMode="url"
                        className="text-input youtube-url-input"
                        placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/..."
                        value={urlInput}
                        onChange={(e) => {
                          setUrlInput(e.target.value);
                          if (errorMessage) {
                            setErrorMessage(null);
                          }
                        }}
                        required
                      />
                      <button
                        type="submit"
                        className="btn-secondary youtube-check-btn"
                        disabled={isCheckingMetadata || !urlInput.trim()}
                      >
                        Periksa Video
                      </button>
                    </div>
                    <p className="control-help">
                      Mendukung youtube.com/watch, youtu.be, youtube.com/shorts,
                      dan music.youtube.com.
                    </p>
                  </div>
                </form>

                {isCheckingMetadata && (
                  <GeneralLoader
                    variant="inline"
                    title="Mengambil metadata video..."
                    subtitle="Memverifikasi judul, kanal, dan gambar pratinjau dari YouTube."
                    motionPaused={motionPaused}
                  />
                )}

                {errorMessage && (
                  <div className="error-banner" role="alert">
                    <strong>Gagal memproses permintaan:</strong> {errorMessage}
                  </div>
                )}

                {metadata && !isCheckingMetadata && (
                  <div className="youtube-preview-card">
                    <div className="youtube-thumb-wrap">
                      <img
                        src={metadata.thumbnailUrl}
                        alt={`Pratinjau video ${metadata.title}`}
                        width={320}
                        height={180}
                        className="youtube-thumb-img"
                      />
                    </div>
                    <div className="youtube-preview-meta">
                      <span className="youtube-preview-id">
                        ID: {metadata.videoId}
                      </span>
                      <h2 className="youtube-preview-title">
                        {metadata.title}
                      </h2>
                      <p className="youtube-preview-author">
                        Kanal: {metadata.authorName}
                      </p>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <form
                  className="youtube-url-form"
                  onSubmit={handleLoadBulkList}
                >
                  <div className="youtube-url-field">
                    <label
                      htmlFor="youtube-bulk-input"
                      className="control-label"
                    >
                      Daftar Tautan Video atau Tautan Playlist YouTube
                    </label>
                    <textarea
                      id="youtube-bulk-input"
                      rows={5}
                      className="text-input"
                      style={{
                        width: '100%',
                        resize: 'vertical',
                        minHeight: '112px',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 'var(--text-sm)',
                      }}
                      placeholder={
                        'Tempel 1 tautan per baris (maks. 25 video), atau tempel 1 tautan playlist:\nhttps://www.youtube.com/playlist?list=...'
                      }
                      value={bulkInput}
                      disabled={isProcessingQueue}
                      onChange={(e) => {
                        setBulkInput(e.target.value);
                        if (errorMessage) {
                          setErrorMessage(null);
                        }
                      }}
                      required
                    />
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 'var(--space-3)',
                        marginTop: 'var(--space-2)',
                      }}
                    >
                      <p className="control-help" style={{ margin: 0 }}>
                        Mendukung playlist publik YouTube atau hingga 25 tautan
                        video sekaligus.
                      </p>
                      <button
                        type="submit"
                        className="btn-secondary"
                        disabled={
                          isLoadingBulk ||
                          isProcessingQueue ||
                          !bulkInput.trim()
                        }
                      >
                        Muat Daftar
                      </button>
                    </div>
                  </div>
                </form>

                {isLoadingBulk && (
                  <GeneralLoader
                    variant="inline"
                    title="Memuat daftar video YouTube..."
                    subtitle="Mengambil judul, kanal, dan pratinjau dari playlist atau tautan yang dimasukkan."
                    motionPaused={motionPaused}
                  />
                )}

                {errorMessage && (
                  <div className="error-banner" role="alert">
                    <strong>Gagal memproses permintaan:</strong> {errorMessage}
                  </div>
                )}

                {bulkWarnings.length > 0 && (
                  <div
                    role="status"
                    style={{
                      marginTop: 'var(--space-3)',
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-secondary)',
                      fontSize: 'var(--text-sm)',
                    }}
                  >
                    {bulkWarnings.map((warning, idx) => (
                      <p
                        key={idx}
                        style={{
                          margin: idx === 0 ? 0 : 'var(--space-1) 0 0 0',
                        }}
                      >
                        {warning}
                      </p>
                    ))}
                  </div>
                )}

                {isProcessingQueue && (
                  <div style={{ marginTop: 'var(--space-4)' }}>
                    <GeneralLoader
                      variant="inline"
                      title={`Memproses antrean (${queueProcessedCount}/${queueTotalCount})...`}
                      subtitle={
                        isMp3
                          ? 'Menyiapkan tautan unduhan audio secara berurutan.'
                          : 'Menyiapkan tautan unduhan video secara berurutan.'
                      }
                      percent={queueProgressPercent}
                      motionPaused={motionPaused}
                    />
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        marginTop: 'var(--space-2)',
                      }}
                    >
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleCancelBulkQueue}
                      >
                        Batalkan Antrean
                      </button>
                    </div>
                  </div>
                )}

                {bulkQueue.length > 0 && !isLoadingBulk && (
                  <div
                    style={{
                      marginTop: 'var(--space-5)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-3)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 'var(--space-2)',
                        paddingBottom: 'var(--space-2)',
                        borderBottom: '1px solid var(--border-hairline)',
                      }}
                    >
                      <div>
                        <h2
                          style={{
                            margin: 0,
                            fontSize: 'var(--text-md)',
                            color: 'var(--ink-primary)',
                          }}
                        >
                          {bulkTitle ?? 'Antrean Video'}
                        </h2>
                        <p
                          style={{
                            margin: 'var(--space-1) 0 0 0',
                            fontSize: 'var(--text-xs)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          {selectedQueueCount} dipilih dari {bulkQueue.length}{' '}
                          video
                          {readyQueueCount > 0
                            ? ` (${readyQueueCount} siap diunduh)`
                            : ''}
                        </p>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 'var(--space-2)',
                        }}
                      >
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={isProcessingQueue}
                          onClick={() => handleSelectAllQueue(true)}
                        >
                          Pilih Semua
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={isProcessingQueue}
                          onClick={() => handleSelectAllQueue(false)}
                        >
                          Hapus Pilihan
                        </button>
                      </div>
                    </div>

                    <ul
                      style={{
                        listStyle: 'none',
                        margin: 0,
                        padding: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--space-3)',
                      }}
                    >
                      {bulkQueue.map((item) => {
                        const { metadata: video, status } = item;
                        const statusColor =
                          status === 'ready'
                            ? 'var(--status-sage)'
                            : status === 'error'
                            ? 'var(--status-error)'
                            : status === 'processing'
                            ? 'var(--accent-vermilion)'
                            : 'var(--ink-secondary)';
                        const statusBg =
                          status === 'ready'
                            ? 'var(--status-sage-bg)'
                            : status === 'error'
                            ? 'var(--status-error-bg)'
                            : status === 'processing'
                            ? 'var(--accent-soft-bg)'
                            : 'var(--bg-elevated)';

                        return (
                          <li
                            key={video.videoId}
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              gap: 'var(--space-3)',
                              padding: 'var(--space-3)',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--border-hairline)',
                              backgroundColor: 'var(--bg-canvas)',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={item.selected}
                              disabled={isProcessingQueue}
                              aria-label={`Pilih ${video.title}`}
                              onChange={() =>
                                handleToggleQueueItem(video.videoId)
                              }
                            />

                            <img
                              src={video.thumbnailUrl}
                              alt={`Pratinjau ${video.title}`}
                              width={120}
                              height={68}
                              style={{
                                width: '120px',
                                height: '68px',
                                objectFit: 'cover',
                                borderRadius: 'var(--radius-sm)',
                                flexShrink: 0,
                                border: '1px solid var(--border-hairline)',
                              }}
                            />

                            <div
                              style={{
                                flex: '1 1 200px',
                                minWidth: 0,
                              }}
                            >
                              <p
                                style={{
                                  margin: 0,
                                  fontWeight: 600,
                                  fontSize: 'var(--text-sm)',
                                  color: 'var(--ink-primary)',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {video.title}
                              </p>
                              <p
                                style={{
                                  margin: 'var(--space-1) 0 0 0',
                                  fontSize: 'var(--text-xs)',
                                  color: 'var(--ink-secondary)',
                                }}
                              >
                                {video.authorName}
                              </p>

                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: 'var(--space-2)',
                                  marginTop: 'var(--space-2)',
                                }}
                              >
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '2px var(--space-2)',
                                    borderRadius: 'var(--radius-sm)',
                                    fontSize: 'var(--text-xs)',
                                    fontWeight: 600,
                                    color: statusColor,
                                    backgroundColor: statusBg,
                                  }}
                                >
                                  {STATUS_LABELS[status]}
                                </span>
                                {status === 'ready' && item.downloadResult && (
                                  <span
                                    style={{
                                      fontSize: 'var(--text-xs)',
                                      color: 'var(--ink-secondary)',
                                    }}
                                  >
                                    {item.downloadResult.qualityLabel}
                                  </span>
                                )}
                              </div>

                              {status === 'error' && item.errorReason && (
                                <p
                                  role="alert"
                                  style={{
                                    margin: 'var(--space-1) 0 0 0',
                                    fontSize: 'var(--text-xs)',
                                    color: 'var(--status-error)',
                                  }}
                                >
                                  {item.errorReason}
                                </p>
                              )}
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 'var(--space-2)',
                                marginLeft: 'auto',
                              }}
                            >
                              {status === 'ready' &&
                                item.downloadResult &&
                                isSafeHttpUrl(
                                  item.downloadResult.downloadUrl
                                ) && (
                                  <a
                                    href={item.downloadResult.downloadUrl}
                                    download={item.downloadResult.filename}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-primary"
                                    style={{
                                      padding:
                                        'var(--space-2) var(--space-3)',
                                      fontSize: 'var(--text-xs)',
                                    }}
                                  >
                                    Unduh
                                  </a>
                                )}

                              <button
                                type="button"
                                className="btn-secondary"
                                disabled={isProcessingQueue}
                                aria-label={`Hapus ${video.title} dari antrean`}
                                onClick={() =>
                                  handleRemoveQueueItem(video.videoId)
                                }
                                style={{
                                  padding: 'var(--space-2) var(--space-3)',
                                  fontSize: 'var(--text-xs)',
                                }}
                              >
                                Hapus
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="surface-pane youtube-settings-card">
            <h2 className="youtube-settings-heading">
              {isMp3 ? 'Pengaturan Audio' : 'Pengaturan Video'}
            </h2>

            {isMp3 ? (
              <div className="youtube-settings-grid">
                <div className="control-group">
                  <label htmlFor="yt-audio-format" className="control-label">
                    Format Audio
                  </label>
                  <select
                    id="yt-audio-format"
                    className="select-input"
                    value={audioFormat}
                    disabled={isProcessingQueue}
                    onChange={(e) =>
                      setAudioFormat(e.target.value as YouTubeAudioFormat)
                    }
                  >
                    {AUDIO_FORMATS.map((fmt) => (
                      <option key={fmt.value} value={fmt.value}>
                        {fmt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-group">
                  <label htmlFor="yt-audio-bitrate" className="control-label">
                    Bitrate Audio
                  </label>
                  <select
                    id="yt-audio-bitrate"
                    className="select-input"
                    value={audioBitrate}
                    disabled={isProcessingQueue}
                    onChange={(e) =>
                      setAudioBitrate(e.target.value as YouTubeAudioBitrate)
                    }
                  >
                    {AUDIO_BITRATES.map((br) => (
                      <option key={br.value} value={br.value}>
                        {br.label}
                      </option>
                    ))}
                  </select>
                  <p className="control-help">{selectedBitrateInfo.hint}</p>
                </div>

                <div className="control-group youtube-settings-full">
                  <label className="youtube-checkbox-row">
                    <input
                      type="checkbox"
                      checked={includeMetadata}
                      disabled={isProcessingQueue}
                      onChange={(e) => setIncludeMetadata(e.target.checked)}
                    />
                    <span>Sertakan Sampul &amp; Metadata</span>
                  </label>
                  <p className="control-help">
                    Menyematkan judul lagu, nama kanal, dan gambar sampul pada
                    berkas audio jika didukung.
                  </p>
                </div>
              </div>
            ) : (
              <div className="youtube-settings-grid">
                <div className="control-group">
                  <label
                    htmlFor="yt-video-resolution"
                    className="control-label"
                  >
                    Resolusi Video
                  </label>
                  <select
                    id="yt-video-resolution"
                    className="select-input"
                    value={videoResolution}
                    disabled={isProcessingQueue}
                    onChange={(e) =>
                      setVideoResolution(
                        e.target.value as YouTubeVideoResolution
                      )
                    }
                  >
                    {VIDEO_RESOLUTIONS.map((res) => (
                      <option key={res.value} value={res.value}>
                        {res.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-group">
                  <label htmlFor="yt-video-codec" className="control-label">
                    Codec Video
                  </label>
                  <select
                    id="yt-video-codec"
                    className="select-input"
                    value={videoCodec}
                    disabled={isProcessingQueue}
                    onChange={(e) =>
                      setVideoCodec(e.target.value as YouTubeVideoCodec)
                    }
                  >
                    {VIDEO_CODECS.map((codec) => (
                      <option key={codec.value} value={codec.value}>
                        {codec.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-group youtube-settings-full">
                  <span className="control-label">Mode Audio</span>
                  <div
                    className="youtube-audio-mode"
                    role="group"
                    aria-label="Mode Audio Video"
                  >
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={!muteAudio}
                      disabled={isProcessingQueue}
                      onClick={() => setMuteAudio(false)}
                    >
                      Dengan Audio
                    </button>
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={muteAudio}
                      disabled={isProcessingQueue}
                      onClick={() => setMuteAudio(true)}
                    >
                      Tanpa Suara
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="youtube-cta-row">
              {inputMode === 'single' ? (
                <button
                  type="button"
                  className="btn-primary controls-cta-full"
                  disabled={!urlInput.trim() || isCheckingMetadata}
                  onClick={handleRequestDownload}
                >
                  {isMp3 ? 'Unduh MP3' : 'Unduh MP4'}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary controls-cta-full"
                  disabled={
                    selectedQueueCount === 0 ||
                    isLoadingBulk ||
                    isProcessingQueue
                  }
                  onClick={handleProcessBulkQueue}
                >
                  {`Proses Antrean (${selectedQueueCount} Video)`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
