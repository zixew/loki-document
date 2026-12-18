import type {
  DocumentInput,
  OutputArtifact,
  SplitResult,
} from '@/domain/entities/Document';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IArchiveEngine, IPdfEngine } from '@/domain/ports/Engines';
import { stripExtension } from '../services/FileNameHelper';
import { PageRangeParser } from '../services/PageRangeParser';

export class SplitPdfUseCase {
  private readonly pdfEngine: IPdfEngine;
  private readonly archiveEngine: IArchiveEngine;
  private readonly parser: PageRangeParser;

  constructor(
    pdfEngine: IPdfEngine,
    archiveEngine: IArchiveEngine,
    parser: PageRangeParser = new PageRangeParser()
  ) {
    this.pdfEngine = pdfEngine;
    this.archiveEngine = archiveEngine;
    this.parser = parser;
  }

  public async execute(
    file: DocumentInput,
    rawRanges: string,
    signal?: AbortSignal
  ): Promise<SplitResult> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!file || file.bytes.byteLength === 0) {
      throw new InvalidFileError('Pilih berkas PDF yang akan dipisahkan terlebih dahulu.');
    }

    let totalPages: number;
    try {
      totalPages = await this.pdfEngine.getPageCount(file.bytes);
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      throw new InvalidFileError('Berkas PDF tidak valid atau rusak.');
    }

    if (signal?.aborted) {
      throw new CancelledError();
    }

    const parsedRanges = this.parser.parse(rawRanges, totalPages);

    try {
      const splitBuffers = await this.pdfEngine.splitPdf(file.bytes, parsedRanges);
      if (signal?.aborted) {
        throw new CancelledError();
      }
      const baseName = stripExtension(file.name);
      const labelCounts = new Map<string, number>();

      const individualArtifacts: OutputArtifact[] = splitBuffers.map((buf, idx) => {
        const range = parsedRanges[idx];
        const rangePages = range.endPage - range.startPage + 1;
        const count = (labelCounts.get(range.label) ?? 0) + 1;
        labelCounts.set(range.label, count);
        const suffix = count > 1 ? `-${count}` : '';
        return {
          fileName: `${baseName}-${range.label}${suffix}.pdf`,
          mimeType: 'application/pdf',
          bytes: buf,
          sizeBytes: buf.byteLength,
          pageCount: rangePages,
        };
      });

      if (individualArtifacts.length === 1) {
        return {
          primaryArtifact: individualArtifacts[0],
          individualArtifacts,
        };
      }

      const zipBytes = await this.archiveEngine.createZip(
        individualArtifacts.map((item) => ({
          fileName: item.fileName,
          bytes: item.bytes,
        }))
      );
      if (signal?.aborted) {
        throw new CancelledError();
      }

      const zipArtifact: OutputArtifact = {
        fileName: `${baseName}-terpisah.zip`,
        mimeType: 'application/zip',
        bytes: zipBytes,
        sizeBytes: zipBytes.byteLength,
        pageCount: individualArtifacts.reduce((acc, a) => acc + a.pageCount, 0),
      };

      return {
        primaryArtifact: zipArtifact,
        individualArtifacts,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal memisahkan halaman PDF.';
      throw new ConversionFailedError(message);
    }
  }
}
