import { describe, expect, it, vi } from 'vitest';
import { SubmitSupportTicketUseCase } from '@/application/use-cases/SubmitSupportTicketUseCase';
import { TrackSupportTicketUseCase } from '@/application/use-cases/TrackSupportTicketUseCase';
import type {
  SupportTicketDetails,
  SupportTicketRequest,
  SupportTicketSubmissionResult,
} from '@/domain/entities/SupportTicket';
import { DomainError } from '@/domain/errors/DomainError';
import type { ISupportGateway } from '@/domain/ports/SupportPort';

function createMockGateway(): ISupportGateway {
  return {
    submitTicket: vi.fn(
      async (): Promise<SupportTicketSubmissionResult> => ({
        ok: true,
        ticketId: 'LD-A1B2C3D4E5F6',
        status: 'Open',
        createdAt: '2026-12-18T02:30:00.000Z',
      })
    ),
    trackTicket: vi.fn(
      async (ticketId: string): Promise<SupportTicketDetails> => ({
        ticketId,
        status: 'In Progress',
        featureArea: 'Konversi & OCR',
        category: 'Akurasi OCR / Konversi',
        title: 'Hasil OCR kolom tabel tertukar',
        createdAt: '2026-12-18T02:30:00.000Z',
        replies: [
          {
            id: 'rep-1',
            author: 'Tim LokiDocument',
            message: 'Sedang kami analisis pada sampel 300 DPI.',
            createdAt: '2026-12-18T02:45:00.000Z',
          },
        ],
      })
    ),
  };
}

function createValidRequest(
  overrides: Partial<SupportTicketRequest> = {}
): SupportTicketRequest {
  return {
    featureArea: 'Konversi & OCR',
    category: 'Bug / Kendala',
    title: 'Konversi PDF ke DOCX gagal pada halaman 4',
    description: 'Saat mengonversi berkas laporan 5 halaman dengan OCR otomatis.',
    email: 'pengguna@contoh.id',
    attachments: [],
    elapsedMs: 3200,
    ...overrides,
  };
}

describe('SubmitSupportTicketUseCase', () => {
  it('rejects empty title or description with DomainError', async () => {
    const gateway = createMockGateway();
    const useCase = new SubmitSupportTicketUseCase(gateway);

    await expect(
      useCase.execute(createValidRequest({ title: '   ' }))
    ).rejects.toThrow(DomainError);

    await expect(
      useCase.execute(createValidRequest({ description: '' }))
    ).rejects.toThrow(DomainError);

    expect(gateway.submitTicket).not.toHaveBeenCalled();
  });

  it('rejects invalid optional email format', async () => {
    const gateway = createMockGateway();
    const useCase = new SubmitSupportTicketUseCase(gateway);

    await expect(
      useCase.execute(createValidRequest({ email: 'bukan-email-valid' }))
    ).rejects.toThrow(/email/i);

    expect(gateway.submitTicket).not.toHaveBeenCalled();
  });

  it('rejects more than 3 attachments', async () => {
    const gateway = createMockGateway();
    const useCase = new SubmitSupportTicketUseCase(gateway);

    const fourAttachments = Array.from({ length: 4 }, (_, idx) => ({
      name: `shot-${idx + 1}.png`,
      mimeType: 'image/png',
      sizeBytes: 1024,
      base64: 'AAAA',
    }));

    await expect(
      useCase.execute(createValidRequest({ attachments: fourAttachments }))
    ).rejects.toThrow(/Maksimal 3/);
  });

  it('rejects attachment larger than 4 MB', async () => {
    const gateway = createMockGateway();
    const useCase = new SubmitSupportTicketUseCase(gateway);

    await expect(
      useCase.execute(
        createValidRequest({
          attachments: [
            {
              name: 'besar.png',
              mimeType: 'image/png',
              sizeBytes: 4 * 1024 * 1024 + 1,
              base64: 'AAAA',
            },
          ],
        })
      )
    ).rejects.toThrow(/4 MB/);
  });

  it('rejects unsupported attachment extension', async () => {
    const gateway = createMockGateway();
    const useCase = new SubmitSupportTicketUseCase(gateway);

    await expect(
      useCase.execute(
        createValidRequest({
          attachments: [
            {
              name: 'script.exe',
              mimeType: 'application/octet-stream',
              sizeBytes: 512,
              base64: 'AAAA',
            },
          ],
        })
      )
    ).rejects.toThrow(/tidak didukung/i);
  });

  it('submits valid ticket with allowed attachments and forwards progress callback', async () => {
    const gateway = createMockGateway();
    const useCase = new SubmitSupportTicketUseCase(gateway);
    const onProgress = vi.fn();

    const result = await useCase.execute(
      createValidRequest({
        title: '  Judul Valid  ',
        description: '  Deskripsi valid lengkap  ',
        attachments: [
          {
            name: 'bukti.webp',
            mimeType: 'image/webp',
            sizeBytes: 2048,
            base64: 'UklGRg==',
          },
        ],
      }),
      onProgress
    );

    expect(result.ok).toBe(true);
    expect(result.ticketId).toBe('LD-A1B2C3D4E5F6');
    expect(gateway.submitTicket).toHaveBeenCalledTimes(1);
    expect(gateway.submitTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Judul Valid',
        description: 'Deskripsi valid lengkap',
      }),
      onProgress
    );
  });
});

describe('TrackSupportTicketUseCase', () => {
  it('rejects empty or malformed ticket ID', async () => {
    const gateway = createMockGateway();
    const useCase = new TrackSupportTicketUseCase(gateway);

    await expect(useCase.execute('   ')).rejects.toThrow(DomainError);
    await expect(useCase.execute('INVALID-123')).rejects.toThrow(DomainError);
    await expect(useCase.execute('LD-12')).rejects.toThrow(DomainError);
    expect(gateway.trackTicket).not.toHaveBeenCalled();
  });

  it('normalizes lowercase ticket ID with whitespace and returns ticket details', async () => {
    const gateway = createMockGateway();
    const useCase = new TrackSupportTicketUseCase(gateway);

    const details = await useCase.execute('  ld-a1b2c3d4e5f6  ');
    expect(gateway.trackTicket).toHaveBeenCalledWith('LD-A1B2C3D4E5F6');
    expect(details.ticketId).toBe('LD-A1B2C3D4E5F6');
    expect(details.status).toBe('In Progress');
    expect(details.replies).toHaveLength(1);
  });
});
