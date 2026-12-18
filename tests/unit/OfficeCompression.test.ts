// @vitest-environment node
import { createCanvas, loadImage } from 'canvas';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { describe, expect, it } from 'vitest';
import { ExcelToolsUseCase } from '@/application/use-cases/ExcelToolsUseCase';
import { CompressFilesUseCase } from '@/application/use-cases/CompressFilesUseCase';
import { WordToolsUseCase } from '@/application/use-cases/WordToolsUseCase';
import type {
  CompressedImageOutput,
  ImageCompressionOptions,
  OfficeCompressionOptions,
} from '@/domain/entities/Compression';
import type { DocumentInput, ImageInputItem } from '@/domain/entities/Document';
import { CancelledError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IImageCompressor } from '@/domain/ports/Engines';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { DocxEngineAdapter } from '@/infrastructure/docx/DocxEngineAdapter';
import {
  OfficeCompressionAdapter,
  readImageWidth,
} from '@/infrastructure/office/OfficeCompressionAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';
import { XlsxEngineAdapter } from '@/infrastructure/xlsx/XlsxEngineAdapter';

/** Real raster re-encoder backed by node-canvas, standing in for the browser canvas compressor. */
class NodeCanvasCompressor implements IImageCompressor {
  public calls: ImageCompressionOptions[] = [];

  public async compressImage(
    image: ImageInputItem,
    options: ImageCompressionOptions
  ): Promise<CompressedImageOutput> {
    this.calls.push(options);
    const img = await loadImage(Buffer.from(image.bytes));
    const isPng = image.mimeType === 'image/png';
    const scale =
      options.resizePreset === 'custom' && options.customWidth
        ? options.customWidth / img.width
        : 1;
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const buffer = isPng
      ? canvas.toBuffer('image/png')
      : canvas.toBuffer('image/jpeg', { quality: options.quality });
    return {
      bytes: new Uint8Array(buffer),
      mimeType: isPng ? 'image/png' : 'image/jpeg',
      extension: isPng ? 'png' : 'jpg',
      width: w,
      height: h,
    };
  }
}

function noisyCanvas(width: number, height: number) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const data = ctx.createImageData(width, height);
  let seed = 1234567;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data.data[i] = seed & 0xff;
    data.data[i + 1] = (seed >> 8) & 0xff;
    data.data[i + 2] = (seed >> 16) & 0xff;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

const baseOptions: OfficeCompressionOptions = {
  imageQuality: 40,
  maxImageWidth: '800',
  stripMetadata: true,
  removeThumbnail: true,
};

