import { Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from 'docx';
import mammoth from 'mammoth';
import type { IDocxEngine } from '@/domain/ports/Engines';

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
