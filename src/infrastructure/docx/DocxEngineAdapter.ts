import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import mammoth from 'mammoth';
import type { StructuredBlock, StructuredPage } from '@/domain/entities/Document';
import type { IDocxEngine } from '@/domain/ports/Engines';

const ALIGN_MAP = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
} as const;

const HEADING_MAP = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
} as const;

const TABLE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: 'D0D7DE',
} as const;

function buildTable(
  block: Extract<StructuredBlock, { kind: 'table' }>
): Table {
  const colCount = Math.max(
    1,
    block.columnWidthsPct.length,
    ...block.rows.map((r) => r.cells.length)
  );

  const tableRows = block.rows.map((row) => {
    const shading = row.isHeader
      ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F5F4' }
      : row.isTotal
      ? { type: ShadingType.CLEAR, color: 'auto', fill: 'EBF4EE' }
      : undefined;

    const cells: TableCell[] = [];
    for (let c = 0; c < colCount; c += 1) {
      const cellText = row.cells[c] ?? '';
      const widthPct = block.columnWidthsPct[c] ?? Math.floor(100 / colCount);
      const colAlign = block.columnAligns[c] ?? 'left';

      cells.push(
        new TableCell({
          width: { size: widthPct, type: WidthType.PERCENTAGE },
          shading,
          margins: {
            top: 80,
            bottom: 80,
            left: 110,
            right: 110,
          },
          children: [
            new Paragraph({
              alignment: ALIGN_MAP[colAlign],
              spacing: { before: 20, after: 20 },
              children: [
                new TextRun({
                  text: cellText,
                  bold: row.isHeader || row.isTotal,
                  size: 20,
                }),
              ],
            }),
          ],
        })
      );
    }

    return new TableRow({
      tableHeader: row.isHeader,
      children: cells,
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: TABLE_BORDER,
      bottom: TABLE_BORDER,
      left: TABLE_BORDER,
      right: TABLE_BORDER,
      insideHorizontal: TABLE_BORDER,
      insideVertical: TABLE_BORDER,
    },
    rows: tableRows,
  });
}

function buildPageImageParagraph(
  block: Extract<StructuredBlock, { kind: 'page-image' }>,
  isFullVisualReplica: boolean
): Paragraph {
  const srcW = Math.max(1, block.widthPx);
  const srcH = Math.max(1, block.heightPx);
  const maxW = isFullVisualReplica ? 720 : 600;
  const maxH = isFullVisualReplica ? 1020 : 860;
  const scale = Math.min(maxW / srcW, maxH / srcH);
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 0 },
    children: [
      new ImageRun({
        type: 'png',
        data: block.imageBytes,
        transformation: {
          width: targetW,
          height: targetH,
        },
      }),
    ],
  });
}

export class DocxEngineAdapter implements IDocxEngine {
  public async generateDocx(title: string, pagesText: string[]): Promise<Uint8Array> {
    const children: Paragraph[] = [
      new Paragraph({
        text: title || 'Dokumen LokiDocument',
        heading: HeadingLevel.HEADING_1,
      }),
    ];

    pagesText.forEach((pageText, pageIdx) => {
      if (pageIdx > 0) {
        children.push(
          new Paragraph({
            children: [new PageBreak()],
          })
        );
      }

      const lines = pageText
        .replace(/\r\n/g, '\n')
        .split(/\n+/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      if (lines.length === 0) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: '' })],
          })
        );
      } else {
        for (const line of lines) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: line })],
              spacing: { after: 120 },
            })
          );
        }
      }
    });

    const doc = new Document({
      sections: [
        {
          children,
        },
      ],
    });

    const arrayBuffer = await Packer.toArrayBuffer(doc);
    return new Uint8Array(arrayBuffer);
  }

  public async generateStructuredDocx(
    title: string,
    pages: StructuredPage[]
  ): Promise<Uint8Array> {
    const isFullVisualReplica =
      pages.length > 0 &&
      pages.every(
        (page) =>
          page.blocks.length > 0 &&
          page.blocks.every((block) => block.kind === 'page-image')
      );

    const children: Array<Paragraph | Table> = [];

    const firstBlock = pages[0]?.blocks[0];
    const hasLeadingHeading = firstBlock?.kind === 'heading';
    if (!isFullVisualReplica && !hasLeadingHeading && title.trim()) {
      children.push(
        new Paragraph({
          text: title.trim(),
          heading: HeadingLevel.HEADING_1,
          spacing: { after: 160 },
        })
      );
    }

    pages.forEach((page, pageIdx) => {
      if (pageIdx > 0) {
        children.push(
          new Paragraph({
            children: [new PageBreak()],
          })
        );
      }

      if (page.blocks.length === 0) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: '' })],
          })
        );
        return;
      }

      for (const block of page.blocks) {
        if (block.kind === 'heading') {
          children.push(
            new Paragraph({
              text: block.text,
              heading: HEADING_MAP[block.level],
              spacing: { before: 180, after: 100 },
            })
          );
        } else if (block.kind === 'paragraph') {
          children.push(
            new Paragraph({
              alignment: ALIGN_MAP[block.align ?? 'left'],
              spacing: { after: 100 },
              children: [
                new TextRun({
                  text: block.text,
                  bold: block.isBold,
                  italics: block.isItalic,
                  size: 21,
                }),
              ],
            })
          );
        } else if (block.kind === 'table') {
          children.push(buildTable(block));
          children.push(
            new Paragraph({
              spacing: { after: 120 },
              children: [],
            })
          );
        } else if (block.kind === 'page-image') {
          children.push(buildPageImageParagraph(block, isFullVisualReplica));
        }
      }
    });

    const doc = new Document({
      title: title || 'Dokumen LokiDocument',
      sections: [
        {
          properties: isFullVisualReplica
            ? {
                page: {
                  margin: {
                    top: 240,
                    right: 240,
                    bottom: 240,
                    left: 240,
                  },
                },
              }
            : {
                page: {
                  margin: {
                    top: 720,
                    right: 720,
                    bottom: 720,
                    left: 720,
                  },
                },
              },
          children,
        },
      ],
    });

    const arrayBuffer = await Packer.toArrayBuffer(doc);
    return new Uint8Array(arrayBuffer);
  }

  public async extractTextFromDocx(bytes: Uint8Array): Promise<string> {
    const copy = new Uint8Array(bytes);
    const input: { arrayBuffer: ArrayBuffer; buffer?: Uint8Array } = {
      arrayBuffer: copy.buffer,
    };
    if (typeof Buffer !== 'undefined') {
      input.buffer = Buffer.from(copy);
    }
    const result = await mammoth.extractRawText(
      input as Parameters<typeof mammoth.extractRawText>[0]
    );
    return result.value ?? '';
  }
}
