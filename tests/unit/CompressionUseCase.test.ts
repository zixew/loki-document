import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { CompressFilesUseCase } from '@/application/use-cases/CompressFilesUseCase';
import {
  calculateCompressionStats,
  PDF_COMPRESSION_PRESETS,
  type ImageCompressionOptions,
  type PdfCompressionOptions,
} from '@/domain/entities/Compression';
import type { DocumentInput, ProgressEvent } from '@/domain/entities/Document';
import { CancelledError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IImageCompressor, IPdfEngine } from '@/domain/ports/Engines';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';
import {
  getToolsByCategory,
  TOOL_CATALOG,
} from '@/presentation/data/toolCatalog';

function makeDoc(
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

describe('Compression Suite (Domain, CompressFilesUseCase, Catalog)', () => {
  const realPdf = new PdfEngineAdapter();
  const archiveEngine = new JsZipAdapter();

  describe('calculateCompressionStats', () => {
    it('computes accurate byte savings and rounded percentage', () => {
      const stats = calculateCompressionStats(1000, 425);
      expect(stats).toEqual({
        originalBytes: 1000,
        compressedBytes: 425,
        savedBytes: 575,
        savedPercent: 57.5,
        alreadyOptimal: false,
      });
    });

    it('marks alreadyOptimal honestly when compressedBytes >= originalBytes', () => {
      const equalStats = calculateCompressionStats(500, 500);
      expect(equalStats.alreadyOptimal).toBe(true);
      expect(equalStats.savedBytes).toBe(0);
      expect(equalStats.savedPercent).toBe(0);

      const largerStats = calculateCompressionStats(500, 620);
      expect(largerStats.alreadyOptimal).toBe(true);
      expect(largerStats.compressedBytes).toBe(620);
      expect(largerStats.savedBytes).toBe(0);
    });

    it('populates targetSizeBytes and targetSizeMet when targetSizeBytes is provided', () => {
      const met = calculateCompressionStats(5000, 1800, 2048);
      expect(met.targetSizeBytes).toBe(2048);
      expect(met.targetSizeMet).toBe(true);

      const missed = calculateCompressionStats(5000, 2500, 2048);
      expect(missed.targetSizeBytes).toBe(2048);
      expect(missed.targetSizeMet).toBe(false);
    });
  });

  describe('PDF Compression (real pdf-lib structure mode + raster pipeline)', () => {
    it('strips PDF metadata and re-saves with object streams in structure mode', async () => {
      const doc = await PDFDocument.create();
      doc.setTitle('Laporan Rahasia');
      doc.setAuthor('Tim Redaksi');
      doc.setSubject('Audit Internal');
      doc.setProducer('Studio Lama');
      doc.setCreator('Editor Lama');
      doc.addPage([595, 842]);
      const sourceBytes = await doc.save({ useObjectStreams: false });

      const useCase = new CompressFilesUseCase(realPdf, realPdf, archiveEngine);
      const events: ProgressEvent[] = [];
      const options: PdfCompressionOptions = {
        preset: 'custom',
        engineMode: 'structure',
        dpi: 150,
        jpegQuality: 0.78,
        grayscale: false,
        stripMetadata: true,
      };

      const result = await useCase.compressPdf(
        makeDoc('laporan-audit.pdf', 'application/pdf', sourceBytes),
        options,
        (evt) => events.push(evt)
      );

      expect(result.artifact.fileName).toBe('laporan-audit-terkompresi.pdf');
      expect(result.artifact.mimeType).toBe('application/pdf');
      expect(result.artifact.pageCount).toBe(1);
      expect(result.usedEngineMode).toBe('structure');
      expect(events.at(-1)?.percent).toBe(100);

      const reloaded = await PDFDocument.load(result.artifact.bytes);
      expect(reloaded.getPageCount()).toBe(1);
      expect(reloaded.getTitle() ?? '').toBe('');
      expect(reloaded.getAuthor() ?? '').toBe('');
      expect(reloaded.getSubject() ?? '').toBe('');
    });

    it('honestly reports alreadyOptimal and keeps original bytes if structure mode without stripMetadata is not smaller', async () => {
      const doc = await PDFDocument.create();
      doc.addPage([595, 842]);
      const alreadyCompact = await doc.save({ useObjectStreams: true });

      const stubPdf: IPdfEngine = {
        getPageCount: (b) => realPdf.getPageCount(b),
        extractTextPerPage: (b) => realPdf.extractTextPerPage(b),
        extractPositionedTextPerPage: (b) => realPdf.extractPositionedTextPerPage(b),
        renderPageToImage: vi.fn(),
        renderPageThumbnail: vi.fn(),
        imagesToPdf: (i, o) => realPdf.imagesToPdf(i, o),
        textToPdf: (t, p, o) => realPdf.textToPdf(t, p, o),
        tablesToPdf: (t, s, o) => realPdf.tablesToPdf(t, s, o),
        applyEditsAndExport: (s, p, a) => realPdf.applyEditsAndExport(s, p, a),
        mergePdfs: (f) => realPdf.mergePdfs(f),
        splitPdf: (b, r) => realPdf.splitPdf(b, r),
        compressPdf: vi.fn(async () => new Uint8Array(alreadyCompact.byteLength + 120)),
      };

      const useCase = new CompressFilesUseCase(stubPdf, realPdf, archiveEngine);
      const result = await useCase.compressPdf(
        makeDoc('ringkas.pdf', 'application/pdf', alreadyCompact),
        {
          preset: 'low',
          ...PDF_COMPRESSION_PRESETS.low,
        }
      );

      expect(result.keptOriginalBytes).toBe(true);
      expect(result.stats.alreadyOptimal).toBe(true);
      expect(result.artifact.sizeBytes).toBe(alreadyCompact.byteLength);
    });

    it('passes raster DPI, JPEG quality, grayscale, and stripMetadata to pdfEngine and computes savings', async () => {
      const bigDoc = await PDFDocument.create();
      bigDoc.addPage([595, 842]);
      bigDoc.addPage([595, 842]);
      const bigBytes = await bigDoc.save({ useObjectStreams: false });

      const smallerDoc = await PDFDocument.create();
      smallerDoc.addPage([595, 842]);
      smallerDoc.addPage([595, 842]);
      const smallerBytes = await smallerDoc.save({ useObjectStreams: true });

      const paddedOriginal = new Uint8Array(smallerBytes.byteLength + 4000);
      paddedOriginal.set(bigBytes.slice(0, Math.min(bigBytes.byteLength, paddedOriginal.length)));

      const compressSpy = vi.fn(async (_b, _opts, onProgress) => {
        onProgress?.(0.5, 'Mengompresi halaman 1 dari 2...');
        onProgress?.(1, 'Selesai');
        return smallerBytes;
      });

      const stubPdf: IPdfEngine = {
        getPageCount: () => Promise.resolve(2),
        extractTextPerPage: vi.fn(),
        extractPositionedTextPerPage: vi.fn(),
        renderPageToImage: vi.fn(),
        renderPageThumbnail: vi.fn(),
        imagesToPdf: vi.fn(),
        textToPdf: vi.fn(),
        tablesToPdf: vi.fn(),
        applyEditsAndExport: vi.fn(),
        mergePdfs: vi.fn(),
        splitPdf: vi.fn(),
        compressPdf: compressSpy,
      };

      const useCase = new CompressFilesUseCase(stubPdf, realPdf, archiveEngine);
      const options: PdfCompressionOptions = {
        preset: 'extreme',
        engineMode: 'raster',
        dpi: 96,
        jpegQuality: 0.52,
        grayscale: true,
        stripMetadata: true,
      };

      const result = await useCase.compressPdf(
        makeDoc('brosur-besar.pdf', 'application/pdf', paddedOriginal),
        options
      );

      expect(compressSpy).toHaveBeenCalledTimes(1);
      expect(compressSpy.mock.calls[0][1]).toEqual(options);
      expect(result.stats.alreadyOptimal).toBe(false);
      expect(result.stats.savedBytes).toBe(
        paddedOriginal.byteLength - smallerBytes.byteLength
      );
      expect(result.stats.savedPercent).toBeGreaterThan(50);
    });

    it('stops after structure mode when targetSizeKb is already met', async () => {
      const compressSpy = vi.fn(async () => new Uint8Array(1500));
      const stubPdf: IPdfEngine = {
        getPageCount: () => Promise.resolve(1),
        extractTextPerPage: vi.fn(),
        extractPositionedTextPerPage: vi.fn(),
        renderPageToImage: vi.fn(),
        renderPageThumbnail: vi.fn(),
        imagesToPdf: vi.fn(),
        textToPdf: vi.fn(),
        tablesToPdf: vi.fn(),
        applyEditsAndExport: vi.fn(),
        mergePdfs: vi.fn(),
        splitPdf: vi.fn(),
        compressPdf: compressSpy,
      };

      const useCase = new CompressFilesUseCase(stubPdf, realPdf, archiveEngine);
      const result = await useCase.compressPdf(
        makeDoc('ringkas.pdf', 'application/pdf', new Uint8Array(4000)),
        {
          preset: 'low',
          ...PDF_COMPRESSION_PRESETS.low,
          targetSizeKb: 2,
        }
      );

      expect(compressSpy).toHaveBeenCalledTimes(1);
      expect(result.usedEngineMode).toBe('structure');
      expect(result.stats.targetSizeBytes).toBe(2048);
      expect(result.stats.targetSizeMet).toBe(true);
    });

    it('steps through raster presets for targetSizeKb, stops early on hit, and keeps smallest on miss', async () => {
      const sizesByDpi: Record<number, number> = {
        150: 4000,
        120: 1800,
        96: 1200,
        72: 900,
      };
      const compressSpy = vi.fn(async (_b, opts: PdfCompressionOptions) => {
        const size = opts.engineMode === 'structure' ? 5000 : (sizesByDpi[opts.dpi] ?? 3000);
        return new Uint8Array(size);
      });
      const stubPdf: IPdfEngine = {
        getPageCount: () => Promise.resolve(1),
        extractTextPerPage: vi.fn(),
        extractPositionedTextPerPage: vi.fn(),
        renderPageToImage: vi.fn(),
        renderPageThumbnail: vi.fn(),
        imagesToPdf: vi.fn(),
        textToPdf: vi.fn(),
        tablesToPdf: vi.fn(),
        applyEditsAndExport: vi.fn(),
        mergePdfs: vi.fn(),
        splitPdf: vi.fn(),
        compressPdf: compressSpy,
      };

      const useCase = new CompressFilesUseCase(stubPdf, realPdf, archiveEngine);
      const hit = await useCase.compressPdf(
        makeDoc('besar.pdf', 'application/pdf', new Uint8Array(6000)),
        {
          preset: 'recommended',
          ...PDF_COMPRESSION_PRESETS.recommended,
          targetSizeKb: 2,
        }
      );

      expect(compressSpy).toHaveBeenCalledTimes(2);
      expect(compressSpy.mock.calls[0][1].dpi).toBe(150);
      expect(compressSpy.mock.calls[0][1].jpegQuality).toBe(0.75);
      expect(compressSpy.mock.calls[1][1].dpi).toBe(120);
      expect(compressSpy.mock.calls[1][1].jpegQuality).toBe(0.58);
      expect(hit.stats.targetSizeMet).toBe(true);
      expect(hit.artifact.sizeBytes).toBe(1800);

      compressSpy.mockClear();
      const miss = await useCase.compressPdf(
        makeDoc('besar.pdf', 'application/pdf', new Uint8Array(6000)),
        {
          preset: 'recommended',
          ...PDF_COMPRESSION_PRESETS.recommended,
          targetSizeKb: 0.5,
        }
      );

      expect(compressSpy).toHaveBeenCalledTimes(4);
      expect(miss.stats.targetSizeBytes).toBe(512);
      expect(miss.stats.targetSizeMet).toBe(false);
      expect(miss.artifact.sizeBytes).toBe(900);

      await expect(
        useCase.compressPdf(
          makeDoc('besar.pdf', 'application/pdf', new Uint8Array(1000)),
          {
            preset: 'recommended',
            ...PDF_COMPRESSION_PRESETS.recommended,
            targetSizeKb: 0,
          }
        )
      ).rejects.toThrow(InvalidFileError);
    });
  });

  describe('Image Batch Compression (single file vs multi-file ZIP)', () => {
    const stubImageCompressor: IImageCompressor = {
      compressImage: vi.fn(async (img, opts) => {
        const ext = opts.outputFormat === 'original' ? 'png' : opts.outputFormat;
        const mime =
          ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
        const shrunkLen = Math.max(12, Math.floor(img.bytes.byteLength * 0.4));
        return {
          bytes: new Uint8Array(shrunkLen).fill(7),
          mimeType: mime,
          extension: ext,
          width: 800,
          height: 600,
        };
      }),
    };

    const defaultImgOptions: ImageCompressionOptions = {
      outputFormat: 'webp',
      quality: 0.8,
      resizePreset: '1280',
      lockAspectRatio: true,
      grayscale: false,
    };

    it('exports a single compressed image directly without ZIP', async () => {
      const useCase = new CompressFilesUseCase(
        realPdf,
        stubImageCompressor,
        archiveEngine
      );
      const inputBytes = new Uint8Array(2000).fill(1);

      const result = await useCase.compressImages(
        [makeDoc('banner.png', 'image/png', inputBytes)],
        defaultImgOptions
      );

      expect(result.primaryArtifact.fileName).toBe('banner-kompres.webp');
      expect(result.primaryArtifact.mimeType).toBe('image/webp');
      expect(result.items).toHaveLength(1);
      expect(result.totalStats.savedPercent).toBe(60);
      expect(result.items[0].width).toBe(800);
      expect(result.items[0].height).toBe(600);
    });

    it('packages multiple compressed images into a real ZIP archive and deduplicates names', async () => {
      const useCase = new CompressFilesUseCase(
        realPdf,
        stubImageCompressor,
        archiveEngine
      );
      const a = makeDoc('foto.png', 'image/png', new Uint8Array(3000).fill(2));
      const b = makeDoc('foto.jpg', 'image/jpeg', new Uint8Array(2000).fill(3));

      const result = await useCase.compressImages([a, b], defaultImgOptions);

      expect(result.primaryArtifact.fileName).toBe(
        'LokiDocument-Gambar-Terkompresi.zip'
      );
      expect(result.primaryArtifact.mimeType).toBe('application/zip');
      expect(result.individualArtifacts).toHaveLength(2);
      expect(result.totalStats.originalBytes).toBe(5000);
      expect(result.totalStats.compressedBytes).toBe(2000);
      expect(result.totalStats.savedPercent).toBe(60);

      const zip = await JSZip.loadAsync(result.primaryArtifact.bytes);
      expect(Object.keys(zip.files).sort()).toEqual([
        'foto-kompres-2.webp',
        'foto-kompres.webp',
      ]);
    });

    it('switches PNG to webp and binary-searches quality to meet targetSizeKb, stepping down dimensions if needed', async () => {
      const seenOpts: ImageCompressionOptions[] = [];
      const dynamicCompressor: IImageCompressor = {
        compressImage: vi.fn(async (_img, opts) => {
          seenOpts.push(opts);
          const dimFactor =
            opts.resizePreset === '800' ? 0.35 : opts.resizePreset === '1280' ? 0.6 : 1;
          const bytesLen = Math.round(5000 * opts.quality * dimFactor);
          const ext = opts.outputFormat === 'original' ? 'png' : opts.outputFormat;
          return {
            bytes: new Uint8Array(bytesLen),
            mimeType: ext === 'webp' ? 'image/webp' : 'image/jpeg',
            extension: ext,
            width: opts.resizePreset === '800' ? 800 : opts.resizePreset === '1280' ? 1280 : 1920,
            height: 600,
          };
        }),
      };

      const useCase = new CompressFilesUseCase(realPdf, dynamicCompressor, archiveEngine);
      const fit = await useCase.compressImages(
        [makeDoc('grafik.png', 'image/png', new Uint8Array(5000))],
        {
          outputFormat: 'png',
          quality: 0.9,
          resizePreset: 'original',
          lockAspectRatio: true,
          grayscale: false,
          targetSizeKb: 2,
        }
      );

      expect(seenOpts.every((o) => o.outputFormat === 'webp')).toBe(true);
      expect(fit.primaryArtifact.fileName).toBe('grafik-kompres.webp');
      expect(fit.items[0].stats.targetSizeBytes).toBe(2048);
      expect(fit.items[0].stats.targetSizeMet).toBe(true);
      expect(fit.items[0].artifact.sizeBytes).toBeLessThanOrEqual(2048);

      seenOpts.length = 0;
      const stepped = await useCase.compressImages(
        [makeDoc('besar.jpg', 'image/jpeg', new Uint8Array(5000))],
        {
          outputFormat: 'jpg',
          quality: 0.9,
          resizePreset: 'original',
          lockAspectRatio: true,
          grayscale: false,
          targetSizeKb: 0.4,
        }
      );

      expect(seenOpts.some((o) => o.resizePreset === '1280')).toBe(true);
      expect(seenOpts.some((o) => o.resizePreset === '800')).toBe(true);
      expect(stepped.items[0].stats.targetSizeBytes).toBe(410);
      expect(stepped.items[0].stats.targetSizeMet).toBe(true);
      expect(stepped.totalStats.targetSizeMet).toBe(true);
    });

    it('rejects empty inputs, unsupported formats, and aborted signals cleanly', async () => {
      const useCase = new CompressFilesUseCase(
        realPdf,
        stubImageCompressor,
        archiveEngine
      );

      await expect(
        useCase.compressPdf(
          makeDoc('not-pdf.txt', 'text/plain', new Uint8Array([1, 2, 3])),
          { preset: 'recommended', ...PDF_COMPRESSION_PRESETS.recommended }
        )
      ).rejects.toThrow(InvalidFileError);

      await expect(
        useCase.compressImages([], defaultImgOptions)
      ).rejects.toThrow(InvalidFileError);

      await expect(
        useCase.compressImages(
          [makeDoc('archive.zip', 'application/zip', new Uint8Array([1, 2]))],
          defaultImgOptions
        )
      ).rejects.toThrow(InvalidFileError);

      const controller = new AbortController();
      controller.abort();
      await expect(
        useCase.compressImages(
          [makeDoc('foto.png', 'image/png', new Uint8Array([1, 2, 3]))],
          defaultImgOptions,
          undefined,
          controller.signal
        )
      ).rejects.toThrow(CancelledError);
    });
  });

  describe('Tool Catalog Integrity', () => {
    it('registers all compression, video, and cross-extension tools for 40 tools total', () => {
      expect(TOOL_CATALOG).toHaveLength(40);
      expect(getToolsByCategory('pdf')).toHaveLength(10);
      expect(getToolsByCategory('gambar')).toHaveLength(7);
      expect(getToolsByCategory('word')).toHaveLength(8);
      expect(getToolsByCategory('excel')).toHaveLength(7);
      expect(getToolsByCategory('video')).toHaveLength(11);
      expect(TOOL_CATALOG.some((t) => t.path === '/kompres-pdf')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/kompres-gambar')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/kompres-word')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/kompres-excel')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/kompres-video')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/kompres-audio')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/konversi-gambar')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/gambar-ke-teks')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/pdf-ke-teks')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/word-ke-gambar')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/excel-ke-word')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/konversi-audio')).toBe(true);
      expect(TOOL_CATALOG.some((t) => t.path === '/video-ke-gambar')).toBe(true);
    });
  });
});
