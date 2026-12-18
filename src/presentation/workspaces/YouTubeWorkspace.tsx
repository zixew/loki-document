import React, { useEffect, useRef, useState } from 'react';
import type {
  YouTubeAudioBitrate,
  YouTubeAudioFormat,
  YouTubeDownloadResult,
  YouTubeMetadata,
  YouTubeMode,
  YouTubeVideoCodec,
  YouTubeVideoContainer,
  YouTubeVideoResolution,
} from '@/domain/entities/YouTubeMedia';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { ToolIcon } from '../components/ToolIcons';

interface YouTubeWorkspaceProps {
  mode: YouTubeMode;
  motionPaused: boolean;
  onBackCategory: () => void;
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
  { value: '64', label: '64 kbps', hint: 'Sangat hemat data, cocok untuk rekaman suara atau podcast.' },
  { value: '128', label: '128 kbps', hint: 'Ukuran ringkas dengan kualitas standar untuk pemutaran harian.' },
  { value: '192', label: '192 kbps', hint: 'Keseimbangan ideal antara kejernihan audio dan ukuran berkas.' },
  { value: '256', label: '256 kbps', hint: 'Kualitas tinggi mendekati sumber asli untuk pemutar audio.' },
  { value: '320', label: '320 kbps', hint: 'Bitrate maksimum untuk detail suara dan musik terbaik.' },
];

const VIDEO_RESOLUTIONS: Array<{ value: YouTubeVideoResolution; label: string }> = [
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

const VIDEO_CONTAINERS: Array<{ value: YouTubeVideoContainer; label: string }> = [
  { value: 'mp4', label: 'MP4' },
  { value: 'webm', label: 'WebM' },
];

export const YouTubeWorkspace: React.FC<YouTubeWorkspaceProps> = ({
  mode,
  motionPaused,
  onBackCategory,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [metadata, setMetadata] = useState<YouTubeMetadata | null>(null);
  const [isCheckingMetadata, setIsCheckingMetadata] = useState(false);

  const [audioFormat, setAudioFormat] = useState<YouTubeAudioFormat>('mp3');
  const [audioBitrate, setAudioBitrate] = useState<YouTubeAudioBitrate>('192');
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [trimStart, setTrimStart] = useState('');
  const [trimEnd, setTrimEnd] = useState('');

  const [videoResolution, setVideoResolution] =
    useState<YouTubeVideoResolution>('1080');
  const [videoCodec, setVideoCodec] = useState<YouTubeVideoCodec>('h264');
  const [videoContainer, setVideoContainer] =
    useState<YouTubeVideoContainer>('mp4');
  const [muteAudio, setMuteAudio] = useState(false);

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadResult, setDownloadResult] =
    useState<YouTubeDownloadResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const metadataAbortRef = useRef<AbortController | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      metadataAbortRef.current?.abort();
      downloadAbortRef.current?.abort();
    };
  }, []);

  const isMp3 = mode === 'mp3';
  const selectedBitrateInfo =
    AUDIO_BITRATES.find((item) => item.value === audioBitrate) ??
    AUDIO_BITRATES[2];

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
      setMetadata(info);
    } catch (error) {
      if (error instanceof CancelledError) {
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
      }
      setIsCheckingMetadata(false);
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
        isMp3
          ? {
              url: urlInput,
              mode: 'mp3',
              audioFormat,
              audioBitrate,
              includeMetadata,
              trimStart: trimStart.trim() || undefined,
              trimEnd: trimEnd.trim() || undefined,
            }
          : {
              url: urlInput,
              mode: 'mp4',
              videoResolution,
              videoCodec,
              videoContainer,
              muteAudio,
            },
        controller.signal
      );
      setDownloadResult(result);
    } catch (error) {
      if (error instanceof CancelledError) {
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
      }
      setIsDownloading(false);
    }
  };

  const handleCancelDownload = () => {
    downloadAbortRef.current?.abort();
    setIsDownloading(false);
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
                ? 'Tempel tautan YouTube, periksa pratinjau video, lalu atur format audio dan bitrate sebelum mengunduh.'
                : 'Tempel tautan YouTube, periksa pratinjau video, lalu pilih resolusi, codec, dan kontainer video.'}
            </p>
          </div>
        </div>
      </header>

      {isDownloading ? (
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
      ) : downloadResult ? (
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
                Berkas <strong>{downloadResult.filename}</strong> telah disiapkan dari tautan YouTube yang Anda masukkan.
              </p>

              <div className="workflow-result-actions">
                <a
                  href={downloadResult.downloadUrl}
                  download={downloadResult.filename}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary workflow-download-btn"
                >
                  {isMp3 ? 'Unduh Berkas Audio' : 'Unduh Berkas Video'}
                </a>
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
            <form className="youtube-url-form" onSubmit={handleCheckMetadata}>
              <div className="youtube-url-field">
                <label htmlFor="youtube-url-input" className="control-label">
                  Tautan Video YouTube
                </label>
                <div className="youtube-url-row">
                  <input
                    id="youtube-url-input"
                    type="url"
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
                  Mendukung youtube.com/watch, youtu.be, youtube.com/shorts, dan music.youtube.com.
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
                  <h2 className="youtube-preview-title">{metadata.title}</h2>
                  <p className="youtube-preview-author">
                    Kanal: {metadata.authorName}
                  </p>
                </div>
              </div>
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
                      onChange={(e) => setIncludeMetadata(e.target.checked)}
                    />
                    <span>Sertakan Sampul &amp; Metadata</span>
                  </label>
                  <p className="control-help">
                    Menyematkan judul lagu, nama kanal, dan gambar sampul pada berkas audio jika didukung.
                  </p>
                </div>

                <div className="control-group">
                  <label htmlFor="yt-trim-start" className="control-label">
                    Potong Durasi: Mulai (opsional)
                  </label>
                  <input
                    id="yt-trim-start"
                    type="text"
                    className="text-input"
                    placeholder="00:15"
                    value={trimStart}
                    onChange={(e) => setTrimStart(e.target.value)}
                  />
                </div>

                <div className="control-group">
                  <label htmlFor="yt-trim-end" className="control-label">
                    Potong Durasi: Selesai (opsional)
                  </label>
                  <input
                    id="yt-trim-end"
                    type="text"
                    className="text-input"
                    placeholder="02:30"
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(e.target.value)}
                  />
                  <p className="control-help">
                    Gunakan format MM:SS atau HH:MM:SS. Kosongkan untuk mengunduh durasi penuh.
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

                <div className="control-group">
                  <label htmlFor="yt-video-container" className="control-label">
                    Kontainer Berkas
                  </label>
                  <select
                    id="yt-video-container"
                    className="select-input"
                    value={videoContainer}
                    onChange={(e) =>
                      setVideoContainer(e.target.value as YouTubeVideoContainer)
                    }
                  >
                    {VIDEO_CONTAINERS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-group">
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
                      onClick={() => setMuteAudio(false)}
                    >
                      Dengan Audio
                    </button>
                    <button
                      type="button"
                      className="category-pill"
                      aria-pressed={muteAudio}
                      onClick={() => setMuteAudio(true)}
                    >
                      Tanpa Suara
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="youtube-cta-row">
              <button
                type="button"
                className="btn-primary controls-cta-full"
                disabled={!urlInput.trim() || isCheckingMetadata}
                onClick={handleRequestDownload}
              >
                {isMp3 ? 'Unduh MP3' : 'Unduh MP4'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
