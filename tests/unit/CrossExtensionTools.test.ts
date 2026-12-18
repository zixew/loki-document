import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { ConvertDocumentUseCase } from '@/application/use-cases/ConvertDocumentUseCase';
import { ExcelToolsUseCase } from '@/application/use-cases/ExcelToolsUseCase';
import { ImageToolsUseCase } from '@/application/use-cases/ImageToolsUseCase';
import { MediaToolsUseCase } from '@/application/use-cases/MediaToolsUseCase';
import { WordToolsUseCase } from '@/application/use-cases/WordToolsUseCase';
import type { DocumentInput, PageLayoutData } from '@/domain/entities/Document';
import type { MediaEngineOutput } from '@/domain/entities/Media';
import { InvalidFileError } from '@/domain/errors/DomainError';
import type {
  IImageConverter,
  IMediaEngine,
  IOcrEngine,
  IPdfEngine,
} from '@/domain/ports/Engines';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { DocxEngineAdapter } from '@/infrastructure/docx/DocxEngineAdapter';
import {
  encodeBmp24,
  encodeIcoFromPng,
  parseHexColor,
} from '@/infrastructure/image/ImageConvertAdapter';
import {
  buildAudioConvertArgs,
  buildVideoToFramesArgs,
} from '@/infrastructure/media/ffmpegArgs';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';
import { XlsxEngineAdapter } from '@/infrastructure/xlsx/XlsxEngineAdapter';

// Valid 1x1 red PNG (67 bytes) for real pdf-lib & docx embedding tests
const TINY_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

