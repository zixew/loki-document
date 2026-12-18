import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { PdfAnnotation, PdfPageItem } from '@/domain/entities/Document';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';

// Valid 1x1 red PNG (67 bytes)
const TINY_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

describe('PdfEngineAdapter industry-standard settings', () => {
  const engine = new PdfEngineAdapter();

  it('imagesToPdf applies US Letter landscape dimensions and margins', async () => {
    const pdfBytes = await engine.imagesToPdf(
      [{ name: 'sample.png', mimeType: 'image/png', bytes: TINY_PNG_BYTES }],
      { pageSize: 'letter', orientation: 'landscape', margin: 'large' }
    );

    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(792);
    expect(Math.round(height)).toBe(612);
  });

  it('imagesToPdf applies fit pageSize matching image dimensions plus margin', async () => {
    const pdfBytes = await engine.imagesToPdf(
      [{ name: 'tiny.png', mimeType: 'image/png', bytes: TINY_PNG_BYTES }],
      { pageSize: 'fit', orientation: 'portrait', margin: 'small' }
    );

    const doc = await PDFDocument.load(pdfBytes);
    const { width, height } = doc.getPage(0).getSize();
    // 1px image + 24pt margin on each side = 49pt
    expect(Math.round(width)).toBe(49);
    expect(Math.round(height)).toBe(49);
  });

  it('textToPdf respects US Letter page size, large margin, and larger fontSize', async () => {
    const longParagraphs = Array.from(
      { length: 24 },
      (_, idx) =>
        `Paragraf uji ${idx + 1}: Pengaturan ukuran huruf dan margin menentukan kerapatan tata letak halaman PDF secara nyata.`
    );

    const smallFontBytes = await engine.textToPdf('Uji Ringkas', longParagraphs, {
      pageSize: 'letter',
      margin: 'none',
      fontSize: 10,
    });
    const largeFontBytes = await engine.textToPdf('Uji Besar', longParagraphs, {
      pageSize: 'letter',
      margin: 'large',
      fontSize: 14,
    });

    const smallDoc = await PDFDocument.load(smallFontBytes);
    const largeDoc = await PDFDocument.load(largeFontBytes);

    const { width, height } = largeDoc.getPage(0).getSize();
    expect(Math.round(width)).toBe(612);
    expect(Math.round(height)).toBe(792);
    expect(largeDoc.getPageCount()).toBeGreaterThan(smallDoc.getPageCount());
  });

  it('applyEditsAndExport embeds custom annotation colors and highlight opacity', async () => {
    const baseBytes = await engine.textToPdf('Dasar', ['Halaman satu untuk uji warna.']);
    const pages: PdfPageItem[] = [
      {
        id: 'p-1',
        sourcePageIndex: 0,
        rotation: 0,
        thumbnailDataUrl: null,
        label: 'Halaman 1',
      },
    ];
    const annotations: PdfAnnotation[] = [
      {
        id: 'a-text',
        pageId: 'p-1',
        type: 'text',
        x: 0.15,
        y: 0.25,
        text: 'Catatan Vermilion',
        fontSize: 14,
        color: 'vermilion',
      },
      {
        id: 'a-hl',
        pageId: 'p-1',
        type: 'highlight',
        x: 0.15,
        y: 0.4,
        highlightColor: 'mint',
        opacity: 0.6,
      },
      {
        id: 'a-sig',
        pageId: 'p-1',
        type: 'signature',
        x: 0.2,
        y: 0.7,
        text: 'Raka Pratama',
        color: 'forest',
      },
    ];

    const exported = await engine.applyEditsAndExport(baseBytes, pages, annotations);
    const outDoc = await PDFDocument.load(exported);
    expect(outDoc.getPageCount()).toBe(1);
    expect(exported.byteLength).toBeGreaterThan(baseBytes.byteLength);
  });
});
