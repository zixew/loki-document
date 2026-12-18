import { createWorker } from 'tesseract.js';
import type { OcrLanguage } from '@/domain/entities/Document';
import { CancelledError, ConversionFailedError } from '@/domain/errors/DomainError';
import type { IOcrEngine } from '@/domain/ports/Engines';

export class TesseractOcrAdapter implements IOcrEngine {
  public async recognize(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<string> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const worker = await createWorker(language, 1, {
      logger: (message) => {
        if (message.status === 'recognizing text' && typeof message.progress === 'number') {
          onProgress?.(Math.max(0, Math.min(1, message.progress)));
        }
      },
    });

    const handleAbort = () => {
      void worker.terminate();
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
      const result = await worker.recognize(blob);
      if (signal?.aborted) {
        throw new CancelledError();
      }
      return result.data.text ?? '';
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
      await worker.terminate();
    }
  }
}
