import { createWorker } from 'tesseract.js';
import type {
  OcrLanguage,
  PageLayoutData,
  PositionedTextItem,
} from '@/domain/entities/Document';
import { CancelledError, ConversionFailedError } from '@/domain/errors/DomainError';
import type { IOcrEngine } from '@/domain/ports/Engines';

/**
 * OCR runtime files are copied into public/ocr by scripts/copy-ocr-assets.mjs,
 * so the worker, wasm core and language data never come from a third-party CDN.
 */
function resolveOcrPaths(): { workerPath: string; corePath: string; langPath: string } {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  const root = `${origin}${base}ocr`;
  return {
    workerPath: `${root}/worker.min.js`,
    corePath: `${root}/core`,
    langPath: `${root}/lang`,
  };
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }
  return null;
}

export class TesseractOcrAdapter implements IOcrEngine {
  public async recognize(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<string> {
    const layout = await this.runWorker(imageBytes, language, false, onProgress, signal);
    return layout.plainText;
  }

  public async recognizeWithLayout(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<PageLayoutData> {
    const layout = await this.runWorker(imageBytes, language, true, onProgress, signal);
    return layout.pageLayout;
  }

  private async runWorker(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    includeBlocks: boolean,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<{ plainText: string; pageLayout: PageLayoutData }> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const worker = await createWorker(language, 1, {
      ...resolveOcrPaths(),
      logger: (message) => {
        if (message.status === 'recognizing text' && typeof message.progress === 'number') {
          onProgress?.(Math.max(0, Math.min(1, message.progress)));
        }
      },
    });

    let terminated = false;
    const terminateOnce = async () => {
      if (terminated) {
        return;
      }
      terminated = true;
      try {
        await worker.terminate();
      } catch {
        // Ignore teardown errors when worker was already aborted
      }
    };

    const handleAbort = () => {
      void terminateOnce();
    };

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    try {
      if (signal?.aborted) {
        throw new CancelledError();
      }
      const copy = new Uint8Array(imageBytes);
      const blob = new Blob([copy], { type: 'image/png' });
      const result = includeBlocks
        ? await worker.recognize(blob, undefined, { blocks: true })
        : await worker.recognize(blob);

      if (signal?.aborted) {
        throw new CancelledError();
      }

      const plainText = result.data.text ?? '';
      const items: PositionedTextItem[] = [];
      let maxRight = 0;
      let maxBottom = 0;

      if (includeBlocks && Array.isArray(result.data.blocks)) {
        for (const block of result.data.blocks) {
          for (const paragraph of block.paragraphs ?? []) {
            for (const line of paragraph.lines ?? []) {
              for (const word of line.words ?? []) {
                const text = (word.text ?? '').trim();
                if (!text || !word.bbox) {
                  continue;
                }
                const { x0, y0, x1, y1 } = word.bbox;
                const width = Math.max(1, x1 - x0);
                const height = Math.max(8, y1 - y0);
                maxRight = Math.max(maxRight, x1);
                maxBottom = Math.max(maxBottom, y1);

                const fontHint = (word.font_name ?? '').toLowerCase();
                items.push({
                  text,
                  x: x0,
                  y: y0,
                  width,
                  height,
                  fontSize: Math.max(8, Math.round(height * 0.85)),
                  isBold: /bold|black|heavy|demi/.test(fontHint),
                  isItalic: /italic|oblique/.test(fontHint),
                });
              }
            }
          }
        }
      }

      if (includeBlocks && items.length === 0 && plainText.trim().length > 0) {
        const lines = plainText
          .replace(/\r\n/g, '\n')
          .split(/\n+/)
          .map((l) => l.trim())
          .filter((l) => l.length > 0);
        lines.forEach((line, idx) => {
          const y = 48 + idx * 18;
          const width = Math.min(515, Math.max(40, line.length * 6));
          maxRight = Math.max(maxRight, 40 + width);
          maxBottom = Math.max(maxBottom, y + 12);
          items.push({
            text: line,
            x: 40,
            y,
            width,
            height: 12,
            fontSize: 11,
            isBold: false,
            isItalic: false,
          });
        });
      }

      const pngSize = readPngSize(imageBytes);
      const pageWidth = pngSize?.width ?? Math.max(595, Math.ceil(maxRight + 40));
      const pageHeight = pngSize?.height ?? Math.max(842, Math.ceil(maxBottom + 40));

      return {
        plainText,
        pageLayout: {
          pageWidth,
          pageHeight,
          items,
        },
      };
    } catch (error) {
      if (signal?.aborted || error instanceof CancelledError) {
        throw new CancelledError();
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menjalankan pemindaian OCR.';
      throw new ConversionFailedError(`OCR gagal: ${message}`);
    } finally {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
      await terminateOnce();
    }
  }
}
