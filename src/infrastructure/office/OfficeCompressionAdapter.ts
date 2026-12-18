import JSZip from 'jszip';
import type {
  ImageCompressionOptions,
  OfficeCompressionEngineOutput,
  OfficeCompressionOptions,
  OfficeDocumentKind,
} from '@/domain/entities/Compression';
import { CancelledError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IImageCompressor, IOfficeCompressor } from '@/domain/ports/Engines';

const MEDIA_PATTERN = /^(?:word|xl)\/media\/[^/]+\.(png|jpe?g)$/i;
const MIN_IMAGE_BYTES = 2048;

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

/** Reads pixel width from a PNG or JPEG header without decoding the image. */
export function readImageWidth(bytes: Uint8Array): number | null {
  if (
    bytes.length > 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
  }

  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
      const isFrame =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) {
        return (bytes[offset + 7] << 8) | bytes[offset + 8];
      }
      offset += 2 + length;
    }
  }
  return null;
}

function blankXmlTags(xml: string, tags: string[]): string {
  let next = xml;
  for (const tag of tags) {
    const pair = new RegExp(`(<${tag}(?:\\s[^>]*)?>)[\\s\\S]*?(</${tag}>)`, 'g');
    next = next.replace(pair, '$1$2');
  }
  return next;
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError();
  }
}

export class OfficeCompressionAdapter implements IOfficeCompressor {
  constructor(private readonly imageCompressor: IImageCompressor) {}

  public async compressOoxml(
    bytes: Uint8Array,
    kind: OfficeDocumentKind,
    options: OfficeCompressionOptions,
    onProgress?: (progress0to1: number, message: string) => void,
    signal?: AbortSignal
  ): Promise<OfficeCompressionEngineOutput> {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(bytes);
    } catch {
      throw new InvalidFileError('Berkas bukan arsip Office (OOXML) yang valid.');
    }

    const mainPart = kind === 'docx' ? 'word/document.xml' : 'xl/workbook.xml';
    if (!zip.file(mainPart)) {
      throw new InvalidFileError(
        `Berkas tidak berisi ${mainPart}, sehingga bukan .${kind} yang valid.`
      );
    }

    checkAbort(signal);

    if (options.removeThumbnail) {
      await this.removeThumbnail(zip);
    }
    if (options.stripMetadata) {
      await this.stripMetadata(zip);
    }

    const mediaNames = Object.keys(zip.files).filter(
      (name) => !zip.files[name].dir && MEDIA_PATTERN.test(name)
    );

    let recompressed = 0;
    for (let i = 0; i < mediaNames.length; i += 1) {
      checkAbort(signal);
      const name = mediaNames[i];
      onProgress?.(
        0.1 + (i / Math.max(1, mediaNames.length)) * 0.7,
        `Mengompresi gambar ${i + 1} dari ${mediaNames.length}...`
      );
      if (await this.recompressImage(zip, name, options)) {
        recompressed += 1;
      }
    }

    checkAbort(signal);
    onProgress?.(0.85, 'Mengemas ulang arsip dengan DEFLATE level 9...');

    const output = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
    });

    return {
      bytes: output,
      imagesTotal: mediaNames.length,
      imagesRecompressed: recompressed,
    };
  }

  private async removeThumbnail(zip: JSZip): Promise<void> {
    const thumbs = Object.keys(zip.files).filter((n) =>
      /^docProps\/thumbnail\.[a-z0-9]+$/i.test(n)
    );
    if (thumbs.length === 0) {
      return;
    }
    for (const name of thumbs) {
      zip.remove(name);
    }
    const rels = zip.file('_rels/.rels');
    if (rels) {
      const xml = await rels.async('string');
      const cleaned = xml.replace(
        /<Relationship\b[^>]*Target="docProps\/thumbnail\.[a-z0-9]+"[^>]*\/>/gi,
        ''
      );
      zip.file('_rels/.rels', cleaned);
    }
  }

  private async stripMetadata(zip: JSZip): Promise<void> {
    const core = zip.file('docProps/core.xml');
    if (core) {
      const xml = await core.async('string');
      zip.file('docProps/core.xml', blankXmlTags(xml, ['dc:creator', 'cp:lastModifiedBy']));
    }
    const app = zip.file('docProps/app.xml');
    if (app) {
      const xml = await app.async('string');
      zip.file('docProps/app.xml', blankXmlTags(xml, ['Company', 'Manager']));
    }
  }

  private async recompressImage(
    zip: JSZip,
    name: string,
    options: OfficeCompressionOptions
  ): Promise<boolean> {
    const entry = zip.file(name);
    if (!entry) {
      return false;
    }
    const original = await entry.async('uint8array');
    if (original.byteLength < MIN_IMAGE_BYTES) {
      return false;
    }

    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const width = readImageWidth(original);
    const limit = options.maxImageWidth === 'original' ? 0 : Number(options.maxImageWidth);
    const shouldResize = limit > 0 && width !== null && width > limit;

    const compressionOptions: ImageCompressionOptions = {
      outputFormat: 'original',
      quality: Math.max(0.3, Math.min(0.95, options.imageQuality / 100)),
      resizePreset: shouldResize ? 'custom' : 'original',
      customWidth: shouldResize ? limit : undefined,
      lockAspectRatio: true,
      grayscale: false,
    };

    try {
      const result = await this.imageCompressor.compressImage(
        { name, mimeType: MIME_BY_EXT[ext] ?? 'image/png', bytes: original },
        compressionOptions
      );
      const sameFamily =
        (ext === 'png' && result.extension === 'png') ||
        (/^jpe?g$/.test(ext) && result.extension === 'jpg');
      if (!sameFamily || result.bytes.byteLength >= original.byteLength) {
        return false;
      }
      zip.file(name, result.bytes);
      return true;
    } catch {
      // An undecodable image stays untouched so the document keeps rendering.
      return false;
    }
  }
}
