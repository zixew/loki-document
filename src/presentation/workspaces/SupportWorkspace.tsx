import React, { useEffect, useRef, useState } from 'react';
import type {
  SupportAttachmentInput,
  SupportCategory,
  SupportFeatureArea,
  SupportTicketDetails,
  SupportTicketSubmissionResult,
} from '@/domain/entities/SupportTicket';
import { DomainError } from '@/domain/errors/DomainError';
import { container } from '@/infrastructure/di/container';
import { GeneralLoader } from '../components/GeneralLoader';
import { formatBytes } from '../utils/fileHelpers';

interface SupportWorkspaceProps {
  motionPaused?: boolean;
  onBackToTools?: () => void;
}

const FEATURE_AREAS: SupportFeatureArea[] = [
  'Konversi & OCR',
  'Editor PDF',
  'Gabung & Pisah',
  'Performa / Lainnya',
];

const CATEGORIES: SupportCategory[] = [
  'Bug / Kendala',
  'Akurasi OCR / Konversi',
  'Tampilan UI / UX',
  'Permintaan Fitur',
];

const RECENT_TICKETS_KEY = 'lokidocument_recent_tickets';
const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_EXT = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'mov',
  'webm',
]);

interface LocalAttachmentItem {
  id: string;
  input: SupportAttachmentInput;
  previewUrl: string | null;
}

