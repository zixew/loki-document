import type {
  SupportTicketRequest,
  SupportTicketSubmissionResult,
} from '@/domain/entities/SupportTicket';
import { DomainError } from '@/domain/errors/DomainError';
import type { ISupportGateway } from '@/domain/ports/SupportPort';

const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 4000;
const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'mov',
  'webm',
]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

export class SubmitSupportTicketUseCase {
  private readonly gateway: ISupportGateway;

  constructor(gateway: ISupportGateway) {
    this.gateway = gateway;
  }

  public async execute(
    request: SupportTicketRequest,
    onProgress?: (percent: number) => void
  ): Promise<SupportTicketSubmissionResult> {
    const title = request.title.trim();
    const description = request.description.trim();
    const email = request.email?.trim() || undefined;

    if (!title) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Judul singkat kendala wajib diisi.'
      );
    }
    if (title.length > MAX_TITLE_LENGTH) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Judul singkat maksimal ${MAX_TITLE_LENGTH} karakter.`
      );
    }

    if (!description) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Deskripsi lengkap kendala wajib diisi.'
      );
    }
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Deskripsi lengkap maksimal ${MAX_DESCRIPTION_LENGTH} karakter.`
      );
    }

    if (email && !EMAIL_PATTERN.test(email)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Format alamat email kontak tidak valid.'
      );
    }

    const attachments = request.attachments ?? [];
    if (attachments.length > MAX_ATTACHMENTS) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Maksimal ${MAX_ATTACHMENTS} berkas lampiran yang dapat dikirim.`
      );
    }

    let totalBytes = 0;
    for (const att of attachments) {
      const ext = getExtension(att.name);
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        throw new DomainError(
          'VALIDATION_ERROR',
          `Format lampiran "${att.name}" tidak didukung. Gunakan PNG, JPG, WebP, GIF, MP4, MOV, atau WebM.`
        );
      }
      if (att.sizeBytes <= 0 || att.sizeBytes > MAX_FILE_BYTES) {
        throw new DomainError(
          'VALIDATION_ERROR',
          `Ukuran lampiran "${att.name}" melebihi batas maksimal 4 MB.`
        );
      }
      totalBytes += att.sizeBytes;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new DomainError(
          'VALIDATION_ERROR',
          'Total ukuran seluruh lampiran melebihi batas maksimal 12 MB.'
        );
      }
    }

    return this.gateway.submitTicket(
      {
        ...request,
        title,
        description,
        email,
        attachments,
      },
      onProgress
    );
  }
}
