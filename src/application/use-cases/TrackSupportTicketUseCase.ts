import type { SupportTicketDetails } from '@/domain/entities/SupportTicket';
import { DomainError } from '@/domain/errors/DomainError';
import type { ISupportGateway } from '@/domain/ports/SupportPort';

const TICKET_ID_PATTERN = /^LD-[A-Z0-9]{4,20}$/;

export class TrackSupportTicketUseCase {
  private readonly gateway: ISupportGateway;

  constructor(gateway: ISupportGateway) {
    this.gateway = gateway;
  }

  public async execute(rawTicketId: string): Promise<SupportTicketDetails> {
    const normalized = rawTicketId.trim().toUpperCase();
    if (!normalized) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Masukkan ID tiket terlebih dahulu (contoh: LD-A1B2C3D4E5F6).'
      );
    }

    if (!TICKET_ID_PATTERN.test(normalized)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Format ID tiket tidak valid. Gunakan format LD- diikuti huruf/angka (contoh: LD-A1B2C3D4E5F6).'
      );
    }

    return this.gateway.trackTicket(normalized);
  }
}
