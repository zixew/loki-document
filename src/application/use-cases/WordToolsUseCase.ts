import type {
  DocumentInput,
  DpiOption,
  ImageExportFormat,
  OutputArtifact,
} from '@/domain/entities/Document';
import type { WordExportTarget, WordSourceKind } from '@/domain/entities/OfficeTools';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IArchiveEngine, IDocxEngine, IPdfEngine } from '@/domain/ports/Engines';
import { parseHtmlToStructuredPage } from '@/application/services/HtmlToStructuredParser';
import { stripRtfControlWords } from './ConvertDocumentUseCase';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const IMAGE_MIME_MAP: Record<ImageExportFormat, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

function stripExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '').trim() || 'Dokumen-LokiDocument';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/gi, (full, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&#(\d+);/g, (full, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function stripHtmlTagsRaw(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(stripHtmlTagsRaw(html))
    .replace(/\s+/g, ' ')
    .trim();
}

function convertHtmlTableToMarkdown(tableHtml: string): string {
  const rowMatches = Array.from(tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
  if (rowMatches.length === 0) {
    return '';
  }

  const matrix: string[][] = [];
  for (const rowMatch of rowMatches) {
    const cellMatches = Array.from(
      rowMatch[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)
    );
    const cells = cellMatches.map((c) => stripHtmlTagsRaw(c[1]).replace(/\|/g, '\\|'));
    if (cells.length > 0) {
      matrix.push(cells);
    }
  }

  if (matrix.length === 0) {
    return '';
  }

  const colCount = Math.max(...matrix.map((r) => r.length));
  const normalizeRow = (row: string[]) => {
    const padded = [...row];
    while (padded.length < colCount) {
      padded.push('');
    }
    return `| ${padded.join(' | ')} |`;
  };

  const lines: string[] = [];
  lines.push(normalizeRow(matrix[0]));
  lines.push(`| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
  for (let i = 1; i < matrix.length; i += 1) {
    lines.push(normalizeRow(matrix[i]));
  }
  return `\n\n${lines.join('\n')}\n\n`;
}

function htmlToMarkdown(html: string): string {
  let md = html;

  md = md.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (full) =>
    convertHtmlTableToMarkdown(full)
  );

  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, inner: string) => `\n\n# ${stripHtmlTagsRaw(inner)}\n\n`);
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner: string) => `\n\n## ${stripHtmlTagsRaw(inner)}\n\n`);
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, inner: string) => `\n\n### ${stripHtmlTagsRaw(inner)}\n\n`);
  md = md.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_, inner: string) => `\n\n#### ${stripHtmlTagsRaw(inner)}\n\n`);
  md = md.replace(/<h[56][^>]*>([\s\S]*?)<\/h[56]>/gi, (_, inner: string) => `\n\n##### ${stripHtmlTagsRaw(inner)}\n\n`);

  md = md.replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');
  md = md.replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');

  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => `- ${stripHtmlTagsRaw(inner)}\n`);
  md = md.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');

  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, inner: string) => {
    const cleaned = inner.replace(/<[^>]+>/g, '').trim();
    return cleaned ? `${cleaned}\n\n` : '';
  });

  md = decodeHtmlEntities(md.replace(/<[^>]+>/g, ''));

  return md
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildStandaloneHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 16px;
      line-height: 1.65;
      color: #1a1816;
      background: #faf8f5;
      max-width: 800px;
      margin: 40px auto;
      padding: 0 24px;
    }
    h1, h2, h3, h4 {
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #11100e;
      line-height: 1.3;
      margin-top: 1.5em;
      margin-bottom: 0.6em;
    }
    p {
      margin: 0 0 1em;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1.25em 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 0.94rem;
    }
    th, td {
      border: 1px solid #d0d7de;
      padding: 8px 12px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f3f5f4;
      font-weight: 600;
      color: #11100e;
    }
    img {
      max-width: 100%;
      height: auto;
      display: block;
      margin: 1em 0;
    }
    ul, ol {
      padding-left: 1.5em;
      margin: 0 0 1em;
    }
    li {
      margin-bottom: 0.35em;
    }
    blockquote {
      border-left: 3px solid #d0d7de;
      margin: 1em 0;
      padding-left: 1em;
      color: #4a453e;
    }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