function makeDoc(name: string, mimeType: string, bytes: Uint8Array): DocumentInput {
  return {
    id: `doc-${name}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    mimeType,
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

function makeFakeImageConverter(): IImageConverter {
  return {
    convertRaster: vi.fn(async (_img, options) => {
      if (options.target === 'bmp') {
        const rgba = new Uint8ClampedArray([255, 0, 0, 255]);
        return {
          bytes: encodeBmp24(1, 1, rgba),
          mimeType: 'image/bmp',
          extension: 'bmp',
          width: 1,
          height: 1,
        };
      }
      if (options.target === 'ico') {
        const size = options.icoSize ?? 64;
        return {
          bytes: encodeIcoFromPng(TINY_PNG_BYTES, size, size),
          mimeType: 'image/x-icon',
          extension: 'ico',
          width: size,
          height: size,
        };
      }
      return {
        bytes: TINY_PNG_BYTES,
        mimeType:
          options.target === 'jpg'
            ? 'image/jpeg'
            : options.target === 'webp'
            ? 'image/webp'
            : 'image/png',
        extension: options.target,
        width: 1,
        height: 1,
      };
    }),
    toPngForEmbedding: vi.fn(async () => ({
      bytes: TINY_PNG_BYTES,
      width: 1,
      height: 1,
    })),
  };
}

describe('BMP & ICO Binary Encoders', () => {
  it('encodes valid 24-bit uncompressed BMP header and BGR bottom-up pixels with 4-byte padding', () => {
    // 2x2 image: top-left red, top-right green, bottom-left blue, bottom-right transparent
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255,
      0, 0, 255, 255, 0, 0, 0, 0,
    ]);
    const bmp = encodeBmp24(2, 2, rgba, parseHexColor('#FFFFFF'));
    const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);

    // Signature 'BM'
    expect(bmp[0]).toBe(0x42);
    expect(bmp[1]).toBe(0x4d);
    // Row stride for 2 pixels * 3 bytes = 6 -> padded to 8 bytes; 2 rows = 16 bytes + 54 header = 70
    expect(bmp.byteLength).toBe(70);
    expect(view.getUint32(2, true)).toBe(70);
    expect(view.getUint32(10, true)).toBe(54);
    expect(view.getInt32(18, true)).toBe(2);
    expect(view.getInt32(22, true)).toBe(2);
    expect(view.getUint16(28, true)).toBe(24);
    expect(view.getUint32(30, true)).toBe(0);

    // Bottom row first (y=0 in BMP = bottom row): blue (B=255,G=0,R=0), then white (transparent over #FFFFFF)
    expect([bmp[54], bmp[55], bmp[56]]).toEqual([255, 0, 0]);
    expect([bmp[57], bmp[58], bmp[59]]).toEqual([255, 255, 255]);
    // Top row (offset 54 + 8 = 62): red (B=0,G=0,R=255), green (B=0,G=255,R=0)
    expect([bmp[62], bmp[63], bmp[64]]).toEqual([0, 0, 255]);
    expect([bmp[65], bmp[66], bmp[67]]).toEqual([0, 255, 0]);
  });

  it('encodes valid PNG-in-ICO header (0x00 0x00 0x01 0x00) including 256px zero-byte rule', () => {
    const ico32 = encodeIcoFromPng(TINY_PNG_BYTES, 32, 32);
    const view32 = new DataView(ico32.buffer, ico32.byteOffset, ico32.byteLength);

    expect(ico32[0]).toBe(0x00);
    expect(ico32[1]).toBe(0x00);
    expect(ico32[2]).toBe(0x01);
    expect(ico32[3]).toBe(0x00);
    expect(view32.getUint16(4, true)).toBe(1);
    expect(ico32[6]).toBe(32);
    expect(ico32[7]).toBe(32);
    expect(view32.getUint32(14, true)).toBe(TINY_PNG_BYTES.byteLength);
    expect(view32.getUint32(18, true)).toBe(22);
    expect(ico32.slice(22, 26)).toEqual(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]));

    const ico256 = encodeIcoFromPng(TINY_PNG_BYTES, 256, 256);
    expect(ico256[6]).toBe(0);
    expect(ico256[7]).toBe(0);
  });
});

describe('ImageToolsUseCase (Image -> Raster / PDF / DOCX / OCR-TXT)', () => {
  const pdfEngine = new PdfEngineAdapter();
  const docxEngine = new DocxEngineAdapter();
  const archiveEngine = new JsZipAdapter();

  it('converts single & multiple images to BMP/ICO, PDF, DOCX, and OCR TXT', async () => {
    const ocrEngine: IOcrEngine = {
      recognize: vi.fn(async () => 'Nomor Faktur: INV-2026-001\nTotal: Rp 150.000'),
    };
    const uc = new ImageToolsUseCase(
      makeFakeImageConverter(),
      pdfEngine,
      docxEngine,
      ocrEngine,
      archiveEngine
    );

    const img1 = makeDoc('foto-1.png', 'image/png', TINY_PNG_BYTES);
    const img2 = makeDoc('foto-2.webp', 'image/webp', TINY_PNG_BYTES);

    // Single BMP
    const bmpRes = await uc.convertImages([img1], { target: 'bmp' });
    expect(bmpRes.primaryArtifact.fileName).toBe('foto-1.bmp');
    expect(bmpRes.primaryArtifact.bytes[0]).toBe(0x42);
    expect(bmpRes.primaryArtifact.bytes[1]).toBe(0x4d);

    // Multiple ICO -> ZIP bundle
    const icoZipRes = await uc.convertImages([img1, img2], {
      target: 'ico',
      icoSize: 48,
    });
    expect(icoZipRes.primaryArtifact.fileName).toMatch(/\.zip$/);
    expect(icoZipRes.individualArtifacts).toHaveLength(2);
    const icoZip = await JSZip.loadAsync(icoZipRes.primaryArtifact.bytes);
    expect(Object.keys(icoZip.files)).toContain('foto-1.ico');
    expect(Object.keys(icoZip.files)).toContain('foto-2.ico');

    // Images -> real PDF
    const pdfRes = await uc.convertImages([img1, img2], { target: 'pdf' });
    expect(pdfRes.primaryArtifact.fileName).toBe('foto-1-gabungan.pdf');
    const loadedPdf = await PDFDocument.load(pdfRes.primaryArtifact.bytes);
    expect(loadedPdf.getPageCount()).toBe(2);

    // Images -> real DOCX with embedded media on 2 pages
    const docxRes = await uc.convertImages([img1, img2], { target: 'docx' });
    expect(docxRes.primaryArtifact.fileName).toBe('foto-1-gambar.docx');
    expect(docxRes.primaryArtifact.pageCount).toBe(2);
    const docxZip = await JSZip.loadAsync(docxRes.primaryArtifact.bytes);
    const mediaEntries = Object.keys(docxZip.files).filter((k) =>
      k.startsWith('word/media/')
    );
    expect(mediaEntries.length).toBeGreaterThanOrEqual(1);
    const docxXml = await docxZip.file('word/document.xml')?.async('string');
    expect((docxXml?.match(/<w:drawing>/g) ?? []).length).toBe(2);

    // Image -> OCR TXT
    const ocrRes = await uc.convertImages([img1], {
      target: 'txt',
      ocrLanguage: 'ind+eng',
    });
    expect(ocrRes.primaryArtifact.fileName).toBe('foto-1.txt');
    expect(ocrRes.previewText).toContain('INV-2026-001');
    expect(ocrEngine.recognize).toHaveBeenCalledTimes(1);
  });

  it('rejects unsupported file extensions', async () => {
    const ocrEngine: IOcrEngine = { recognize: vi.fn(async () => '') };
    const uc = new ImageToolsUseCase(
      makeFakeImageConverter(),
      pdfEngine,
      docxEngine,
      ocrEngine,
      archiveEngine
    );
    const bad = makeDoc('notes.txt', 'text/plain', new TextEncoder().encode('hello'));
    await expect(uc.convertImages([bad], { target: 'png' })).rejects.toBeInstanceOf(
      InvalidFileError
    );
  });
});

describe('ConvertDocumentUseCase (PDF -> TXT / MD / HTML with Tables & OCR)', () => {
  const docxEngine = new DocxEngineAdapter();
  const archiveEngine = new JsZipAdapter();
  const xlsxEngine = new XlsxEngineAdapter();

  function makeTablePdfLayout(): PageLayoutData[] {
    return [
      {
        pageWidth: 595,
        pageHeight: 842,
        items: [
          {
            text: 'Laporan Penjualan',
            x: 50,
            y: 50,
            width: 200,
            height: 20,
            fontSize: 20,
            isBold: true,
            isItalic: false,
          },
          { text: 'Produk', x: 50, y: 120, width: 80, height: 11, fontSize: 11, isBold: true, isItalic: false },
          { text: 'Qty', x: 240, y: 120, width: 40, height: 11, fontSize: 11, isBold: true, isItalic: false },
          { text: 'Total', x: 380, y: 120, width: 80, height: 11, fontSize: 11, isBold: true, isItalic: false },
          { text: 'Kertas Folio', x: 50, y: 145, width: 90, height: 11, fontSize: 11, isBold: false, isItalic: false },
          { text: '120', x: 240, y: 145, width: 30, height: 11, fontSize: 11, isBold: false, isItalic: false },
          { text: '6.600.000', x: 380, y: 145, width: 70, height: 11, fontSize: 11, isBold: false, isItalic: false },
          { text: 'Tinta Hitam', x: 50, y: 170, width: 85, height: 11, fontSize: 11, isBold: false, isItalic: false },
          { text: '45', x: 240, y: 170, width: 25, height: 11, fontSize: 11, isBold: false, isItalic: false },
          { text: '8.325.000', x: 380, y: 170, width: 70, height: 11, fontSize: 11, isBold: false, isItalic: false },
        ],
      },
    ];
  }

  it('converts PDF to TXT, Markdown (GFM table), and HTML (<table>)', async () => {
    const fakePdfEngine = {
      extractPositionedTextPerPage: vi.fn(async () => makeTablePdfLayout()),
      renderPageToImage: vi.fn(async () => TINY_PNG_BYTES),
    } as unknown as IPdfEngine;
    const ocrEngine: IOcrEngine = { recognize: vi.fn(async () => '') };
    const uc = new ConvertDocumentUseCase(
      fakePdfEngine,
      ocrEngine,
      docxEngine,
      archiveEngine,
      xlsxEngine
    );
    const pdfFile = makeDoc('laporan.pdf', 'application/pdf', new Uint8Array([1, 2, 3, 4]));

    const txtRes = await uc.convertPdfToTextFormat(pdfFile, 'txt', 'off', 'ind+eng');
    expect(txtRes.result.primaryArtifact.fileName).toBe('laporan.txt');
    expect(txtRes.previewText).toContain('Laporan Penjualan');
    expect(txtRes.previewText).toContain('Kertas Folio');

    const mdRes = await uc.convertPdfToTextFormat(pdfFile, 'md', 'off', 'ind+eng');
    expect(mdRes.result.primaryArtifact.fileName).toBe('laporan.md');
    expect(mdRes.previewText).toContain('# Laporan Penjualan');
    expect(mdRes.previewText).toContain('| Produk | Qty | Total |');

    const htmlRes = await uc.execute({
      inputs: [pdfFile],
      format: 'pdf-to-html',
      dpi: 150,
      ocrMode: 'off',
      ocrLanguage: 'ind+eng',
    });
    expect(htmlRes.primaryArtifact.fileName).toBe('laporan.html');
    const htmlStr = new TextDecoder().decode(htmlRes.primaryArtifact.bytes);
    expect(htmlStr).toContain('<!DOCTYPE html>');
    expect(htmlStr).toContain('<table>');
    expect(htmlStr).toContain('<th>Produk</th>');
    expect(htmlStr).toContain('Kertas Folio');
  });
});

describe('WordToolsUseCase (HTML/RTF -> Word & Word -> Images)', () => {
  const docxEngine = new DocxEngineAdapter();
  const archiveEngine = new JsZipAdapter();

  it('converts HTML and RTF content into real .docx files readable by mammoth', async () => {
    const uc = new WordToolsUseCase(docxEngine);

    const htmlInput = `<!DOCTYPE html><html><body>
      <h1>Ringkasan Proyek</h1>
      <p>Semua dokumen diproses <strong>secara lokal</strong>.</p>
      <table><tr><th>Item</th><th>Status</th></tr><tr><td>API</td><td>Selesai</td></tr></table>
    </body></html>`;
    const fromHtml = await uc.textOrHtmlToWord('Ringkasan-HTML', htmlInput, 'html');
    expect(fromHtml.fileName).toBe('Ringkasan-HTML.docx');
    const extractedHtmlDoc = await docxEngine.extractTextFromDocx(fromHtml.bytes);
    expect(extractedHtmlDoc).toContain('Ringkasan Proyek');
    expect(extractedHtmlDoc).toContain('Selesai');

    const rtfInput = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}Halo Dunia\\par Baris kedua dari RTF.}';
    const fromRtf = await uc.textOrHtmlToWord('Catatan-RTF', rtfInput, 'rtf');
    expect(fromRtf.fileName).toBe('Catatan-RTF.docx');
    const extractedRtfDoc = await docxEngine.extractTextFromDocx(fromRtf.bytes);
    expect(extractedRtfDoc).toContain('Halo Dunia');
    expect(extractedRtfDoc).toContain('Baris kedua dari RTF.');
  });

  it('renders Word .docx to single image and multi-page ZIP', async () => {
    const realPdf = new PdfEngineAdapter();
    const fakePdf = {
      textToPdf: realPdf.textToPdf.bind(realPdf),
      getPageCount: vi.fn(async () => 2),
      renderPageToImage: vi.fn(async () => TINY_PNG_BYTES),
    } as unknown as IPdfEngine;

    const uc = new WordToolsUseCase(docxEngine, fakePdf, archiveEngine);
    const sampleDocx = await uc.createSampleDocx();

    const multiRes = await uc.wordToImages(sampleDocx, 'png', 150);
    expect(multiRes.primaryArtifact.fileName).toMatch(/\.zip$/);
    expect(multiRes.individualArtifacts).toHaveLength(2);
    expect(multiRes.individualArtifacts[0].fileName).toMatch(/-hal-01\.png$/);
    const zip = await JSZip.loadAsync(multiRes.primaryArtifact.bytes);
    expect(Object.keys(zip.files)).toHaveLength(2);
  });
});

describe('ExcelToolsUseCase (TSV export & Excel/CSV/JSON -> DOCX / HTML)', () => {
  const xlsxEngine = new XlsxEngineAdapter();
  const pdfEngine = new PdfEngineAdapter();
  const docxEngine = new DocxEngineAdapter();
  const uc = new ExcelToolsUseCase(xlsxEngine, pdfEngine, docxEngine);

  it('exports sheet as TSV with tab delimiter', async () => {
    const sample = await uc.createSampleXlsx();
    const tsvRes = await uc.excelToCsvOrJson(sample, 0, 'tsv');
    expect(tsvRes.artifact.fileName).toMatch(/\.tsv$/);
    expect(tsvRes.artifact.mimeType).toBe('text/tab-separated-values;charset=utf-8');
    expect(tsvRes.previewText.startsWith('\uFEFF')).toBe(true);
    expect(tsvRes.previewText).toContain('Kode\tProduk\tKategori');
  });

  it('converts XLSX, CSV, and JSON to real Word .docx (<w:tbl>) and standalone HTML', async () => {
    const sample = await uc.createSampleXlsx();

    const docxRes = await uc.excelToWordOrHtml(sample, 'docx');
    expect(docxRes.artifact.fileName).toMatch(/\.docx$/);
    expect(docxRes.sheetCount).toBe(2);
    const docxZip = await JSZip.loadAsync(docxRes.artifact.bytes);
    const docXml = await docxZip.file('word/document.xml')?.async('string');
    expect(docXml).toContain('<w:tbl>');
    expect(docXml).toContain('Kertas Folio 80gsm');

    const htmlRes = await uc.excelToWordOrHtml(sample, 'html');
    expect(htmlRes.artifact.fileName).toMatch(/\.html$/);
    expect(htmlRes.previewText).toContain('<table>');
    expect(htmlRes.previewText).toContain('Laporan Penjualan');
    expect(htmlRes.previewText).toContain('Inventaris Gudang');

    const csvDoc = makeDoc(
      'data.csv',
      'text/csv',
      new TextEncoder().encode('Nama,Nilai\nAndi,95\nBudi,88')
    );
    const csvToDocx = await uc.excelToWordOrHtml(csvDoc, 'docx');
    const extracted = await docxEngine.extractTextFromDocx(csvToDocx.artifact.bytes);
    expect(extracted).toContain('Andi');
    expect(extracted).toContain('95');

    const jsonDoc = makeDoc(
      'data.json',
      'application/json',
      new TextEncoder().encode(JSON.stringify([{ Kota: 'Jakarta', Populasi: 10500000 }]))
    );
    const jsonToHtml = await uc.excelToWordOrHtml(jsonDoc, 'html');
    expect(jsonToHtml.previewText).toContain('<th>Kota</th>');
    expect(jsonToHtml.previewText).toContain('Jakarta');
  });
});

describe('MediaToolsUseCase & ffmpegArgs (convertAudio & videoToFrames)', () => {
  it('builds ffmpeg args for audio conversion (mp3, wav, m4a, ogg, flac)', () => {
    const flac = buildAudioConvertArgs('in.mp3', 'out.flac', {
      format: 'flac',
      bitrate: '192',
      sampleRate: '44100',
      mono: true,
    });
    expect(flac.format).toEqual({ extension: 'flac', mimeType: 'audio/flac' });
    expect(flac.args).toContain('flac');
    expect(flac.args).not.toContain('-b:a');
    expect(flac.args).toContain('-ac');
    expect(flac.args).toContain('1');
    expect(flac.args).toContain('-ar');
    expect(flac.args).toContain('44100');

    const mp3 = buildAudioConvertArgs('in.wav', 'out.mp3', {
      format: 'mp3',
      bitrate: '256',
      sampleRate: 'original',
      mono: false,
    });
    expect(mp3.args).toContain('libmp3lame');
    expect(mp3.args).toContain('256k');
    expect(mp3.args).not.toContain('-ac');
  });

  it('builds ffmpeg args for videoToFrames (single & interval capped at 20)', () => {
    const single = buildVideoToFramesArgs('in.mp4', 'frame.png', {
      mode: 'single',
      format: 'png',
      timestampSec: 4.5,
    });
    expect(single.args).toEqual(['-ss', '4.5', '-i', 'in.mp4', '-frames:v', '1', 'frame.png']);
    expect(single.maxFrames).toBe(1);

    const interval = buildVideoToFramesArgs('in.mp4', 'frame-%03d.jpg', {
      mode: 'interval',
      format: 'jpg',
      intervalSec: 2,
      maxFrames: 99,
    });
    expect(interval.maxFrames).toBe(20);
    expect(interval.args).toContain('fps=1/2');
    expect(interval.args).toContain('20');
    expect(interval.args).toContain('-q:v');
  });

  it('runs convertAudio (including .webm) and videoToFrames (single & multi-frame ZIP)', async () => {
    const out: MediaEngineOutput = {
      bytes: TINY_PNG_BYTES,
      mimeType: 'image/png',
      extension: 'png',
    };
    const fakeMedia = {
      convertAudio: vi.fn(async () => ({
        bytes: new Uint8Array(64).fill(3),
        mimeType: 'audio/flac',
        extension: 'flac',
      })),
      videoToFrames: vi.fn(async (_in, opts) =>
        opts.mode === 'single' ? [out] : [out, out, out]
      ),
    } as unknown as IMediaEngine;

    const uc = new MediaToolsUseCase(fakeMedia, new JsZipAdapter());

    const webmAudio = makeDoc('rekaman.webm', 'audio/webm', new Uint8Array(128).fill(1));
    const audioRes = await uc.convertAudio(webmAudio, {
      format: 'flac',
      bitrate: '192',
      sampleRate: 'original',
      mono: false,
    });
    expect(audioRes.artifact.fileName).toBe('rekaman-konversi.flac');
    expect(audioRes.artifact.mimeType).toBe('audio/flac');

    const videoFile = makeDoc('klip.mp4', 'video/mp4', new Uint8Array(256).fill(2));
    const singleFrame = await uc.videoToFrames(videoFile, {
      mode: 'single',
      format: 'png',
      timestampSec: 1,
    });
    expect(singleFrame.frameCount).toBe(1);
    expect(singleFrame.primaryArtifact.fileName).toBe('klip-frame-01.png');

    const multiFrames = await uc.videoToFrames(videoFile, {
      mode: 'interval',
      format: 'png',
      intervalSec: 2,
    });
    expect(multiFrames.frameCount).toBe(3);
    expect(multiFrames.primaryArtifact.fileName).toBe('klip-frames-png.zip');
    const zip = await JSZip.loadAsync(multiFrames.primaryArtifact.bytes);
    expect(Object.keys(zip.files)).toEqual([
      'klip-frame-01.png',
      'klip-frame-02.png',
      'klip-frame-03.png',
    ]);
  });
});
