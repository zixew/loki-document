import type { DocumentInput, OutputArtifact } from '@/domain/entities/Document';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IPdfEngine } from '@/domain/ports/Engines';

export class MergePdfUseCase {
  private readonly pdfEngine: IPdfEngine;

  constructor(pdfEngine: IPdfEngine) {
    this.pdfEngine = pdfEngine;
  }

  public async inspectPageCount(bytes: Uint8Array): Promise<number> {
    try {
      const count = await this.pdfEngine.getPageCount(bytes);
      if (count < 1) {
        throw new InvalidFileError('Berkas PDF tidak memiliki halaman.');
      }
      return count;
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      throw new InvalidFileError('Berkas PDF tidak valid atau rusak.');
    }
  }

  public async execute(
    files: DocumentInput[],
    outputName = 'LokiDocument-Gabungan.pdf',
    signal?: AbortSignal
  ): Promise<OutputArtifact> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (files.length < 2) {
      throw new InvalidFileError(
        'Tambahkan minimal 2 berkas PDF untuk digabungkan.'
      );
    }
    if (files.some((f) => f.bytes.byteLength === 0)) {
      throw new InvalidFileError('Salah satu berkas PDF kosong dan tidak dapat digabungkan.');
    }

    try {
      const mergedBytes = await this.pdfEngine.mergePdfs(
        files.map((item) => item.bytes)
      );
      if (signal?.aborted) {
        throw new CancelledError();
      }
      const pageCount = await this.pdfEngine.getPageCount(mergedBytes);
      if (signal?.aborted) {
        throw new CancelledError();
      }
      const finalName = outputName.toLowerCase().endsWith('.pdf')
        ? outputName
        : `${outputName}.pdf`;

      return {
        fileName: finalName,
        mimeType: 'application/pdf',
        bytes: mergedBytes,
        sizeBytes: mergedBytes.byteLength,
        pageCount,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menggabungkan berkas PDF.';
      throw new ConversionFailedError(message);
    }
  }
}
