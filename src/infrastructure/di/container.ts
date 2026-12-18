import { PageRangeParser } from '@/application/services/PageRangeParser';
import { ConvertDocumentUseCase } from '@/application/use-cases/ConvertDocumentUseCase';
import { CreateSamplePdfUseCase } from '@/application/use-cases/CreateSamplePdfUseCase';
import { EditPdfUseCase } from '@/application/use-cases/EditPdfUseCase';
import { MergePdfUseCase } from '@/application/use-cases/MergePdfUseCase';
import { SplitPdfUseCase } from '@/application/use-cases/SplitPdfUseCase';
import { SubmitSupportTicketUseCase } from '@/application/use-cases/SubmitSupportTicketUseCase';
import { TrackSupportTicketUseCase } from '@/application/use-cases/TrackSupportTicketUseCase';
import { JsZipAdapter } from '../archive/JsZipAdapter';
import { DocxEngineAdapter } from '../docx/DocxEngineAdapter';
import { TesseractOcrAdapter } from '../ocr/TesseractOcrAdapter';
import { PdfEngineAdapter } from '../pdf/PdfEngineAdapter';
import { HttpSupportGateway } from '../support/HttpSupportGateway';
import { XlsxEngineAdapter } from '../xlsx/XlsxEngineAdapter';

const pdfEngine = new PdfEngineAdapter();
const ocrEngine = new TesseractOcrAdapter();
const docxEngine = new DocxEngineAdapter();
const archiveEngine = new JsZipAdapter();
const xlsxEngine = new XlsxEngineAdapter();
const pageRangeParser = new PageRangeParser();
const supportGateway = new HttpSupportGateway();

export const container = {
  pageRangeParser,
  convertDocumentUseCase: new ConvertDocumentUseCase(
    pdfEngine,
    ocrEngine,
    docxEngine,
    archiveEngine,
    xlsxEngine
  ),
  editPdfUseCase: new EditPdfUseCase(pdfEngine),
  mergePdfUseCase: new MergePdfUseCase(pdfEngine),
  splitPdfUseCase: new SplitPdfUseCase(pdfEngine, archiveEngine, pageRangeParser),
  createSamplePdfUseCase: new CreateSamplePdfUseCase(pdfEngine),
  submitSupportTicketUseCase: new SubmitSupportTicketUseCase(supportGateway),
  trackSupportTicketUseCase: new TrackSupportTicketUseCase(supportGateway),
};