function readRecentTickets(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_TICKETS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function saveRecentTicket(ticketId: string): string[] {
  const existing = readRecentTickets().filter((id) => id !== ticketId);
  const next = [ticketId, ...existing].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_TICKETS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Gagal membaca berkas ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function formatDateTimeId(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const SupportWorkspace: React.FC<SupportWorkspaceProps> = ({
  motionPaused = false,
  onBackToTools,
}) => {
  const mountTimeRef = useRef<number>(Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const attachmentsRef = useRef<LocalAttachmentItem[]>([]);
  const isMountedRef = useRef(true);

  const [featureArea, setFeatureArea] = useState<SupportFeatureArea>('Konversi & OCR');
  const [category, setCategory] = useState<SupportCategory>('Bug / Kendala');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [description, setDescription] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [hpWebsite, setHpWebsite] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachmentItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [submitResult, setSubmitResult] =
    useState<SupportTicketSubmissionResult | null>(null);
  const [copiedTicketId, setCopiedTicketId] = useState(false);

  const [trackQuery, setTrackQuery] = useState('');
  const [recentTickets, setRecentTickets] = useState<string[]>(() =>
    typeof window !== 'undefined' ? readRecentTickets() : []
  );
  const [isTracking, setIsTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackedTicket, setTrackedTicket] = useState<SupportTicketDetails | null>(null);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      attachmentsRef.current.forEach((item) => {
        if (item.previewUrl) {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
    };
  }, []);

  const handleAddAttachments = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) {
      return;
    }

    setSubmitError('');
    const nextItems: LocalAttachmentItem[] = [];

    for (const file of incoming) {
      if (attachments.length + nextItems.length >= MAX_ATTACHMENTS) {
        setSubmitError(`Maksimal ${MAX_ATTACHMENTS} berkas lampiran per tiket.`);
        break;
      }

      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!ALLOWED_EXT.has(ext)) {
        setSubmitError(
          `Format "${file.name}" tidak didukung. Gunakan PNG, JPG, WebP, GIF, MP4, MOV, atau WebM.`
        );
        continue;
      }

      if (file.size > MAX_FILE_BYTES) {
        setSubmitError(`Berkas "${file.name}" melebihi batas 4 MB.`);
        continue;
      }

      try {
        const base64 = await fileToBase64(file);
        if (!isMountedRef.current) {
          nextItems.forEach((item) => {
            if (item.previewUrl) {
              URL.revokeObjectURL(item.previewUrl);
            }
          });
          return;
        }
        const isImage = file.type.startsWith('image/');
        nextItems.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          input: {
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            base64,
          },
          previewUrl: isImage ? URL.createObjectURL(file) : null,
        });
      } catch (err) {
        if (isMountedRef.current) {
          setSubmitError(
            err instanceof Error ? err.message : `Gagal memproses ${file.name}.`
          );
        }
      }
    }

    if (!isMountedRef.current) {
      nextItems.forEach((item) => {
        if (item.previewUrl) {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
      return;
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
    }
  };

  const handleRemoveAttachment = (id: string) => {
    const target = attachmentsRef.current.find((item) => item.id === id);
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
    }
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSubmitTicket = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError('');
    setSubmitResult(null);
    setCopiedTicketId(false);
    setIsSubmitting(true);
    setUploadPercent(8);

    try {
      const diagnostics = includeDiagnostics
        ? {
            userAgent: navigator.userAgent,
            language: navigator.language,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            timestamp: new Date().toISOString(),
          }
        : undefined;

      const result = await container.submitSupportTicketUseCase.execute(
        {
          featureArea,
          category,
          title,
          description,
          email: email.trim() || undefined,
          attachments: attachments.map((a) => a.input),
          diagnostics,
          hpWebsite,
          elapsedMs: Date.now() - mountTimeRef.current,
        },
        (pct) => {
          if (isMountedRef.current) {
            setUploadPercent(pct);
          }
        }
      );

      if (!isMountedRef.current) {
        return;
      }

      setSubmitResult(result);
      const updatedRecent = saveRecentTicket(result.ticketId);
      setRecentTickets(updatedRecent);
      setTrackQuery(result.ticketId);

      setTitle('');
      setDescription('');
      attachments.forEach((a) => {
        if (a.previewUrl) {
          URL.revokeObjectURL(a.previewUrl);
        }
      });
      setAttachments([]);
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof DomainError) {
        setSubmitError(err.message);
      } else {
        setSubmitError(
          err instanceof Error ? err.message : 'Gagal mengirim tiket bantuan.'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleCopyTicketId = async (ticketId: string) => {
    try {
      await navigator.clipboard.writeText(ticketId);
      setCopiedTicketId(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTicketId(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setCopiedTicketId(false);
    }
  };

  const handleTrackTicket = async (idOverride?: string) => {
    const query = idOverride ?? trackQuery;
    setTrackError('');
    setTrackedTicket(null);
    setIsTracking(true);

    try {
      const details = await container.trackSupportTicketUseCase.execute(query);
      if (!isMountedRef.current) {
        return;
      }
      setTrackedTicket(details);
      setTrackQuery(details.ticketId);
      setRecentTickets(saveRecentTicket(details.ticketId));
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof DomainError) {
        setTrackError(err.message);
      } else {
        setTrackError(
          err instanceof Error ? err.message : 'Gagal melacak status tiket.'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsTracking(false);
      }
    }
  };

  return (
    <section
      id="panel-support"
      aria-label="Pusat Bantuan dan Layanan Pelanggan"
      className="workspace-panel support-standalone"
    >
      <div className="support-standalone-bar surface-pane">
        <div className="support-standalone-copy">
          <span className="support-kicker">Pusat Bantuan Terpisah</span>
          <h1 className="workspace-title">Bantuan &amp; Layanan Pelanggan</h1>
          <p className="workspace-desc">
            Laporkan kendala teknis, ketepatan OCR, atau ajukan permintaan fitur baru
            dan pantau progres penyelesaian tiket Anda secara langsung.
          </p>
        </div>
        {onBackToTools && (
          <button
            type="button"
            className="btn-secondary support-back-btn"
            onClick={onBackToTools}
          >
            &larr; Semua Alat
          </button>
        )}
      </div>

      <div className="support-grid">
        <form
          className="surface-pane support-form-pane"
          onSubmit={(e) => void handleSubmitTicket(e)}
          noValidate
        >
          <div className="support-card-head">
            <h2 className="dashboard-section-title">Kirim Tiket Bantuan</h2>
            <span className="dashboard-section-count">Respon via ID Tiket</span>
          </div>

          <div className="control-group">
            <span className="control-label">Area Fitur</span>
            <div className="support-pill-row" role="group" aria-label="Area fitur">
              {FEATURE_AREAS.map((area) => (
                <button
                  key={area}
                  type="button"
                  className="chip-btn"
                  aria-pressed={featureArea === area}
                  disabled={isSubmitting}
                  onClick={() => setFeatureArea(area)}
                >
                  {area}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <span className="control-label">Kategori Laporan</span>
            <div className="support-pill-row" role="group" aria-label="Kategori laporan">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className="chip-btn"
                  aria-pressed={category === cat}
                  disabled={isSubmitting}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="support-field-row">
            <div className="control-group">
              <label className="control-label" htmlFor="support-title">
                Judul Singkat <span className="support-required">*</span>
              </label>
              <input
                id="support-title"
                type="text"
                className="text-input"
                maxLength={120}
                placeholder="Contoh: Hasil OCR kolom tabel tertukar"
                value={title}
                disabled={isSubmitting}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="control-group">
              <label className="control-label" htmlFor="support-email">
                Email Kontak (Opsional)
              </label>
              <input
                id="support-email"
                type="email"
                className="text-input"
                placeholder="nama@domain.com"
                value={email}
                disabled={isSubmitting}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="control-group">
            <label className="control-label" htmlFor="support-description">
              Deskripsi Lengkap <span className="support-required">*</span>
            </label>
            <textarea
              id="support-description"
              className="text-input support-textarea"
              rows={5}
              maxLength={4000}
              placeholder="Jelaskan langkah yang dilakukan, jenis berkas (PDF/DOCX/Gambar), serta hasil yang diharapkan..."
              value={description}
              disabled={isSubmitting}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
            <span className="control-help">
              {description.length}/4000 karakter. Hindari melampirkan dokumen sensitif
              atau kata sandi.
            </span>
          </div>

          <div className="control-group">
            <span className="control-label">
              Lampiran Tangkapan Layar / Video (Opsional)
            </span>
            <input
              ref={fileInputRef}
              type="file"
              className="file-input-hidden"
              aria-hidden="true"
              tabIndex={-1}
              multiple
              accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void handleAddAttachments(e.target.files);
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
                  void handleAddAttachments(e.dataTransfer.files);
                }
              }}
            >
              <div className="dropzone-info">
                <span className="dropzone-title">
                  Tarik berkas ke sini atau pilih dari perangkat
                </span>
                <span className="dropzone-hint">
                  Maksimal 3 berkas, 4 MB/berkas (PNG, JPG, WebP, GIF, MP4, MOV, WebM).
                </span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                disabled={isSubmitting || attachments.length >= MAX_ATTACHMENTS}
                onClick={() => fileInputRef.current?.click()}
              >
                Pilih Lampiran
              </button>
            </div>

            {attachments.length > 0 && (
              <ul className="support-att-list">
                {attachments.map((att) => (
                  <li key={att.id} className="support-att-chip">
                    {att.previewUrl && (
                      <img
                        src={att.previewUrl}
                        alt={att.input.name}
                        className="support-att-thumb"
                      />
                    )}
                    <div className="support-att-meta">
                      <span className="result-row-name" title={att.input.name}>
                        {att.input.name}
                      </span>
                      <span className="result-row-meta">
                        {formatBytes(att.input.sizeBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="mini-action-btn"
                      aria-label={`Hapus lampiran ${att.input.name}`}
                      disabled={isSubmitting}
                      onClick={() => handleRemoveAttachment(att.id)}
                    >
                      &times;
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label className="support-checkbox-row" htmlFor="support-diagnostics">
            <input
              id="support-diagnostics"
              type="checkbox"
              checked={includeDiagnostics}
              disabled={isSubmitting}
              onChange={(e) => setIncludeDiagnostics(e.target.checked)}
            />
            <span>
              Sertakan diagnostik peramban (resolusi layar, bahasa, dan versi peramban)
              untuk mempercepat analisis.
            </span>
          </label>

          <div className="support-hp-field" aria-hidden="true">
            <label htmlFor="support-hp-website">Situs Web</label>
            <input
              id="support-hp-website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={hpWebsite}
              onChange={(e) => setHpWebsite(e.target.value)}
            />
          </div>

          {isSubmitting && (
            <GeneralLoader
              variant="inline"
              title="Mengirim Tiket Bantuan"
              subtitle="Mengunggah deskripsi dan lampiran ke pusat layanan..."
              percent={uploadPercent}
              motionPaused={motionPaused}
            />
          )}

          {submitError && (
            <div className="state-panel state-panel--error" role="alert">
              <div className="state-heading-row">
                <h3 className="state-title">Tiket Gagal Dikirim</h3>
              </div>
              <p className="control-help">{submitError}</p>
            </div>
          )}

          {submitResult && (
            <div
              className="state-panel state-panel--complete"
              role="status"
              aria-live="polite"
            >
              <div className="state-heading-row">
                <h3 className="state-title">Tiket Berhasil Dibuat</h3>
                <span className="support-status-badge support-status--open">
                  {submitResult.status}
                </span>
              </div>
              <p className="control-help">
                Simpan ID tiket berikut untuk memantau balasan dan status penanganan:
              </p>
              <div className="support-ticket-id-box">
                <code className="support-ticket-code">{submitResult.ticketId}</code>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleCopyTicketId(submitResult.ticketId)}
                >
                  {copiedTicketId ? 'Tersalin' : 'Salin ID'}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            className="btn-primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Mengirim Tiket...' : 'Kirim Tiket Bantuan'}
          </button>
        </form>

        <aside className="support-side-col">
          <div className="surface-pane support-side-card">
            <h2 className="dashboard-section-title">Lacak Tiket Anda</h2>
            <p className="control-help">
              Masukkan ID tiket Anda untuk melihat status terkini dan balasan tim
              LokiDocument.
            </p>

            <div className="support-track-row">
              <label htmlFor="support-track-input" className="sr-only">
                ID Tiket Bantuan
              </label>
              <input
                id="support-track-input"
                type="text"
                className="text-input"
                placeholder="LD-A1B2C3D4E5F6"
                value={trackQuery}
                disabled={isTracking}
                onChange={(e) => setTrackQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleTrackTicket();
                  }
                }}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={isTracking || !trackQuery.trim()}
                onClick={() => void handleTrackTicket()}
              >
                {isTracking ? 'Memeriksa...' : 'Periksa'}
              </button>
            </div>

            {recentTickets.length > 0 && (
              <div className="control-group">
                <span className="sample-label">Tiket terbaru di perangkat ini:</span>
                <div className="support-pill-row">
                  {recentTickets.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="chip-btn"
                      onClick={() => void handleTrackTicket(id)}
                    >
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isTracking && (
              <GeneralLoader
                variant="inline"
                title="Memeriksa Status Tiket"
                subtitle="Mengambil pembaruan terbaru dari layanan pelanggan..."
                motionPaused={motionPaused}
              />
            )}

            {trackError && (
              <div className="state-panel state-panel--error" role="alert">
                <p className="control-help">{trackError}</p>
              </div>
            )}

            {trackedTicket && (
              <div className="state-panel" role="status" aria-live="polite">
                <div className="state-heading-row">
                  <code className="support-ticket-code">{trackedTicket.ticketId}</code>
                  <span
                    className={`support-status-badge support-status--${trackedTicket.status
                      .toLowerCase()
                      .replace(/\s+/g, '-')}`}
                  >
                    {trackedTicket.status}
                  </span>
                </div>
                <div className="control-group">
                  <strong className="active-file-name">{trackedTicket.title}</strong>
                  <span className="active-file-specs">
                    {trackedTicket.featureArea} | {trackedTicket.category}
                  </span>
                  <span className="result-row-meta">
                    Dibuat: {formatDateTimeId(trackedTicket.createdAt)}
                  </span>
                </div>

                <hr className="control-divider" />

                <div className="control-group">
                  <span className="control-label">
                    Balasan ({trackedTicket.replies.length})
                  </span>
                  {trackedTicket.replies.length === 0 ? (
                    <p className="control-help">
                      Belum ada balasan. Tiket Anda sedang dalam antrean pemeriksaan.
                    </p>
                  ) : (
                    <ul className="support-reply-list">
                      {trackedTicket.replies.map((rep) => (
                        <li key={rep.id} className="support-reply-item">
                          <div className="state-heading-row">
                            <span className="result-row-name">{rep.author}</span>
                            <span className="result-row-meta">
                              {formatDateTimeId(rep.createdAt)}
                            </span>
                          </div>
                          <p className="control-help">{rep.message}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="surface-pane support-side-card">
            <h2 className="dashboard-section-title">Bantuan Cepat</h2>

            <div className="support-faq-list">
              <details className="support-faq-item">
                <summary className="support-faq-summary">
                  Apakah dokumen PDF saya diunggah ke server saat dikonversi?
                </summary>
                <p className="control-help support-faq-body">
                  Tidak. Seluruh proses konversi PDF, OCR, penyuntingan halaman, serta
                  gabung dan pisah berkas di LokiDocument berjalan 100% lokal di dalam
                  peramban Anda. Hanya tiket bantuan yang Anda kirim secara sadar melalui
                  halaman ini yang dikirim ke server layanan pelanggan.
                </p>
              </details>

              <details className="support-faq-item">
                <summary className="support-faq-summary">
                  Apa perbedaan mode OCR Otomatis dan Paksa OCR?
                </summary>
                <p className="control-help support-faq-body">
                  Mode Otomatis membaca teks tertanam terlebih dahulu dan hanya memindai
                  halaman yang tampak seperti gambar hasil pindai (kurang dari 20
                  karakter teks). Mode Paksa OCR merender setiap halaman menjadi gambar
                  lalu memindai ulang seluruh halaman menggunakan Tesseract.
                </p>
              </details>

              <details className="support-faq-item">
                <summary className="support-faq-summary">
                  Berkas lampiran apa saja yang dapat disertakan pada tiket?
                </summary>
                <p className="control-help support-faq-body">
                  Anda dapat melampirkan maksimal 3 berkas tangkapan layar atau rekaman
                  layar singkat berformat PNG, JPG, WebP, GIF, MP4, MOV, atau WebM dengan
                  ukuran maksimal 4 MB per berkas (total 12 MB).
                </p>
              </details>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
};
