import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { ConvertDocumentUseCase } from '@/application/use-cases/ConvertDocumentUseCase';
import type { DocumentInput, ProgressEvent } from '@/domain/entities/Document';
import { CancelledError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IOcrEngine, IPdfEngine } from '@/domain/ports/Engines';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { DocxEngineAdapter } from '@/infrastructure/docx/DocxEngineAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';

// Minimal valid 1x1 red PNG
const VALID_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// Minimal valid 1x1 JPEG
const VALID_JPG_BYTES = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
  0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
  0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20,
  0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29,
  0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32,
  0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x1f, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
  0x09, 0x0a, 0x0b, 0xff, 0xc4, 0x00, 0xb5, 0x10, 0x00, 0x02, 0x01, 0x03,
  0x03, 0x02, 0x04, 0x03, 0x05, 0x05, 0x04, 0x04, 0x00, 0x00, 0x01, 0x7d,
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06,
  0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72,
  0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45,
  0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75,
  0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3,
  0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9,
  0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4,
  0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01,
  0x00, 0x00, 0x3f, 0x00, 0xfb, 0xd5, 0xdb, 0x20, 0xa8, 0xf1, 0x45, 0x00,
  0x14, 0x50, 0x01, 0x45, 0x00, 0xff, 0xd9,
]);