function asInput(name: string, bytes: Uint8Array): DocumentInput {
  return {
    id: name,
    name,
    mimeType: 'application/octet-stream',
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

const CORE_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Judul</dc:title>' +
  '<dc:creator>Budi Santoso</dc:creator><cp:lastModifiedBy>Siti</cp:lastModifiedBy></cp:coreProperties>';

async function buildDocxWithImages(source: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(source);
  const png = noisyCanvas(1600, 1200).toBuffer('image/png');
  const jpg = noisyCanvas(1600, 1200).toBuffer('image/jpeg', { quality: 0.98 });
  zip.file('word/media/image1.png', png);
  zip.file('word/media/photo.jpg', jpg);
  zip.file('docProps/thumbnail.jpeg', new Uint8Array(3000).fill(5));
  zip.file('docProps/core.xml', CORE_XML);

  const rels = await zip.file('_rels/.rels')!.async('string');
  zip.file(
    '_rels/.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdThumb" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/></Relationships>'
    )
  );
  const docRels = await zip.file('word/_rels/document.xml.rels')!.async('string');
  zip.file(
    'word/_rels/document.xml.rels',
    docRels.replace(
      '</Relationships>',
      '<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>' +
        '<Relationship Id="rIdImg2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.jpg"/></Relationships>'
    )
  );
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
}

describe('Office compression (docx and xlsx)', () => {
  const docxEngine = new DocxEngineAdapter();
  const xlsxEngine = new XlsxEngineAdapter();
  const wordTools = new WordToolsUseCase(docxEngine);
  const excelTools = new ExcelToolsUseCase(xlsxEngine, new PdfEngineAdapter());
  const imageCompressor = new NodeCanvasCompressor();
  const pdf = new PdfEngineAdapter();
  const useCase = new CompressFilesUseCase(
    pdf,
    imageCompressor,
    new JsZipAdapter(),
    new OfficeCompressionAdapter(imageCompressor)
  );

  it('reads PNG and JPEG widths from headers', () => {
    const canvas = noisyCanvas(37, 11);
    expect(readImageWidth(new Uint8Array(canvas.toBuffer('image/png')))).toBe(37);
    expect(readImageWidth(new Uint8Array(canvas.toBuffer('image/jpeg')))).toBe(37);
    expect(readImageWidth(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('recompresses embedded images, strips metadata and thumbnail, and stays readable by mammoth', async () => {
    const sample = await wordTools.createSampleDocx();
    const source = await buildDocxWithImages(sample.bytes);
    const events: number[] = [];

    const result = await useCase.compressDocx(
      asInput('laporan.docx', source),
      baseOptionsClone(),
      (e) => events.push(e.percent)
    );

    expect(result.keptOriginalBytes).toBe(false);
    expect(result.imagesTotal).toBe(2);
    expect(result.imagesRecompressed).toBe(2);
    expect(result.stats.alreadyOptimal).toBe(false);
    expect(result.stats.savedPercent).toBeGreaterThan(50);
    expect(result.artifact.fileName).toBe('laporan-terkompresi.docx');
    expect(result.artifact.bytes.byteLength).toBeLessThan(source.byteLength);
    expect(events.at(-1)).toBe(100);

    const out = await JSZip.loadAsync(result.artifact.bytes);
    expect(out.file('docProps/thumbnail.jpeg')).toBeNull();
    expect(await out.file('_rels/.rels')!.async('string')).not.toContain('thumbnail');
    const core = await out.file('docProps/core.xml')!.async('string');
    expect(core).toContain('<dc:creator></dc:creator>');
    expect(core).toContain('<cp:lastModifiedBy></cp:lastModifiedBy>');
    expect(core).toContain('<dc:title>Judul</dc:title>');

    const png = await out.file('word/media/image1.png')!.async('uint8array');
    expect(readImageWidth(png)).toBe(800);
    const jpg = await out.file('word/media/photo.jpg')!.async('uint8array');
    expect(readImageWidth(jpg)).toBe(800);
    const jpgOriginal = (await JSZip.loadAsync(source)).file('word/media/photo.jpg')!;
    expect(jpg.byteLength).toBeLessThan((await jpgOriginal.async('uint8array')).byteLength);

    const raw = await mammoth.extractRawText({
      buffer: Buffer.from(result.artifact.bytes),
    });
    expect(raw.value).toContain('Laporan Ringkas Operasional Kuartal I');
    const html = await docxEngine.extractHtmlFromDocx(result.artifact.bytes);
    expect(html).toContain('Laporan Ringkas');
  });

  it('keeps metadata and thumbnail when options are off', async () => {
    const sample = await wordTools.createSampleDocx();
    const source = await buildDocxWithImages(sample.bytes);
    const result = await useCase.compressDocx(asInput('a.docx', source), {
      imageQuality: 80,
      maxImageWidth: 'original',
      stripMetadata: false,
      removeThumbnail: false,
    });
    const out = await JSZip.loadAsync(result.artifact.bytes);
    expect(out.file('docProps/thumbnail.jpeg')).not.toBeNull();
    expect(await out.file('docProps/core.xml')!.async('string')).toContain('Budi Santoso');
    const png = await out.file('word/media/image1.png')!.async('uint8array');
    expect(readImageWidth(png)).toBe(1600);
  });

  it('clamps image quality into 30-95', async () => {
    const sample = await wordTools.createSampleDocx();
    const source = await buildDocxWithImages(sample.bytes);
    const before = imageCompressor.calls.length;
    await useCase.compressDocx(asInput('a.docx', source), { ...baseOptionsClone(), imageQuality: 5 });
    await useCase.compressDocx(asInput('a.docx', source), { ...baseOptionsClone(), imageQuality: 200 });
    const qualities = imageCompressor.calls.slice(before).map((c) => c.quality);
    expect(Math.min(...qualities)).toBeCloseTo(0.3);
    expect(Math.max(...qualities)).toBeCloseTo(0.95);
  });

  it('compresses a plain generated docx with DEFLATE 9 and still opens', async () => {
    const sample = await wordTools.createSampleDocx();
    const stored = await JSZip.loadAsync(sample.bytes);
    const storedBytes = await stored.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const result = await useCase.compressDocx(asInput('plain.docx', storedBytes), baseOptionsClone());
    expect(result.imagesTotal).toBe(0);
    expect(result.stats.alreadyOptimal).toBe(false);
    expect(result.artifact.bytes.byteLength).toBeLessThan(storedBytes.byteLength);
    const text = await docxEngine.extractTextFromDocx(result.artifact.bytes);
    expect(text).toContain('Redaksi & Tata Letak');
  });

  it('reports alreadyOptimal and keeps original bytes when output is not smaller', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document/>');
    zip.file('[Content_Types].xml', '<Types/>');
    const tiny = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    const result = await useCase.compressDocx(asInput('tiny.docx', tiny), {
      ...baseOptionsClone(),
      stripMetadata: false,
      removeThumbnail: false,
    });
    expect(result.keptOriginalBytes).toBe(true);
    expect(result.stats.alreadyOptimal).toBe(true);
    expect(result.stats.savedBytes).toBe(0);
    expect(Array.from(result.artifact.bytes)).toEqual(Array.from(tiny));
  });

  it('compresses xlsx with media and the result is readable by XlsxEngineAdapter', async () => {
    const sample = await excelTools.createSampleXlsx();
    const before = await xlsxEngine.readXlsx(sample.bytes);
    const zip = await JSZip.loadAsync(sample.bytes);
    zip.file('xl/media/logo.png', noisyCanvas(1200, 900).toBuffer('image/png'));
    zip.file('docProps/core.xml', CORE_XML);
    zip.file('docProps/thumbnail.png', new Uint8Array(2500).fill(9));
    const source = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });

    const result = await useCase.compressXlsx(asInput('penjualan.xlsx', source), baseOptionsClone());
    expect(result.imagesRecompressed).toBe(1);
    expect(result.artifact.fileName).toBe('penjualan-terkompresi.xlsx');
    expect(result.artifact.mimeType).toContain('spreadsheetml');
    expect(result.stats.savedPercent).toBeGreaterThan(30);

    const out = await JSZip.loadAsync(result.artifact.bytes);
    expect(out.file('docProps/thumbnail.png')).toBeNull();
    expect(await out.file('docProps/core.xml')!.async('string')).toContain('<dc:creator></dc:creator>');
    expect(readImageWidth(await out.file('xl/media/logo.png')!.async('uint8array'))).toBe(800);

    const after = await xlsxEngine.readXlsx(result.artifact.bytes);
    expect(after.sheets.map((s) => s.name)).toEqual(before.sheets.map((s) => s.name));
    expect(after.sheets[0].rows).toEqual(before.sheets[0].rows);
  });

  it('rejects wrong extensions, empty and non-OOXML files', async () => {
    const sample = await wordTools.createSampleDocx();
    await expect(useCase.compressXlsx(asInput('a.docx', sample.bytes), baseOptionsClone())).rejects.toBeInstanceOf(InvalidFileError);
    await expect(useCase.compressDocx(asInput('a.docx', new Uint8Array(0)), baseOptionsClone())).rejects.toBeInstanceOf(InvalidFileError);
    await expect(useCase.compressDocx(asInput('a.docx', new Uint8Array([1, 2, 3, 4])), baseOptionsClone())).rejects.toBeInstanceOf(InvalidFileError);
    const xlsx = await excelTools.createSampleXlsx();
    await expect(useCase.compressDocx(asInput('a.docx', xlsx.bytes), baseOptionsClone())).rejects.toBeInstanceOf(InvalidFileError);
  });

  it('honours abort signals', async () => {
    const sample = await wordTools.createSampleDocx();
    const controller = new AbortController();
    controller.abort();
    await expect(
      useCase.compressDocx(asInput('a.docx', sample.bytes), baseOptionsClone(), undefined, controller.signal)
    ).rejects.toBeInstanceOf(CancelledError);
  });

  it('steps through office targetSizeKb presets, stops early on hit, and keeps smallest on miss', async () => {
    const seen: OfficeCompressionOptions[] = [];
    const sizesByQuality: Record<number, number> = {
      78: 4000,
      55: 1800,
      35: 900,
    };
    const stubOffice = {
      compressOoxml: async (
        _bytes: Uint8Array,
        _kind: 'docx' | 'xlsx',
        opts: OfficeCompressionOptions
      ) => {
        seen.push(opts);
        return {
          bytes: new Uint8Array(sizesByQuality[opts.imageQuality] ?? 5000),
          imagesTotal: 2,
          imagesRecompressed: 2,
        };
      },
    };
    const targetUseCase = new CompressFilesUseCase(
      pdf,
      imageCompressor,
      new JsZipAdapter(),
      stubOffice
    );

    const hit = await targetUseCase.compressDocx(
      asInput('proposal.docx', new Uint8Array(6000)),
      {
        imageQuality: 80,
        maxImageWidth: 'original',
        stripMetadata: false,
        removeThumbnail: false,
        targetSizeKb: 2,
      }
    );

    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({
      imageQuality: 78,
      maxImageWidth: '1600',
      stripMetadata: true,
      removeThumbnail: true,
    });
    expect(seen[1]).toMatchObject({
      imageQuality: 55,
      maxImageWidth: '1080',
      stripMetadata: true,
      removeThumbnail: true,
    });
    expect(hit.stats.targetSizeBytes).toBe(2048);
    expect(hit.stats.targetSizeMet).toBe(true);
    expect(hit.artifact.sizeBytes).toBe(1800);

    seen.length = 0;
    const miss = await targetUseCase.compressXlsx(
      asInput('data.xlsx', new Uint8Array(6000)),
      {
        imageQuality: 80,
        maxImageWidth: 'original',
        stripMetadata: false,
        removeThumbnail: false,
        targetSizeKb: 0.5,
      }
    );

    expect(seen).toHaveLength(3);
    expect(seen[2]).toMatchObject({
      imageQuality: 35,
      maxImageWidth: '720',
    });
    expect(miss.stats.targetSizeBytes).toBe(512);
    expect(miss.stats.targetSizeMet).toBe(false);
    expect(miss.artifact.sizeBytes).toBe(900);

    await expect(
      targetUseCase.compressDocx(asInput('bad.docx', new Uint8Array(1000)), {
        ...baseOptionsClone(),
        targetSizeKb: -10,
      })
    ).rejects.toBeInstanceOf(InvalidFileError);
  });
});

function baseOptionsClone(): OfficeCompressionOptions {
  return { ...baseOptions };
}
