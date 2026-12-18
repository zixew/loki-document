import type {
  SupportTicketDetails,
  SupportTicketRequest,
  SupportTicketSubmissionResult,
} from '@/domain/entities/SupportTicket';
import { DomainError } from '@/domain/errors/DomainError';
import type { ISupportGateway } from '@/domain/ports/SupportPort';

const DEFAULT_SUPPORT_ENDPOINT =
  (typeof import.meta !== 'undefined' &&
    import.meta.env &&
    import.meta.env.VITE_SUPPORT_API_URL) ||
  'https://zixewlabs.vercel.app/api/support';

export class HttpSupportGateway implements ISupportGateway {
  private readonly endpoint: string;

  constructor(endpoint = DEFAULT_SUPPORT_ENDPOINT) {
    this.endpoint = endpoint;
  }

  public submitTicket(
    request: SupportTicketRequest,
    onProgress?: (percent: number) => void
  ): Promise<SupportTicketSubmissionResult> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', this.endpoint, true);
      xhr.setRequestHeader('Content-Type', 'application/json');

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(95, Math.round((event.loaded / event.total) * 100));
          onProgress?.(pct);
        }
      };

      xhr.onload = () => {
        onProgress?.(100);
        let parsed: Record<string, unknown> = {};
        try {
          parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
        } catch {
          parsed = {};
        }

        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok) {
          resolve({
            ok: true,
            ticketId: String(parsed.ticketId ?? ''),
            status: (parsed.status as SupportTicketSubmissionResult['status']) ?? 'Open',
            createdAt: String(parsed.createdAt ?? new Date().toISOString()),
          });
          return;
        }

        const code =
          typeof parsed.code === 'string'
            ? parsed.code
            : `HTTP_${xhr.status || 500}`;
        const message =
          typeof parsed.error === 'string' && parsed.error.trim()
            ? parsed.error
            : `Gagal mengirim tiket bantuan (HTTP ${xhr.status}).`;
        reject(new DomainError(code, message));
      };

      xhr.onerror = () => {
        reject(
          new DomainError(
            'NETWORK_ERROR',
            'Tidak dapat terhubung ke server layanan bantuan. Periksa koneksi internet Anda.'
          )
        );
      };

      const payload = {
        ...request,
        appId: request.appId ?? 'lokidocument',
        appName: request.appName ?? 'LokiDocument',
      };

      xhr.send(JSON.stringify(payload));
    });
  }

  public async trackTicket(ticketId: string): Promise<SupportTicketDetails> {
    let response: Response;
    try {
      const url = `${this.endpoint}?ticketId=${encodeURIComponent(ticketId)}`;
      response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
    } catch {
      throw new DomainError(
        'NETWORK_ERROR',
        'Tidak dapat terhubung ke server layanan bantuan. Periksa koneksi internet Anda.'
      );
    }

    let parsed: Record<string, unknown> = {};
    try {
      parsed = (await response.json()) as Record<string, unknown>;
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const code =
        typeof parsed.code === 'string'
          ? parsed.code
          : `HTTP_${response.status}`;
      const rawMsg =
        typeof parsed.error === 'string' && parsed.error.trim()
          ? parsed.error.trim()
          : '';
      const message =
        response.status === 404 || /ticket not found/i.test(rawMsg)
          ? `Tiket ${ticketId} tidak ditemukan. Periksa kembali ID tiket Anda.`
          : rawMsg || `Gagal melacak tiket ${ticketId} (HTTP ${response.status}).`;
      throw new DomainError(code, message);
    }

    return {
      ticketId: String(parsed.ticketId ?? ticketId),
      status: (parsed.status as SupportTicketDetails['status']) ?? 'Open',
      featureArea: String(parsed.featureArea ?? ''),
      category: String(parsed.category ?? ''),
      title: String(parsed.title ?? ''),
      createdAt: String(parsed.createdAt ?? ''),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      replies: Array.isArray(parsed.replies) ? parsed.replies : [],
    };
  }
}
