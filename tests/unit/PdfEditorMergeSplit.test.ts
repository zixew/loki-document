import JSZip from 'jszip';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { screenToPageNormalized } from '@/application/services/CoordinateMapper';
import { EditPdfUseCase } from '@/application/use-cases/EditPdfUseCase';
import { MergePdfUseCase } from '@/application/use-cases/MergePdfUseCase';
import { SplitPdfUseCase } from '@/application/use-cases/SplitPdfUseCase';
import type {
  DocumentInput,
  PdfAnnotation,
  PdfPageItem,
} from '@/domain/entities/Document';
import {
  CancelledError,
  ConversionFailedError,
  InvalidFileError,
  InvalidPageRangeError,
} from '@/domain/errors/DomainError';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';

async function createMultiPagePdf(pageCount: number, initialRotation = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([595.28, 841.89]);
    if (initialRotation !== 0) {
      page.setRotation(degrees(initialRotation));
    }
    page.drawText(`Halaman ${i + 1}`, { x: 50, y: 780, size: 14 });
  }
  return doc.save();
}

function toDocInput(name: string, bytes: Uint8Array): DocumentInput {
  return {
    id: `doc-${name}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    mimeType: 'application/pdf',
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

describe('PDF Editor, Merge, and Split (Real pdf-lib Verification)', () => {
  const pdfEngine = new PdfEngineAdapter();
  const archiveEngine = new JsZipAdapter();
  const editUseCase = new EditPdfUseCase(pdfEngine);
  const mergeUseCase = new MergePdfUseCase(pdfEngine);
  const splitUseCase = new SplitPdfUseCase(pdfEngine, archiveEngine);

  describe('CoordinateMapper (screenToPageNormalized for 0, 90, 180, 270 deg)', () => {
    it('maps clicks accurately across all 4 clockwise rotations', () => {
      // 0 deg: identity
      expect(screenToPageNormalized(0.2, 0.3, 0)).toEqual({ x: 0.2, y: 0.3 });

      // 90 deg CW: screen top-right (0.9, 0.1) -> page top-left (0.1, 0.1)
      const p90 = screenToPageNormalized(0.9, 0.1, 90);
      expect(p90.x).toBeCloseTo(0.1, 5);
      expect(p90.y).toBeCloseTo(0.1, 5);

      // 180 deg: screen bottom-right (0.8, 0.7) -> page top-left (0.2, 0.3)
      const p180 = screenToPageNormalized(0.8, 0.7, 180);
      expect(p180.x).toBeCloseTo(0.2, 5);
      expect(p180.y).toBeCloseTo(0.3, 5);

      // 270 deg CW: screen bottom-left (0.2, 0.8) -> page top-left (0.2, 0.2)
      const p270 = screenToPageNormalized(0.2, 0.8, 270);
      expect(p270.x).toBeCloseTo(0.2, 5);
      expect(p270.y).toBeCloseTo(0.2, 5);

      // Negative rotation (-90 == 270)
      const pNeg90 = screenToPageNormalized(0.2, 0.8, -90);
      expect(pNeg90.x).toBeCloseTo(0.2, 5);
      expect(pNeg90.y).toBeCloseTo(0.2, 5);
    });
  });

  describe('EditPdfUseCase & PdfEngineAdapter.applyEditsAndExport', () => {
    it('exports annotations (text, highlight, signature), rotations (90/180/270), reorder, delete, and blank page', async () => {
      const sourceBytes = await createMultiPagePdf(3);

      // Start with 3 pages, delete page 2 (index 1), reorder page 3 before page 1, add blank page
      const pages: PdfPageItem[] = [
        {
          id: 'p-3',
          sourcePageIndex: 2,
          rotation: 90,
          thumbnailDataUrl: null,
          label: 'Halaman 3',
        },
        {
          id: 'p-1',
          sourcePageIndex: 0,
          rotation: 180,
          thumbnailDataUrl: null,
          label: 'Halaman 1',
        },
        {
          id: 'p-blank',
          sourcePageIndex: null,
          rotation: 270,
          thumbnailDataUrl: null,
          label: 'Halaman Kosong',
        },
      ];

      const annotations: PdfAnnotation[] = [
        {
          id: 'ann-1',
          pageId: 'p-3',
          type: 'text',
          x: 0.2,
          y: 0.25,
          text: 'Catatan Penting — Revisi “Final”',
          fontSize: 14,
        },
        {
          id: 'ann-2',
          pageId: 'p-1',
          type: 'highlight',
          x: 0.15,
          y: 0.4,
          width: 0.4,
          height: 0.04,
        },
        {
          id: 'ann-3',
          pageId: 'p-blank',
          type: 'signature',
          x: 0.5,
          y: 0.7,
          text: 'Raka Pratama',
        },
        // Orphaned annotation for deleted page should be safely ignored
        {
          id: 'ann-orphan',
          pageId: 'p-deleted',
          type: 'text',
          x: 0.5,
          y: 0.5,
          text: 'Harus diabaikan',
        },
      ];

      const artifact = await editUseCase.exportEditedPdf(
        'dokumen-asli.pdf',
        sourceBytes,
        pages,
        annotations
      );

      expect(artifact.fileName).toBe('dokumen-asli-suntingan.pdf');
      expect(artifact.mimeType).toBe('application/pdf');
      expect(artifact.pageCount).toBe(3);
      expect(artifact.sizeBytes).toBeGreaterThan(0);

      // Re-parse exported PDF with pdf-lib and verify exact page count & rotations
      const parsed = await PDFDocument.load(artifact.bytes);
      expect(parsed.getPageCount()).toBe(3);
      expect(parsed.getPage(0).getRotation().angle).toBe(90);
      expect(parsed.getPage(1).getRotation().angle).toBe(180);
      expect(parsed.getPage(2).getRotation().angle).toBe(270);

      // Verify blank page has A4 dimensions
      const blankSize = parsed.getPage(2).getSize();
      expect(Math.round(blankSize.width)).toBe(595);
      expect(Math.round(blankSize.height)).toBe(842);
    });

    it('accumulates rotation cleanly when source page already has rotation', async () => {
      const rotatedSource = await createMultiPagePdf(1, 90);
      const pages: PdfPageItem[] = [
        {
          id: 'p-0',
          sourcePageIndex: 0,
          rotation: 270,
          thumbnailDataUrl: null,
          label: 'Halaman 1',
        },
      ];

      const artifact = await editUseCase.exportEditedPdf(
        'rotasi.pdf',
        rotatedSource,
        pages,
        []
      );
      const parsed = await PDFDocument.load(artifact.bytes);
      // 90 + 270 = 360 -> 0 deg
      expect(parsed.getPage(0).getRotation().angle).toBe(0);
    });

    it('prevents exporting a document with 0 pages (deleting last page)', async () => {
      const sourceBytes = await createMultiPagePdf(1);
      await expect(
        editUseCase.exportEditedPdf('satu.pdf', sourceBytes, [], [])
      ).rejects.toThrow(InvalidFileError);

      await expect(
        pdfEngine.applyEditsAndExport(sourceBytes, [], [])
      ).rejects.toThrow(InvalidFileError);
    });

    it('rejects out-of-bounds sourcePageIndex cleanly', async () => {
      const sourceBytes = await createMultiPagePdf(1);
      const badPages: PdfPageItem[] = [
        {
          id: 'p-bad',
          sourcePageIndex: 5,
          rotation: 0,
          thumbnailDataUrl: null,
          label: 'Invalid',
        },
      ];
      await expect(
        editUseCase.exportEditedPdf('satu.pdf', sourceBytes, badPages, [])
      ).rejects.toThrow(InvalidFileError);
    });
  });

  describe('MergePdfUseCase', () => {
    it('merges 3 PDFs in queue order and preserves exact total page count', async () => {
      const pdfA = await createMultiPagePdf(2);
      const pdfB = await createMultiPagePdf(1);
      const pdfC = await createMultiPagePdf(3);

      const artifact = await mergeUseCase.execute(
        [
          toDocInput('A.pdf', pdfA),
          toDocInput('B.pdf', pdfB),
          toDocInput('C.pdf', pdfC),
        ],
        'Bundel-Akhir'
      );

      expect(artifact.fileName).toBe('Bundel-Akhir.pdf');
      expect(artifact.pageCount).toBe(6);

      const parsed = await PDFDocument.load(artifact.bytes);
      expect(parsed.getPageCount()).toBe(6);
    });

    it('exports all Adobe-style annotations (text-edit, underline, strikethrough, draw, rect, ellipse, line, arrow, whiteout, note, image, drawn signature)', async () => {
      const sourceBytes = await createMultiPagePdf(1);
      const tinyPngDataUrl =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

      const pages: PdfPageItem[] = [
        {
          id: 'p-1',
          sourcePageIndex: 0,
          rotation: 0,
          thumbnailDataUrl: null,
          label: 'Halaman 1',
        },
      ];

      const adobeAnnotations: PdfAnnotation[] = [
        {
          id: 'a-edit',
          pageId: 'p-1',
          type: 'text-edit',
          x: 0.08,
          y: 0.07,
          width: 0.35,
          height: 0.03,
          originalRect: { x: 0.08, y: 0.07, width: 0.3, height: 0.025 },
          coverColorHex: '#FFFFFF',
          text: 'Halaman 1 (Direvisi)',
          fontSize: 14,
          fontFamily: 'helvetica',
          isBold: true,
          color: 'navy',
        },
        {
          id: 'a-ul',
          pageId: 'p-1',
          type: 'underline',
          x: 0.1,
          y: 0.15,
          width: 0.3,
          height: 0.02,
          color: 'vermilion',
          strokeWidth: 2,
        },
        {
          id: 'a-st',
          pageId: 'p-1',
          type: 'strikethrough',
          x: 0.1,
          y: 0.2,
          width: 0.3,
          height: 0.02,
          color: 'ink',
          strokeWidth: 2,
        },
        {
          id: 'a-draw',
          pageId: 'p-1',
          type: 'draw',
          x: 0.1,
          y: 0.25,
          points: [
            { x: 0.1, y: 0.25 },
            { x: 0.2, y: 0.28 },
            { x: 0.3, y: 0.24 },
          ],
          color: 'forest',
          strokeWidth: 2.5,
        },
        {
          id: 'a-rect',
          pageId: 'p-1',
          type: 'rect',
          x: 0.1,
          y: 0.32,
          width: 0.2,
          height: 0.1,
          color: 'navy',
          strokeWidth: 2,
        },
        {
          id: 'a-ellipse',
          pageId: 'p-1',
          type: 'ellipse',
          x: 0.35,
          y: 0.32,
          width: 0.18,
          height: 0.1,
          color: 'vermilion',
          strokeWidth: 2,
        },
        {
          id: 'a-arrow',
          pageId: 'p-1',
          type: 'arrow',
          x: 0.1,
          y: 0.48,
          x2: 0.4,
          y2: 0.52,
          color: 'ink',
          strokeWidth: 2,
        },
        {
          id: 'a-whiteout',
          pageId: 'p-1',
          type: 'whiteout',
          x: 0.5,
          y: 0.48,
          width: 0.2,
          height: 0.04,
          coverColorHex: '#111111',
        },
        {
          id: 'a-note',
          pageId: 'p-1',
          type: 'note',
          x: 0.1,
          y: 0.58,
          width: 0.28,
          height: 0.09,
          text: 'Perlu persetujuan manajer',
        },
        {
          id: 'a-img',
          pageId: 'p-1',
          type: 'image',
          x: 0.45,
          y: 0.58,
          width: 0.2,
          height: 0.1,
          imageDataUrl: tinyPngDataUrl,
        },
        {
          id: 'a-sig-drawn',
          pageId: 'p-1',
          type: 'signature',
          x: 0.1,
          y: 0.72,
          width: 0.24,
          height: 0.09,
          imageDataUrl: tinyPngDataUrl,
        },
      ];

      const artifact = await editUseCase.exportEditedPdf(
        'kontrak.pdf',
        sourceBytes,
        pages,
        adobeAnnotations
      );
      expect(artifact.pageCount).toBe(1);
      expect(artifact.bytes.byteLength).toBeGreaterThan(sourceBytes.byteLength);

      const parsed = await PDFDocument.load(artifact.bytes);
      expect(parsed.getPageCount()).toBe(1);
    });

    it('natively strips edited and deleted text operators from the PDF content stream instead of only covering them', async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([595, 842]);
      page.drawText('Teks Lama Asli', { x: 50, y: 760, size: 16 });
      page.drawText('Baris Yang Dihapus', { x: 50, y: 700, size: 12 });
      page.drawText('Baris Tetap Ada', { x: 50, y: 640, size: 12 });
      const sourceBytes = await doc.save();

      const pages: PdfPageItem[] = [
        {
          id: 'p-native',
          sourcePageIndex: 0,
          rotation: 0,
          thumbnailDataUrl: null,
          label: 'Halaman 1',
        },
      ];

      // Edit line 1 ('Teks Lama Asli' at y=760 -> topY ~ 66/842) and erase line 2 ('Baris Yang Dihapus' at y=700 -> topY ~ 130/842)
      const edits: PdfAnnotation[] = [
        {
          id: 'ann-edit-1',
          pageId: 'p-native',
          type: 'text-edit',
          x: 50 / 595,
          y: (842 - 776) / 842,
          width: 140 / 595,
          height: 22 / 842,
          originalRect: {
            x: 50 / 595,
            y: (842 - 776) / 842,
            width: 140 / 595,
            height: 22 / 842,
          },
          text: 'Teks Baru Hasil Edit',
          fontSize: 16,
          fontFamily: 'helvetica',
          color: 'ink',
        },
        {
          id: 'ann-erase-2',
          pageId: 'p-native',
          type: 'whiteout',
          x: 50 / 595,
          y: (842 - 714) / 842,
          width: 150 / 595,
          height: 18 / 842,
          coverColorHex: '#FFFFFF',
        },
      ];

      const artifact = await editUseCase.exportEditedPdf(
        'native-edit.pdf',
        sourceBytes,
        pages,
        edits
      );

      // Inspect the literal PDF content stream bytes directly via pdf-lib!
      const parsedOut = await PDFDocument.load(artifact.bytes);
      const outPage = parsedOut.getPage(0);
      const contents = outPage.node.Contents();
      const chunks: string[] = [];
      const pushStream = (s: PDFRawStream) => {
        const bytes = decodePDFRawStream(s).decode();
        chunks.push(new TextDecoder('latin1').decode(bytes));
      };
      if (contents instanceof PDFRawStream) {
        pushStream(contents);
      } else if (contents instanceof PDFArray) {
        for (let i = 0; i < contents.size(); i += 1) {
          const obj = contents.lookup(i);
          if (obj instanceof PDFRawStream) {
            pushStream(obj);
          }
        }
      }
      const rawStreamText = chunks.join('\n');
      // pdf-lib encodes strings as hex (<...>) or literal ((...)); check hex & literal forms
      const toHex = (s: string) =>
        Array.from(s)
          .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase();

      expect(rawStreamText).not.toContain('Teks Lama Asli');
      expect(rawStreamText.toUpperCase()).not.toContain(toHex('Teks Lama Asli'));
      expect(rawStreamText).not.toContain('Baris Yang Dihapus');
      expect(rawStreamText.toUpperCase()).not.toContain(toHex('Baris Yang Dihapus'));
      expect(
        rawStreamText.includes('Teks Baru Hasil Edit') ||
          rawStreamText.toUpperCase().includes(toHex('Teks Baru Hasil Edit'))
      ).toBe(true);
      expect(
        rawStreamText.includes('Baris Tetap Ada') ||
          rawStreamText.toUpperCase().includes(toHex('Baris Tetap Ada'))
      ).toBe(true);
    });

    it('merges two real multi-page PDF documents accurately', async () => {
      const laporanBytes = await createMultiPagePdf(3);
      const lampiranBytes = await createMultiPagePdf(2);
      const laporan = toDocInput('laporan.pdf', laporanBytes);
      const lampiran = toDocInput('lampiran.pdf', lampiranBytes);

      const p1 = await mergeUseCase.inspectPageCount(laporan.bytes);
      const p2 = await mergeUseCase.inspectPageCount(lampiran.bytes);

      const merged = await mergeUseCase.execute([laporan, lampiran]);
      expect(merged.pageCount).toBe(p1 + p2);
    });

    it('throws InvalidFileError when fewer than 2 PDFs are provided', async () => {
      const pdfA = await createMultiPagePdf(1);
      await expect(mergeUseCase.execute([toDocInput('A.pdf', pdfA)])).rejects.toThrow(
        InvalidFileError
      );
      await expect(mergeUseCase.execute([])).rejects.toThrow(InvalidFileError);
    });

    it('throws ConversionFailedError when merging corrupted PDF bytes', async () => {
      const pdfA = await createMultiPagePdf(1);
      const corrupted = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0x01]);
      await expect(
        mergeUseCase.execute([
          toDocInput('A.pdf', pdfA),
          toDocInput('corrupt.pdf', corrupted),
        ])
      ).rejects.toThrow(ConversionFailedError);
    });

    it('supports AbortSignal cancellation', async () => {
      const pdfA = await createMultiPagePdf(1);
      const pdfB = await createMultiPagePdf(1);
      const controller = new AbortController();
      controller.abort();

      await expect(
        mergeUseCase.execute(
          [toDocInput('A.pdf', pdfA), toDocInput('B.pdf', pdfB)],
          'out.pdf',
          controller.signal
        )
      ).rejects.toThrow(CancelledError);
    });
  });

  describe('SplitPdfUseCase', () => {
    it('splits a single range directly into a single PDF without ZIP', async () => {
      const pdf5 = await createMultiPagePdf(5);
      const result = await splitUseCase.execute(toDocInput('buku.pdf', pdf5), '2-4');

      expect(result.individualArtifacts).toHaveLength(1);
      expect(result.primaryArtifact.fileName).toBe('buku-hal-2-4.pdf');
      expect(result.primaryArtifact.mimeType).toBe('application/pdf');
      expect(result.primaryArtifact.pageCount).toBe(3);

      const parsed = await PDFDocument.load(result.primaryArtifact.bytes);
      expect(parsed.getPageCount()).toBe(3);
    });

    it('splits multiple ranges into a ZIP containing all individual PDFs', async () => {
      const pdf5 = await createMultiPagePdf(5);
      const result = await splitUseCase.execute(
        toDocInput('laporan.pdf', pdf5),
        '1-2, 3, 4-5'
      );

      expect(result.primaryArtifact.fileName).toBe('laporan-terpisah.zip');
      expect(result.primaryArtifact.mimeType).toBe('application/zip');
      expect(result.primaryArtifact.pageCount).toBe(5);
      expect(result.individualArtifacts).toHaveLength(3);

      const zip = await JSZip.loadAsync(result.primaryArtifact.bytes);
      const names = Object.keys(zip.files).sort();
      expect(names).toEqual([
        'laporan-hal-1-2.pdf',
        'laporan-hal-3.pdf',
        'laporan-hal-4-5.pdf',
      ]);

      // Verify each individual PDF inside ZIP is valid and has right page count
      const part1Bytes = await zip.files['laporan-hal-1-2.pdf'].async('uint8array');
      const part2Bytes = await zip.files['laporan-hal-3.pdf'].async('uint8array');
      expect((await PDFDocument.load(part1Bytes)).getPageCount()).toBe(2);
      expect((await PDFDocument.load(part2Bytes)).getPageCount()).toBe(1);
    });

    it('deduplicates filenames in ZIP when duplicate ranges are requested', async () => {
      const pdf3 = await createMultiPagePdf(3);
      const result = await splitUseCase.execute(
        toDocInput('dup.pdf', pdf3),
        '1-2, 1-2'
      );

      expect(result.individualArtifacts.map((a) => a.fileName)).toEqual([
        'dup-hal-1-2.pdf',
        'dup-hal-1-2-2.pdf',
      ]);

      const zip = await JSZip.loadAsync(result.primaryArtifact.bytes);
      expect(Object.keys(zip.files).sort()).toEqual([
        'dup-hal-1-2-2.pdf',
        'dup-hal-1-2.pdf',
      ]);
    });

    it('rejects invalid page ranges with InvalidPageRangeError', async () => {
      const pdf3 = await createMultiPagePdf(3);
      const input = toDocInput('tiga.pdf', pdf3);
      const invalidInputs = ['', '0-2', '5-2', '1-99', 'abc', '1--3'];

      for (const badRange of invalidInputs) {
        await expect(splitUseCase.execute(input, badRange)).rejects.toThrow(
          InvalidPageRangeError
        );
      }
    });

    it('throws InvalidFileError on corrupted PDF bytes', async () => {
      const corrupt = toDocInput('rusak.pdf', new Uint8Array([0x00, 0x01, 0x02]));
      await expect(splitUseCase.execute(corrupt, '1')).rejects.toThrow(InvalidFileError);
    });

    it('supports AbortSignal cancellation', async () => {
      const pdf3 = await createMultiPagePdf(3);
      const controller = new AbortController();
      controller.abort();

      await expect(
        splitUseCase.execute(toDocInput('tiga.pdf', pdf3), '1-2', controller.signal)
      ).rejects.toThrow(CancelledError);
    });
  });
});
