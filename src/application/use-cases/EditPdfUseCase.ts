import type {
  OutputArtifact,
  PdfAnnotation,
  PdfPageItem,
} from '@/domain/entities/Document';
import {
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IPdfEngine } from '@/domain/ports/Engines';
import { stripExtension } from '../services/FileNameHelper';

export interface LoadedPdfEditorDocument {
  fileName: string;
  sourceBytes: Uint8Array;
  pages: PdfPageItem[];
}

export class EditPdfUseCase {
  private readonly pdfEngine: IPdfEngine;

  constructor(pdfEngine: IPdfEngine) {
    this.pdfEngine = pdfEngine;
  }

  public async loadDocument(
    fileName: string,
    bytes: Uint8Array
  ): Promise<LoadedPdfEditorDocument> {
    if (bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas PDF kosong dan tidak dapat dibuka.');
    }

    try {
      const pageCount = await this.pdfEngine.getPageCount(bytes);
      if (pageCount === 0) {
        throw new InvalidFileError('Berkas PDF tidak memiliki halaman.');
      }

      const pages: PdfPageItem[] = [];
      for (let i = 0; i < pageCount; i += 1) {
        const thumbnailDataUrl = await this.pdfEngine.renderPageThumbnail(
          bytes,
          i,
          160
        );
        pages.push({
          id: `page-src-${i}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourcePageIndex: i,
          rotation: 0,
          thumbnailDataUrl,
          label: `Halaman ${i + 1}`,
        });
      }

      return {
        fileName,
        sourceBytes: bytes,
        pages,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      throw new InvalidFileError(
        'Gagal membaca berkas PDF. Pastikan berkas tidak rusak atau terkunci kata sandi.'
      );
    }
  }

  public async renderPagePreview(
    sourceBytes: Uint8Array,
    sourcePageIndex: number,
    maxWidth = 760
  ): Promise<string> {
    return this.pdfEngine.renderPageThumbnail(sourceBytes, sourcePageIndex, maxWidth);
  }

  public async exportEditedPdf(
    fileName: string,
    sourceBytes: Uint8Array,
    pages: PdfPageItem[],
    annotations: PdfAnnotation[]
  ): Promise<OutputArtifact> {
    if (pages.length === 0) {
      throw new InvalidFileError('Dokumen harus memiliki minimal 1 halaman untuk diekspor.');
    }

    try {
      const editedBytes = await this.pdfEngine.applyEditsAndExport(
        sourceBytes,
        pages,
        annotations
      );
      const baseName = stripExtension(fileName);

      return {
        fileName: `${baseName}-suntingan.pdf`,
        mimeType: 'application/pdf',
        bytes: editedBytes,
        sizeBytes: editedBytes.byteLength,
        pageCount: pages.length,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal mengekspor suntingan PDF.';
      throw new ConversionFailedError(message);
    }
  }
}