function wrapStandaloneHtml(title: string, bodyHtml: string): string {
  return buildStandaloneHtml(title, bodyHtml);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export class WordToolsUseCase {
  private readonly docxEngine: IDocxEngine;
  private readonly pdfEngine?: IPdfEngine;
  private readonly archiveEngine?: IArchiveEngine;

  constructor(
    docxEngine: IDocxEngine,
    pdfEngine?: IPdfEngine,
    archiveEngine?: IArchiveEngine
  ) {
    this.docxEngine = docxEngine;
    this.pdfEngine = pdfEngine;
    this.archiveEngine = archiveEngine;
  }

  public async mergeDocx(
    files: DocumentInput[],
    outputName = 'LokiDocument-Gabungan.docx',
    insertPageBreaks = true,
    signal?: AbortSignal
  ): Promise<OutputArtifact> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (files.length < 2) {
      throw new InvalidFileError(
        'Tambahkan minimal 2 berkas Word (.docx) untuk digabungkan.'
      );
    }
    if (files.some((f) => f.bytes.byteLength === 0)) {
      throw new InvalidFileError(
        'Salah satu berkas Word kosong dan tidak dapat digabungkan.'
      );
    }

    try {
      const mergedBytes = await this.docxEngine.mergeDocxFiles(
        files.map((f) => ({ name: f.name, bytes: f.bytes })),
        insertPageBreaks
      );
      if (signal?.aborted) {
        throw new CancelledError();
      }
      const finalName = outputName.toLowerCase().endsWith('.docx')
        ? outputName
        : `${outputName}.docx`;

      return {
        fileName: finalName,
        mimeType: DOCX_MIME,
        bytes: mergedBytes,
        sizeBytes: mergedBytes.byteLength,
        pageCount: files.length,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menggabungkan berkas Word.';
      throw new ConversionFailedError(message);
    }
  }

  public async wordToTextOrHtml(
    file: DocumentInput,
    target: WordExportTarget,
    signal?: AbortSignal
  ): Promise<{
    artifact: OutputArtifact;
    previewText: string;
    wordCount: number;
    charCount: number;
  }> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!file.bytes || file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas Word kosong dan tidak dapat diproses.');
    }

    const baseName = stripExtension(file.name);

    try {
      let outputText = '';
      let plainForCount = '';
      let mimeType = 'text/plain;charset=utf-8';
      let ext: string = target;

      if (target === 'txt') {
        outputText = (await this.docxEngine.extractTextFromDocx(file.bytes)).trim();
        plainForCount = outputText;
        mimeType = 'text/plain;charset=utf-8';
        ext = 'txt';
      } else if (target === 'html') {
        const bodyHtml = await this.docxEngine.extractHtmlFromDocx(file.bytes);
        outputText = wrapStandaloneHtml(baseName, bodyHtml);
        plainForCount = stripHtmlTags(bodyHtml);
        mimeType = 'text/html;charset=utf-8';
        ext = 'html';
      } else {
        const bodyHtml = await this.docxEngine.extractHtmlFromDocx(file.bytes);
        outputText = htmlToMarkdown(bodyHtml);
        plainForCount = stripHtmlTags(bodyHtml);
        mimeType = 'text/markdown;charset=utf-8';
        ext = 'md';
      }

      if (signal?.aborted) {
        throw new CancelledError();
      }

      const bytes = new TextEncoder().encode(outputText);
      const artifact: OutputArtifact = {
        fileName: `${baseName}.${ext}`,
        mimeType,
        bytes,
        sizeBytes: bytes.byteLength,
        pageCount: 1,
      };

      return {
        artifact,
        previewText: outputText,
        wordCount: countWords(plainForCount),
        charCount: plainForCount.length,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal mengekstrak isi berkas Word (.docx).';
      throw new ConversionFailedError(message);
    }
  }

  public async markdownToWord(
    title: string,
    markdownText: string,
    signal?: AbortSignal
  ): Promise<OutputArtifact> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!markdownText || markdownText.trim().length === 0) {
      throw new InvalidFileError(
        'Masukkan teks Markdown terlebih dahulu sebelum membuat berkas Word.'
      );
    }

    const cleanTitle = title.trim() || 'Dokumen-Markdown';

    try {
      const docxBytes = await this.docxEngine.generateDocxFromMarkdown(
        cleanTitle,
        markdownText
      );
      if (signal?.aborted) {
        throw new CancelledError();
      }

      const safeFileBase = cleanTitle
        .replace(/\.docx$/i, '')
        .replace(/[<>:"/\\|?*]/g, '-')
        .trim() || 'Dokumen-Markdown';

      return {
        fileName: `${safeFileBase}.docx`,
        mimeType: DOCX_MIME,
        bytes: docxBytes,
        sizeBytes: docxBytes.byteLength,
        pageCount: 1,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal mengonversi Markdown ke berkas Word.';
      throw new ConversionFailedError(message);
    }
  }

  public async textOrHtmlToWord(
    title: string,
    content: string,
    sourceKind: WordSourceKind,
    signal?: AbortSignal
  ): Promise<OutputArtifact> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!content || content.trim().length === 0) {
      throw new InvalidFileError(
        'Masukkan konten teks, Markdown, HTML, atau RTF terlebih dahulu sebelum membuat berkas Word.'
      );
    }

    if (sourceKind === 'md') {
      return this.markdownToWord(title, content, signal);
    }

    const cleanTitle = title.trim() || 'Dokumen-LokiDocument';

    try {
      let docxBytes: Uint8Array;

      if (sourceKind === 'html') {
        const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(content);
        const bodyHtml = bodyMatch ? bodyMatch[1] : content;
        const cleanedHtml = bodyHtml
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<style[\s\S]*?<\/style>/gi, '');
        const markdown = htmlToMarkdown(cleanedHtml);
        if (!markdown) {
          throw new InvalidFileError('Berkas HTML tidak memiliki teks yang dapat dikonversi.');
        }
        docxBytes = await this.docxEngine.generateDocxFromMarkdown(cleanTitle, markdown);
      } else if (sourceKind === 'rtf') {
        const plainText = stripRtfControlWords(content);
        if (!plainText) {
          throw new InvalidFileError('Berkas RTF tidak memiliki konten teks yang dapat dibaca.');
        }
        docxBytes = await this.docxEngine.generateDocx(cleanTitle, [plainText]);
      } else {
        docxBytes = await this.docxEngine.generateDocx(cleanTitle, [content.trim()]);
      }

      if (signal?.aborted) {
        throw new CancelledError();
      }

      const safeFileBase =
        cleanTitle
          .replace(/\.docx$/i, '')
          .replace(/[<>:"/\\|?*]/g, '-')
          .trim() || 'Dokumen-LokiDocument';

      return {
        fileName: `${safeFileBase}.docx`,
        mimeType: DOCX_MIME,
        bytes: docxBytes,
        sizeBytes: docxBytes.byteLength,
        pageCount: 1,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal mengonversi konten ke berkas Word (.docx).';
      throw new ConversionFailedError(message);
    }
  }

  public async wordToImages(
    file: DocumentInput,
    format: ImageExportFormat,
    dpi: DpiOption = 150,
    signal?: AbortSignal
  ): Promise<{
    primaryArtifact: OutputArtifact;
    individualArtifacts: OutputArtifact[];
  }> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!this.pdfEngine) {
      throw new ConversionFailedError('Mesin render halaman PDF tidak tersedia.');
    }
    if (!file.bytes || file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas Word kosong dan tidak dapat diproses.');
    }

    const baseName = stripExtension(file.name);

    try {
      let pdfBytes: Uint8Array;

      if (this.pdfEngine.structuredToPdf) {
        const bodyHtml = await this.docxEngine.extractHtmlFromDocx(file.bytes);
        if (signal?.aborted) {
          throw new CancelledError();
        }
        const structuredPage = parseHtmlToStructuredPage(bodyHtml);
        if (structuredPage.blocks.length > 0) {
          pdfBytes = await this.pdfEngine.structuredToPdf(baseName, [structuredPage]);
        } else {
          const rawText = await this.docxEngine.extractTextFromDocx(file.bytes);
          if (signal?.aborted) {
            throw new CancelledError();
          }
          const paragraphs = rawText
            .replace(/\r\n/g, '\n')
            .split(/\n+/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0);
          if (paragraphs.length === 0) {
            throw new InvalidFileError('Berkas Word tidak memiliki konten teks untuk dirender.');
          }
          pdfBytes = await this.pdfEngine.textToPdf(baseName, paragraphs);
        }
      } else {
        const rawText = await this.docxEngine.extractTextFromDocx(file.bytes);
        if (signal?.aborted) {
          throw new CancelledError();
        }

        const paragraphs = rawText
          .replace(/\r\n/g, '\n')
          .split(/\n+/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0);

        if (paragraphs.length === 0) {
          throw new InvalidFileError('Berkas Word tidak memiliki konten teks untuk dirender.');
        }

        pdfBytes = await this.pdfEngine.textToPdf(baseName, paragraphs);
      }

      if (signal?.aborted) {
        throw new CancelledError();
      }

      const totalPages = await this.pdfEngine.getPageCount(pdfBytes);
      if (totalPages === 0) {
        throw new ConversionFailedError('Gagal merender halaman dokumen Word.');
      }

      const individualArtifacts: OutputArtifact[] = [];
      for (let i = 0; i < totalPages; i += 1) {
        if (signal?.aborted) {
          throw new CancelledError();
        }
        const imgBytes = await this.pdfEngine.renderPageToImage(
          pdfBytes,
          i,
          format,
          dpi
        );
        const pageTag = String(i + 1).padStart(2, '0');
        individualArtifacts.push({
          fileName: `${baseName}-hal-${pageTag}.${format}`,
          mimeType: IMAGE_MIME_MAP[format],
          bytes: imgBytes,
          sizeBytes: imgBytes.byteLength,
          pageCount: 1,
        });
      }

      if (individualArtifacts.length === 1) {
        return {
          primaryArtifact: individualArtifacts[0],
          individualArtifacts,
        };
      }

      if (!this.archiveEngine) {
        throw new ConversionFailedError('Mesin pengemasan ZIP tidak tersedia.');
      }

      const zipBytes = await this.archiveEngine.createZip(
        individualArtifacts.map((art) => ({
          fileName: art.fileName,
          bytes: art.bytes,
        }))
      );
      if (signal?.aborted) {
        throw new CancelledError();
      }

      const primaryArtifact: OutputArtifact = {
        fileName: `${baseName}-${format}-${dpi}dpi.zip`,
        mimeType: 'application/zip',
        bytes: zipBytes,
        sizeBytes: zipBytes.byteLength,
        pageCount: totalPages,
      };

      return {
        primaryArtifact,
        individualArtifacts,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Gagal merender berkas Word menjadi gambar.';
      throw new ConversionFailedError(message);
    }
  }

  public async createSampleDocx(): Promise<DocumentInput> {
    const sampleMarkdown = [
      '# Laporan Ringkas Operasional Kuartal I',
      '',
      'Dokumen contoh ini dihasilkan langsung oleh studio LokiDocument untuk menguji konversi, ekstraksi, dan penggabungan berkas Word (.docx) secara lokal.',
      '',
      '## Ringkasan Pencapaian Utama',
      '- Pertumbuhan distribusi cetak naik 18% dibanding kuartal sebelumnya.',
      '- Waktu pemrosesan arsip digital turun menjadi kurang dari 2 menit per berkas.',
      '- Seluruh dokumen diproses di perangkat pengguna tanpa unggahan ke server luar.',
      '',
      '## Rekapitulasi Anggaran Divisi',
      '| Divisi | Anggaran (Rp) | Realisasi (Rp) | Status |',
      '| --- | --- | --- | --- |',
      '| Redaksi & Tata Letak | 45.000.000 | 42.500.000 | Sesuai |',
      '| Produksi Cetak | 78.000.000 | 76.200.000 | Sesuai |',
      '| Distribusi Regional | 32.000.000 | 30.800.000 | Hemat |',
      '| Total | 155.000.000 | 149.500.000 | Optimal |',
    ].join('\n');

    const bytes = await this.docxEngine.generateDocxFromMarkdown(
      'Laporan Ringkas Operasional Kuartal I',
      sampleMarkdown
    );

    return {
      id: `sample-docx-${Date.now()}`,
      name: 'Contoh-Laporan-LokiDocument.docx',
      mimeType: DOCX_MIME,
      bytes,
      sizeBytes: bytes.byteLength,
    };
  }
}
