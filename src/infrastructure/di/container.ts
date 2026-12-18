import { PageRangeParser } from '@/application/services/PageRangeParser';
import { CompressFilesUseCase } from '@/application/use-cases/CompressFilesUseCase';
import { ConvertDocumentUseCase } from '@/application/use-cases/ConvertDocumentUseCase';
import { CreateSamplePdfUseCase } from '@/application/use-cases/CreateSamplePdfUseCase';
import { EditPdfUseCase } from '@/application/use-cases/EditPdfUseCase';
import { MergePdfUseCase } from '@/application/use-cases/MergePdfUseCase';
import { SplitPdfUseCase } from '@/application/use-cases/SplitPdfUseCase';
import { SubmitSupportTicketUseCase } from '@/application/use-cases/SubmitSupportTicketUseCase';
import { TrackSupportTicketUseCase } from '@/application/use-cases/TrackSupportTicketUseCase';
import { FetchYouTubeMetadataUseCase } from '@/application/use-cases/FetchYouTubeMetadataUseCase';
import { RequestYouTubeDownloadUseCase } from '@/application/use-cases/RequestYouTubeDownloadUseCase';
import { MediaToolsUseCase } from '@/application/use-cases/MediaToolsUseCase';
import { WordToolsUseCase } from '@/application/use-cases/WordToolsUseCase';
import { ExcelToolsUseCase } from '@/application/use-cases/ExcelToolsUseCase';
import { ImageToolsUseCase } from '@/application/use-cases/ImageToolsUseCase';
import { JsZipAdapter } from '../archive/JsZipAdapter';
import { DocxEngineAdapter } from '../docx/DocxEngineAdapter';
import { ImageConvertAdapter } from '../image/ImageConvertAdapter';
import { TesseractOcrAdapter } from '../ocr/TesseractOcrAdapter';
import { FfmpegMediaAdapter } from '../media/FfmpegMediaAdapter';
import { OfficeCompressionAdapter } from '../office/OfficeCompressionAdapter';
import { PdfEngineAdapter } from '../pdf/PdfEngineAdapter';
import { HttpSupportGateway } from '../support/HttpSupportGateway';
import { XlsxEngineAdapter } from '../xlsx/XlsxEngineAdapter';
import { HttpYouTubeGateway } from '../youtube/HttpYouTubeGateway';

const pdfEngine = new PdfEngineAdapter();
const ocrEngine = new TesseractOcrAdapter();
const docxEngine = new DocxEngineAdapter();
const archiveEngine = new JsZipAdapter();
const xlsxEngine = new XlsxEngineAdapter();
const pageRangeParser = new PageRangeParser();
const supportGateway = new HttpSupportGateway();
const youtubeGateway = new HttpYouTubeGateway();
const mediaEngine = new FfmpegMediaAdapter();
const officeCompressor = new OfficeCompressionAdapter(pdfEngine);
const imageConverter = new ImageConvertAdapter();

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
  fetchYouTubeMetadataUseCase: new FetchYouTubeMetadataUseCase(youtubeGateway),
  requestYouTubeDownloadUseCase: new RequestYouTubeDownloadUseCase(youtubeGateway),
  wordToolsUseCase: new WordToolsUseCase(docxEngine, pdfEngine, archiveEngine),
  excelToolsUseCase: new ExcelToolsUseCase(xlsxEngine, pdfEngine, docxEngine),
  imageToolsUseCase: new ImageToolsUseCase(
    imageConverter,
    pdfEngine,
    docxEngine,
    ocrEngine,
    archiveEngine
  ),
  compressFilesUseCase: new CompressFilesUseCase(
    pdfEngine,
    pdfEngine,
    archiveEngine,
    officeCompressor
  ),
  mediaToolsUseCase: new MediaToolsUseCase(mediaEngine, archiveEngine),
};