function makeDocInput(
  name: string,
  mimeType: string,
  bytes: Uint8Array
): DocumentInput {
  return {
    id: `doc-${name}`,
    name,
    mimeType,
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

function createRealPdfEngineWithRenderStub(
  extractedPagesOverride?: string[]
): IPdfEngine {
  const real = new PdfEngineAdapter();
  return {
    getPageCount: (b) => real.getPageCount(b),
    extractTextPerPage: extractedPagesOverride
      ? vi.fn(async () => extractedPagesOverride)
      : (b) => real.extractTextPerPage(b),
    extractPositionedTextPerPage: extractedPagesOverride
      ? vi.fn(async () =>
          extractedPagesOverride.map((text) => {
            const trimmed = text.trim();
            return {
              pageWidth: 595,
              pageHeight: 842,
              items: trimmed
                ? [
                    {
                      text: trimmed,
                      x: 40,
                      y: 60,
                      width: Math.min(500, trimmed.length * 6),
                      height: 12,
                      fontSize: 11,
                      isBold: false,
                      isItalic: false,
                    },
                  ]
                : [],
            };
          })
        )
      : (b) => real.extractPositionedTextPerPage(b),
    renderPageToImage: vi.fn(async (_b, _idx, format, _dpi) =>
      format === 'jpg' ? VALID_JPG_BYTES : VALID_PNG_BYTES
    ),
    renderPageThumbnail: vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo='),
    imagesToPdf: (imgs) => real.imagesToPdf(imgs),
    textToPdf: (t, p) => real.textToPdf(t, p),
    tablesToPdf: (t, s, o) => real.tablesToPdf(t, s, o),
    applyEditsAndExport: (s, p, a) => real.applyEditsAndExport(s, p, a),
    mergePdfs: (f) => real.mergePdfs(f),
    splitPdf: (b, r) => real.splitPdf(b, r),
    compressPdf: (b, o, p, s) => real.compressPdf(b, o, p, s),
  };
}

describe('ConvertDocumentUseCase', () => {
  const docxEngine = new DocxEngineAdapter();
  const archiveEngine = new JsZipAdapter();

  describe('pdf-to-docx with OCR modes (off / auto / force)', () => {
    it('OCR off: never invokes OCR and produces a valid ZIP/DOCX readable by mammoth', async () => {
      const realPdf = new PdfEngineAdapter();
      const samplePdfBytes = await realPdf.textToPdf('Laporan Uji', [
        'Halaman satu dengan teks panjang lebih dari dua puluh karakter.',
      ]);
      const pdfEngine = createRealPdfEngineWithRenderStub([
        'Teks singkat', // < 20 chars, but OCR is off
        'Halaman kedua memiliki kalimat lengkap untuk pengujian dokumen Word.',
      ]);
      const ocrEngine: IOcrEngine = {
        recognize: vi.fn(async () => 'HASIL OCR'),
      };

      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const events: ProgressEvent[] = [];
      const result = await useCase.execute(
        {
          inputs: [makeDocInput('laporan.pdf', 'application/pdf', samplePdfBytes)],
          format: 'pdf-to-docx',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        },
        (evt) => events.push(evt)
      );

      expect(ocrEngine.recognize).not.toHaveBeenCalled();
      expect(result.usedOcrPages).toEqual([]);
      expect(result.primaryArtifact.fileName).toBe('laporan.docx');
      expect(result.primaryArtifact.pageCount).toBe(2);

      // Verify ZIP/OpenXML PK\x03\x04 magic signature
      expect(result.primaryArtifact.bytes[0]).toBe(0x50);
      expect(result.primaryArtifact.bytes[1]).toBe(0x4b);
      expect(result.primaryArtifact.bytes[2]).toBe(0x03);
      expect(result.primaryArtifact.bytes[3]).toBe(0x04);

      // Verify readable back by mammoth via DocxEngineAdapter
      const extractedBack = await docxEngine.extractTextFromDocx(
        result.primaryArtifact.bytes
      );
      expect(extractedBack).toContain('Teks singkat');
      expect(extractedBack).toContain('Halaman kedua memiliki kalimat lengkap');
      expect(events.at(-1)?.percent).toBe(100);
    });

    it('OCR auto: triggers OCR only on pages with < 20 chars and skips pages >= 20 chars', async () => {
      const realPdf = new PdfEngineAdapter();
      const samplePdfBytes = await realPdf.textToPdf('Auto OCR', ['Isi']);
      const pdfEngine = createRealPdfEngineWithRenderStub([
        '   ', // 0 chars -> triggers OCR (page 1)
        'Kalimat ini pasti lebih dari dua puluh karakter.', // >= 20 -> skips OCR (page 2)
        'Pendek', // 6 chars -> triggers OCR (page 3)
      ]);
      const ocrEngine: IOcrEngine = {
        recognize: vi.fn(async (_img, _lang, onProgress) => {
          onProgress?.(0.5);
          onProgress?.(1);
          return 'Teks hasil pemindaian OCR lokal';
        }),
      };

      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [makeDocInput('scan-campuran.pdf', 'application/pdf', samplePdfBytes)],
        format: 'pdf-to-docx',
        dpi: 300,
        ocrMode: 'auto',
        ocrLanguage: 'ind',
      });

      expect(result.usedOcrPages).toEqual([1, 3]);
      expect(ocrEngine.recognize).toHaveBeenCalledTimes(2);
      expect(pdfEngine.renderPageToImage).toHaveBeenCalledWith(
        samplePdfBytes,
        0,
        'png',
        300
      );
      expect(pdfEngine.renderPageToImage).toHaveBeenCalledWith(
        samplePdfBytes,
        2,
        'png',
        300
      );

      const extractedBack = await docxEngine.extractTextFromDocx(
        result.primaryArtifact.bytes
      );
      expect(extractedBack).toContain('Teks hasil pemindaian OCR lokal');
      expect(extractedBack).toContain('Kalimat ini pasti lebih dari dua puluh karakter.');
    });

    it('OCR force: runs OCR on every page even when embedded text >= 20 chars', async () => {
      const realPdf = new PdfEngineAdapter();
      const samplePdfBytes = await realPdf.textToPdf('Force OCR', ['Isi']);
      const pdfEngine = createRealPdfEngineWithRenderStub([
        'Halaman 1 punya teks tertanam lebih dari dua puluh karakter.',
        'Halaman 2 juga punya teks tertanam lebih dari dua puluh karakter.',
      ]);
      const ocrEngine: IOcrEngine = {
        recognize: vi.fn(async () => 'Hasil Paksa OCR'),
      };

      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [makeDocInput('paksa.pdf', 'application/pdf', samplePdfBytes)],
        format: 'pdf-to-docx',
        dpi: 150,
        ocrMode: 'force',
        ocrLanguage: 'eng',
      });

      expect(result.usedOcrPages).toEqual([1, 2]);
      expect(ocrEngine.recognize).toHaveBeenCalledTimes(2);
      const extractedBack = await docxEngine.extractTextFromDocx(
        result.primaryArtifact.bytes
      );
      expect(extractedBack).toContain('Hasil Paksa OCR');
    });
  });

  describe('pdf-to-png / pdf-to-jpg / pdf-to-webp', () => {
    it('exports single-page PDF directly as image without ZIP', async () => {
      const realPdf = new PdfEngineAdapter();
      const onePagePdf = await realPdf.textToPdf('Satu Halaman', ['Konten singkat.']);
      const pdfEngine = createRealPdfEngineWithRenderStub();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [makeDocInput('poster.pdf', 'application/pdf', onePagePdf)],
        format: 'pdf-to-png',
        dpi: 300,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(result.primaryArtifact.fileName).toBe('poster-hal-01.png');
      expect(result.primaryArtifact.mimeType).toBe('image/png');
      expect(result.individualArtifacts).toHaveLength(1);
      expect(pdfEngine.renderPageToImage).toHaveBeenCalledWith(onePagePdf, 0, 'png', 300);
    });

    it('exports multi-page PDF as real ZIP bundle containing all rendered images', async () => {
      const doc = await PDFDocument.create();
      doc.addPage([595, 842]);
      doc.addPage([595, 842]);
      doc.addPage([595, 842]);
      const threePagePdf = await doc.save();

      const pdfEngine = createRealPdfEngineWithRenderStub();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [makeDocInput('katalog.pdf', 'application/pdf', threePagePdf)],
        format: 'pdf-to-jpg',
        dpi: 150,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(result.primaryArtifact.fileName).toBe('katalog-jpg-150dpi.zip');
      expect(result.primaryArtifact.mimeType).toBe('application/zip');
      expect(result.primaryArtifact.pageCount).toBe(3);
      expect(result.individualArtifacts).toHaveLength(3);

      const zip = await JSZip.loadAsync(result.primaryArtifact.bytes);
      const entryNames = Object.keys(zip.files).sort();
      expect(entryNames).toEqual([
        'katalog-hal-01.jpg',
        'katalog-hal-02.jpg',
        'katalog-hal-03.jpg',
      ]);
    });

    it('supports pdf-to-webp format with 300 DPI', async () => {
      const doc = await PDFDocument.create();
      doc.addPage([595, 842]);
      const pdfBytes = await doc.save();

      const pdfEngine = createRealPdfEngineWithRenderStub();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [makeDocInput('brochure.pdf', 'application/pdf', pdfBytes)],
        format: 'pdf-to-webp',
        dpi: 300,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(result.primaryArtifact.fileName).toBe('brochure-hal-01.webp');
      expect(result.primaryArtifact.mimeType).toBe('image/webp');
      expect(pdfEngine.renderPageToImage).toHaveBeenCalledWith(pdfBytes, 0, 'webp', 300);
    });
  });

  describe('images-to-pdf', () => {
    it('combines real PNG and JPG images into a valid multi-page PDF', async () => {
      const pdfEngine = new PdfEngineAdapter();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [
          makeDocInput('foto-1.png', 'image/png', VALID_PNG_BYTES),
          makeDocInput('foto-2.jpg', 'image/jpeg', VALID_JPG_BYTES),
        ],
        format: 'images-to-pdf',
        dpi: 150,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(result.primaryArtifact.fileName).toBe('foto-1-gabungan.pdf');
      expect(result.primaryArtifact.pageCount).toBe(2);

      const parsed = await PDFDocument.load(result.primaryArtifact.bytes);
      expect(parsed.getPageCount()).toBe(2);
    });

    it('exports single image with original base name', async () => {
      const pdfEngine = new PdfEngineAdapter();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const result = await useCase.execute({
        inputs: [makeDocInput('sampul.png', 'image/png', VALID_PNG_BYTES)],
        format: 'images-to-pdf',
        dpi: 150,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(result.primaryArtifact.fileName).toBe('sampul.pdf');
      const parsed = await PDFDocument.load(result.primaryArtifact.bytes);
      expect(parsed.getPageCount()).toBe(1);
    });
  });

  describe('text-to-pdf (.docx round-trip, .txt, .md, .rtf)', () => {
    it('performs real DOCX -> PDF round-trip using DocxEngineAdapter + PdfEngineAdapter', async () => {
      const pdfEngine = new PdfEngineAdapter();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const docxBytes = await docxEngine.generateDocx('Naskah Editorial', [
        'Paragraf pertama dari dokumen Word asli untuk verifikasi round-trip.',
        'Paragraf kedua berisi ringkasan teknis LokiDocument dalam Bahasa Indonesia.',
      ]);

      const result = await useCase.execute({
        inputs: [
          makeDocInput(
            'naskah.docx',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            docxBytes
          ),
        ],
        format: 'text-to-pdf',
        dpi: 150,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(result.primaryArtifact.fileName).toBe('naskah.pdf');
      expect(result.primaryArtifact.pageCount).toBeGreaterThanOrEqual(1);
      const parsed = await PDFDocument.load(result.primaryArtifact.bytes);
      expect(parsed.getPageCount()).toBe(result.primaryArtifact.pageCount);
    });

    it('converts multi-page .txt and .rtf cleanly to real PDF', async () => {
      const pdfEngine = new PdfEngineAdapter();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const longParagraphs = Array.from(
        { length: 60 },
        (_, i) =>
          `Paragraf ${i + 1}: Pengujian tata letak otomatis dokumen A4 di LokiDocument untuk memastikan pemecahan halaman bekerja tanpa memotong teks.`
      ).join('\n\n');
      const txtBytes = new TextEncoder().encode(longParagraphs);

      const txtResult = await useCase.execute({
        inputs: [makeDocInput('panjang.txt', 'text/plain', txtBytes)],
        format: 'text-to-pdf',
        dpi: 150,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(txtResult.primaryArtifact.pageCount).toBeGreaterThan(1);
      const parsedTxtPdf = await PDFDocument.load(txtResult.primaryArtifact.bytes);
      expect(parsedTxtPdf.getPageCount()).toBe(txtResult.primaryArtifact.pageCount);

      const rtfContent =
        '{\\rtf1\\ansi{\\fonttbl{\\f0 Helvetica;}}\\pard\\plain Halo dari RTF\\par Baris kedua dengan tanda kutip \\u8217? dan kurung \\{aman\\}.}';
      const rtfBytes = new TextEncoder().encode(rtfContent);
      const rtfResult = await useCase.execute({
        inputs: [makeDocInput('catatan.rtf', 'application/rtf', rtfBytes)],
        format: 'text-to-pdf',
        dpi: 150,
        ocrMode: 'off',
        ocrLanguage: 'ind+eng',
      });

      expect(rtfResult.primaryArtifact.fileName).toBe('catatan.pdf');
      expect(rtfResult.primaryArtifact.pageCount).toBe(1);
    });

    it('rejects empty text files and unsupported extensions with InvalidFileError', async () => {
      const pdfEngine = new PdfEngineAdapter();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      await expect(
        useCase.execute({
          inputs: [makeDocInput('kosong.txt', 'text/plain', new TextEncoder().encode('   \n  '))],
          format: 'text-to-pdf',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(InvalidFileError);

      await expect(
        useCase.execute({
          inputs: [makeDocInput('arsip.zip', 'application/zip', new Uint8Array([1, 2, 3]))],
          format: 'text-to-pdf',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(InvalidFileError);
    });

    it('throws CancelledError when AbortSignal is aborted before execution', async () => {
      const pdfEngine = new PdfEngineAdapter();
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      const controller = new AbortController();
      controller.abort();

      await expect(
        useCase.execute(
          {
            inputs: [makeDocInput('a.txt', 'text/plain', new TextEncoder().encode('Halo'))],
            format: 'text-to-pdf',
            dpi: 150,
            ocrMode: 'off',
            ocrLanguage: 'ind+eng',
          },
          undefined,
          controller.signal
        )
      ).rejects.toThrow(CancelledError);
    });
  });
});
