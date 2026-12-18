import '@testing-library/jest-dom/vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConvertDocumentUseCase,
  stripRtfControlWords,
} from '@/application/use-cases/ConvertDocumentUseCase';
import type { DocumentInput } from '@/domain/entities/Document';
import {
  CancelledError,
  ConversionFailedError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IOcrEngine, IPdfEngine } from '@/domain/ports/Engines';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { container } from '@/infrastructure/di/container';
import { DocxEngineAdapter } from '@/infrastructure/docx/DocxEngineAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';
import { ConvertWorkspace } from '@/presentation/workspaces/ConvertWorkspace';
import { MergeSplitWorkspace } from '@/presentation/workspaces/MergeSplitWorkspace';
import { PdfEditorWorkspace } from '@/presentation/workspaces/PdfEditorWorkspace';

function makeInput(name: string, mimeType: string, bytes: Uint8Array): DocumentInput {
  return {
    id: `edge-${name}`,
    name,
    mimeType,
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

describe('Regression & Edge Cases', () => {
  const pdfEngine = new PdfEngineAdapter();
  const docxEngine = new DocxEngineAdapter();
  const archiveEngine = new JsZipAdapter();

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('WinAnsi Unicode / Indonesian & Long Unbroken Word Wrapping', () => {
    it('handles Indonesian prose, smart quotes, dashes, ellipsis, Latin-1 accents, emojis, and CJK without crashing pdf-lib', async () => {
      const paragraphs = [
        'Berita Acara Studio — “LokiDocument” edisi ke-1… dengan tanda kutip ‘tunggal’ dan • poin.',
        'Karakter Latin-1: café, résumé, naïve, jalapeño, über, Rp 100.000,00.',
        'Emoji dan aksara non-WinAnsi harus disaring aman: 🚀📄✨ 日本語 테스트 العربية',
        'W'.repeat(240), // Long unbroken wide-character string
        'https://lokidocument.local/dokumen/' + 'segment-panjang-tanpa-spasi-'.repeat(12),
      ];

      const pdfBytes = await pdfEngine.textToPdf('Uji Unicode — “LokiDocument” 🚀', paragraphs);
      expect(pdfBytes.byteLength).toBeGreaterThan(500);

      const parsed = await PDFDocument.load(pdfBytes);
      expect(parsed.getPageCount()).toBeGreaterThanOrEqual(1);
    });
  });

  describe('RTF Stripping Edge Cases', () => {
    it('strips header destinations, handles escaped braces/backslashes, Unicode escapes, and preserves \\pard text', () => {
      const rtf = [
        '{\\rtf1\\ansi\\deff0',
        '{\\fonttbl{\\f0\\fswiss Helvetica;}{\\f1\\froman Times;}}',
        '{\\colortbl;\\red0\\green0\\blue0;\\red255\\green0\\blue0;}',
        '{\\*\\generator LokiDocument Test Generator 1.0;}',
        '\\pard\\plain Judul Dokumen\\par',
        'Isi dengan kurung \\{kurawal\\}, garis miring \\\\, kutip \\u8217? dan aksen caf\\\'e9.\\line',
        'Baris\\~berikutnya dengan\\tab tabulasi.}',
      ].join('\n');

      const plain = stripRtfControlWords(rtf);
      expect(plain).not.toContain('Helvetica');
      expect(plain).not.toContain('LokiDocument Test Generator');
      expect(plain).toContain('Judul Dokumen');
      expect(plain).toContain('Isi dengan kurung {kurawal}, garis miring \\, kutip \u2019 dan aksen caf\u00e9.');
      expect(plain).toContain('Baris berikutnya dengan  tabulasi.');
    });
  });

  describe('Corrupted Bytes, Empty Files & Buffer Non-Detachment', () => {
    it('rejects empty 0-byte files cleanly with InvalidFileError across formats', async () => {
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      await expect(
        useCase.execute({
          inputs: [makeInput('empty.pdf', 'application/pdf', new Uint8Array(0))],
          format: 'pdf-to-docx',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(InvalidFileError);

      await expect(
        useCase.execute({
          inputs: [makeInput('empty.png', 'image/png', new Uint8Array(0))],
          format: 'images-to-pdf',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(InvalidFileError);

      await expect(
        useCase.execute({
          inputs: [
            makeInput(
              'empty.docx',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              new Uint8Array(0)
            ),
          ],
          format: 'text-to-pdf',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(InvalidFileError);
    });

    it('rejects corrupted DOCX and corrupted PNG bytes with ConversionFailedError', async () => {
      const ocrEngine: IOcrEngine = { recognize: vi.fn() };
      const useCase = new ConvertDocumentUseCase(
        pdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      await expect(
        useCase.execute({
          inputs: [
            makeInput(
              'broken.docx',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              new Uint8Array([0x01, 0x02, 0x03, 0x04])
            ),
          ],
          format: 'text-to-pdf',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(ConversionFailedError);

      // Truncated PNG header
      await expect(
        useCase.execute({
          inputs: [
            makeInput(
              'broken.png',
              'image/png',
              new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])
            ),
          ],
          format: 'images-to-pdf',
          dpi: 150,
          ocrMode: 'off',
          ocrLanguage: 'ind+eng',
        })
      ).rejects.toThrow(ConversionFailedError);
    });

    it('keeps caller Uint8Array intact (non-detached) across repeated pdf-lib and docx operations', async () => {
      const pdfBytes = await pdfEngine.textToPdf('Uji Buffer', ['Teks halaman satu.']);
      const originalLength = pdfBytes.byteLength;

      expect(await pdfEngine.getPageCount(pdfBytes)).toBe(1);
      await pdfEngine.mergePdfs([pdfBytes, pdfBytes]);
      await pdfEngine.splitPdf(pdfBytes, [{ startPage: 1, endPage: 1, label: 'hal-1' }]);

      expect(pdfBytes.byteLength).toBe(originalLength);
      expect(pdfBytes.buffer.byteLength).toBe(originalLength);

      const docxBytes = await docxEngine.generateDocx('Uji DOCX', ['Paragraf uji.']);
      const docxLen = docxBytes.byteLength;
      await docxEngine.extractTextFromDocx(docxBytes);
      await docxEngine.extractTextFromDocx(docxBytes);
      expect(docxBytes.byteLength).toBe(docxLen);
    });
  });

  describe('Mid-Flight AbortSignal Cancellation During OCR', () => {
    it('aborts cleanly mid-OCR and never processes subsequent pages', async () => {
      const controller = new AbortController();
      const stubPdfEngine: IPdfEngine = {
        getPageCount: vi.fn(async () => 3),
        extractTextPerPage: vi.fn(async () => ['', '', '']),
        extractPositionedTextPerPage: vi.fn(async () => [
          { pageWidth: 595, pageHeight: 842, items: [] },
          { pageWidth: 595, pageHeight: 842, items: [] },
          { pageWidth: 595, pageHeight: 842, items: [] },
        ]),
        renderPageToImage: vi.fn(async () => new Uint8Array([1, 2, 3])),
        renderPageThumbnail: vi.fn(async () => ''),
        imagesToPdf: vi.fn(),
        textToPdf: vi.fn(),
        tablesToPdf: vi.fn(),
        applyEditsAndExport: vi.fn(),
        mergePdfs: vi.fn(),
        splitPdf: vi.fn(),
        compressPdf: vi.fn(),
      };

      const ocrEngine: IOcrEngine = {
        recognize: vi.fn(async () => {
          controller.abort();
          throw new CancelledError();
        }),
      };

      const useCase = new ConvertDocumentUseCase(
        stubPdfEngine,
        ocrEngine,
        docxEngine,
        archiveEngine
      );

      await expect(
        useCase.execute(
          {
            inputs: [makeInput('scan.pdf', 'application/pdf', new Uint8Array([37, 80, 68, 70]))],
            format: 'pdf-to-docx',
            dpi: 150,
            ocrMode: 'auto',
            ocrLanguage: 'ind+eng',
          },
          undefined,
          controller.signal
        )
      ).rejects.toThrow(CancelledError);

      expect(ocrEngine.recognize).toHaveBeenCalledTimes(1);
      expect(stubPdfEngine.renderPageToImage).toHaveBeenCalledTimes(1);
    });
  });

  describe('UI Regression Tests (Memory Leaks, Re-conversion, Editor State)', () => {
    let createdUrls: string[];
    let revokedUrls: string[];

    beforeEach(() => {
      createdUrls = [];
      revokedUrls = [];
      let urlSeq = 0;
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: vi.fn(() => {
          urlSeq += 1;
          const u = `blob:lokidocument-${urlSeq}`;
          createdUrls.push(u);
          return u;
        }),
        revokeObjectURL: vi.fn((u: string) => {
          revokedUrls.push(u);
        }),
      });
    });

    it('ConvertWorkspace: second conversion is NOT aborted when clearing previous downloadUrls', async () => {
      const executeSpy = vi
        .spyOn(container.convertDocumentUseCase, 'execute')
        .mockImplementation(async (req, onProgress, signal) => {
          await new Promise((r) => setTimeout(r, 15));
          if (signal?.aborted) {
            throw new CancelledError();
          }
          onProgress?.({ stage: 'exporting', percent: 100, message: 'Selesai' });
          const art = {
            fileName: `out-${req.format}.pdf`,
            mimeType: 'application/pdf',
            bytes: new Uint8Array([1, 2, 3]),
            sizeBytes: 3,
            pageCount: 1,
          };
          return {
            primaryArtifact: art,
            individualArtifacts: [art],
            usedOcrPages: [],
          };
        });

      const samplePdfBytes = await pdfEngine.textToPdf('Dokumen Uji', ['Isi dokumen']);
      const makePdfFile = (name: string) =>
        new File([samplePdfBytes], name, { type: 'application/pdf' });

      render(
        React.createElement(ConvertWorkspace, {
          format: 'pdf-to-docx',
          motionPaused: true,
        })
      );

      // Sample PDF button must no longer exist
      expect(screen.queryByRole('button', { name: /Buat PDF Contoh/i })).toBeNull();

      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(fileInput, { target: { files: [makePdfFile('uji1.pdf')] } });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Mulai Konversi/i })).not.toBeDisabled();
      });

      // First conversion
      fireEvent.click(screen.getByRole('button', { name: /Mulai Konversi/i }));
      await waitFor(() => {
        expect(screen.getByText(/Dokumen siap diunduh/i)).toBeTruthy();
      });

      // Second conversion after source bytes were purged on completion
      fireEvent.click(
        screen.getByRole('button', { name: /Kembali ke pengaturan konversi/i })
      );
      const fileInput2 = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(fileInput2, { target: { files: [makePdfFile('uji2.pdf')] } });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Mulai Konversi/i })).not.toBeDisabled();
      });
      fireEvent.click(screen.getByRole('button', { name: /Mulai Konversi/i }));

      await waitFor(() => {
        expect(screen.getByText(/Dokumen siap diunduh/i)).toBeTruthy();
      });
      expect(executeSpy).toHaveBeenCalledTimes(2);
    });

    it('ConvertWorkspace: rejects unsupported file dropped onto dropzone', async () => {
      render(
        React.createElement(ConvertWorkspace, {
          format: 'pdf-to-docx',
          motionPaused: true,
        })
      );
      const dropzone = screen.getByText(/Pilih File PDF/i).closest('.dropzone')!;
      const badFile = new File(['abc'], 'archive.zip', { type: 'application/zip' });

      fireEvent.drop(dropzone, {
        dataTransfer: { files: [badFile] },
      });

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeTruthy();
        expect(screen.getByText(/Format file tidak didukung/i)).toBeTruthy();
      });
    });

    it('PdfEditorWorkspace: prevents deleting last page and Undo does not resurrect deleted page annotations', async () => {
      const sampleBytes = await pdfEngine.textToPdf('Editor Uji', ['Halaman satu']);
      vi.spyOn(container.editPdfUseCase, 'loadDocument').mockResolvedValue({
        fileName: 'uji.pdf',
        sourceBytes: sampleBytes,
        pages: [
          {
            id: 'page-a',
            sourcePageIndex: 0,
            rotation: 0,
            thumbnailDataUrl: null,
            label: 'Halaman 1',
          },
          {
            id: 'page-b',
            sourcePageIndex: null,
            rotation: 0,
            thumbnailDataUrl: null,
            label: 'Halaman 2',
          },
        ],
      });
      vi.spyOn(container.editPdfUseCase, 'renderPagePreview').mockResolvedValue(
        'data:image/png;base64,iVBORw0KGgo='
      );
      vi.spyOn(container.editPdfUseCase, 'extractPageEditableElements').mockResolvedValue({
        textItems: [],
        imageItems: [],
      });

      render(React.createElement(PdfEditorWorkspace));
      expect(screen.queryByRole('button', { name: /Buat PDF Contoh/i })).toBeNull();

      const fileInput = document.querySelector('input[type="file"][accept*="pdf"]') as HTMLInputElement;
      const pdfFile = new File([sampleBytes], 'uji.pdf', { type: 'application/pdf' });
      fireEvent.change(fileInput, { target: { files: [pdfFile] } });

      await waitFor(() => {
        expect(screen.getByText(/Halaman \(2\)/i)).toBeTruthy();
      });

      // Add a text annotation on page 1
      fireEvent.click(screen.getByRole('button', { name: /Teks Baru/i }));
      const canvasEl = document.querySelector('.editor-page-canvas') as HTMLDivElement;
      vi.spyOn(canvasEl, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 400,
        height: 560,
        right: 400,
        bottom: 560,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      fireEvent.pointerDown(canvasEl, { clientX: 100, clientY: 140, button: 0 });
      expect(screen.getByText(/2 halaman \| 1 edit/i)).toBeTruthy();

      // Delete page 1 -> remaining 1 page, 0 edits, delete button disabled
      fireEvent.click(screen.getByRole('button', { name: 'Hapus halaman 1' }));
      expect(screen.getByText(/1 halaman \| 0 edit/i)).toBeTruthy();
      const remainingDeleteBtn = screen.getByRole('button', { name: 'Hapus halaman 1' });
      expect(remainingDeleteBtn).toBeDisabled();

      // Clicking Undo must NOT resurrect the annotation from the deleted page
      const undoBtn = screen.getByRole('button', { name: /Urungkan/i });
      fireEvent.click(undoBtn);
      expect(screen.getByText(/1 halaman \| 0 edit/i)).toBeTruthy();
    });

    it('MergeSplitWorkspace: dedicated merge and split pages generate independent outputs without cross-revoking URLs', async () => {
      const pdfBytes1 = await pdfEngine.textToPdf('Dokumen 1', ['Isi 1']);
      const pdfBytes2 = await pdfEngine.textToPdf('Dokumen 2', ['Isi 2', 'Isi 3']);
      const file1 = new File([pdfBytes1], 'dok1.pdf', { type: 'application/pdf' });
      const file2 = new File([pdfBytes2], 'dok2.pdf', { type: 'application/pdf' });

      const mergeView = render(
        React.createElement(MergeSplitWorkspace, {
          mode: 'merge',
          motionPaused: true,
        })
      );

      // Dedicated merge page has no mode toggle for Pisah Halaman and no sample PDF button
      expect(screen.queryByRole('button', { name: /Pisah Halaman/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Tambah Contoh PDF/i })).toBeNull();

      // Upload 2 real PDFs and merge
      const mergeInput = mergeView.container.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(mergeInput, { target: { files: [file1, file2] } });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Gabung PDF/i })).not.toBeDisabled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Gabung PDF/i }));
      await waitFor(() => {
        expect(screen.getByText(/Dokumen siap diunduh/i)).toBeTruthy();
      });
      const mergeUrl = createdUrls[0];
      expect(mergeUrl).toBeDefined();

      // Render dedicated Split page independently
      const splitView = render(
        React.createElement(MergeSplitWorkspace, {
          mode: 'split',
          motionPaused: true,
        })
      );
      expect(screen.queryByRole('button', { name: /Buat PDF Contoh/i })).toBeNull();
      const splitInput = splitView.container.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(splitInput, { target: { files: [file2] } });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Pisah Halaman/i })).not.toBeDisabled();
      });
      fireEvent.click(screen.getByRole('button', { name: /Pisah Halaman/i }));
      await waitFor(() => {
        expect(screen.getAllByText(/Dokumen siap diunduh/i).length).toBe(2);
      });

      // Merge URL must NOT have been revoked by Split completing
      expect(revokedUrls).not.toContain(mergeUrl);

      splitView.unmount();
      mergeView.unmount();
    });
  });
});
