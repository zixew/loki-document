export type SupportFeatureArea =
  | 'Konversi & OCR'
  | 'Editor PDF'
  | 'Gabung & Pisah'
  | 'Performa / Lainnya';

export type SupportCategory =
  | 'Bug / Kendala'
  | 'Akurasi OCR / Konversi'
  | 'Tampilan UI / UX'
  | 'Permintaan Fitur';

export type SupportTicketStatus = 'Open' | 'In Progress' | 'Resolved';

export interface SupportAttachmentInput {
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64: string;
}

export interface SupportDiagnostics {
  userAgent: string;
  language: string;
  viewport: string;
  timestamp: string;
}

export interface SupportTicketRequest {
  appId?: string;
  appName?: string;
  featureArea: SupportFeatureArea;
  category: SupportCategory;
  title: string;
  description: string;
  email?: string;
  attachments: SupportAttachmentInput[];
  diagnostics?: SupportDiagnostics;
  hpWebsite?: string;
  elapsedMs: number;
}

export interface SupportTicketSubmissionResult {
  ok: boolean;
  ticketId: string;
  status: SupportTicketStatus;
  createdAt: string;
}

export interface SupportTicketReply {
  id: string;
  author: string;
  message: string;
  createdAt: string;
}

export interface SupportTicketDetails {
  ticketId: string;
  status: SupportTicketStatus;
  featureArea: SupportFeatureArea | string;
  category: SupportCategory | string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  replies: SupportTicketReply[];
}
