import type {
  SupportTicketDetails,
  SupportTicketRequest,
  SupportTicketSubmissionResult,
} from '../entities/SupportTicket';

export interface ISupportGateway {
  submitTicket(
    request: SupportTicketRequest,
    onProgress?: (percent: number) => void
  ): Promise<SupportTicketSubmissionResult>;
  trackTicket(ticketId: string): Promise<SupportTicketDetails>;
}
