import type { ImageInputItem } from '@/domain/entities/Document';
import type {
  ConvertedImageOutput,
  IcoSizeOption,
  RasterConvertOptions,
  RasterImageTarget,
} from '@/domain/entities/ImageTools';
import { ConversionFailedError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IImageConverter } from '@/domain/ports/Engines';

const RASTER_MIME_MAP: Record<RasterImageTarget, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};

export function parseHexColor(hex?: string): [number, number, number] {
  const raw = (hex ?? '#FFFFFF').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const r = Number.parseInt(raw[0] + raw[0], 16);
    const g = Number.parseInt(raw[1] + raw[1], 16);
    const b = Number.parseInt(raw[2] + raw[2], 16);
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    const r = Number.parseInt(raw.slice(0, 2), 16);
    const g = Number.parseInt(raw.slice(2, 4), 16);
    const b = Number.parseInt(raw.slice(4, 6), 16);
    return [r, g, b];
  }
  return [255, 255, 255];
}

/** Encodes raw RGBA pixels into an uncompressed 24-bit Windows BMP binary. */
export function encodeBmp24(
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
  bgColor: [number, number, number] = [255, 255, 255]
): Uint8Array {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (rgba.length < w * h * 4) {
    throw new InvalidFileError('Data piksel RGBA tidak mencukupi untuk menyandikan BMP.');
  }

  const rowStride = Math.ceil((w * 3) / 4) * 4;
  const pixelArraySize = rowStride * h;
  const headerSize = 54;
  const fileSize = headerSize + pixelArraySize;
  const out = new Uint8Array(fileSize);
  const view = new DataView(out.buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, headerSize, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, w, true);
  view.setInt32(22, h, true); // positive = bottom-up rows
  view.setUint16(26, 1, true); // color planes
  view.setUint16(28, 24, true); // 24-bit BGR
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // 72 DPI X
  view.setInt32(42, 2835, true); // 72 DPI Y
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  const [bgR, bgG, bgB] = bgColor;

  for (let y = 0; y < h; y += 1) {
    const srcRow = h - 1 - y;
    const dstRowOffset = headerSize + y * rowStride;
    for (let x = 0; x < w; x += 1) {
      const srcIdx = (srcRow * w + x) * 4;
      const a = rgba[srcIdx + 3] / 255;
      const r = Math.round(rgba[srcIdx] * a + bgR * (1 - a));
      const g = Math.round(rgba[srcIdx + 1] * a + bgG * (1 - a));
      const b = Math.round(rgba[srcIdx + 2] * a + bgB * (1 - a));
      const dstIdx = dstRowOffset + x * 3;
      out[dstIdx] = b;
      out[dstIdx + 1] = g;
      out[dstIdx + 2] = r;
    }
  }

  return out;
}

/** Wraps a PNG image inside a valid single-entry Windows ICO container (22-byte header). */
export function encodeIcoFromPng(
  pngBytes: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  if (pngBytes.byteLength === 0) {
    throw new InvalidFileError('Data PNG kosong dan tidak dapat dibungkus ke ICO.');
  }

  const headerSize = 22;
  const out = new Uint8Array(headerSize + pngBytes.byteLength);
  const view = new DataView(out.buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, 1, true); // image count = 1

  // ICONDIRENTRY (16 bytes)
  const wByte = width >= 256 ? 0 : Math.max(1, Math.min(255, Math.round(width)));
  const hByte = height >= 256 ? 0 : Math.max(1, Math.min(255, Math.round(height)));
  out[6] = wByte;
  out[7] = hByte;
  out[8] = 0; // color palette count
  out[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.byteLength, true); // image payload size
  view.setUint32(18, headerSize, true); // offset to PNG payload

  out.set(pngBytes, headerSize);
  return out;
}

function readPngHeaderDimensions(
  bytes: Uint8Array
): { width: number; height: number } | null {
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

function resolveMimeType(image: ImageInputItem): string {
  if (image.mimeType && image.mimeType.startsWith('image/')) {
    return image.mimeType;
  }
  const dot = image.name.lastIndexOf('.');
  const ext = dot > 0 ? image.name.slice(dot + 1).toLowerCase() : '';
  return EXT_TO_MIME[ext] ?? 'image/png';
}

async function loadImageElement(image: ImageInputItem): Promise<HTMLImageElement> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new ConversionFailedError(
      'Lingkungan peramban dengan dukungan kanvas 2D diperlukan untuk konversi gambar.'
    );
  }

  const mime = resolveMimeType(image);
  const copy = new Uint8Array(image.bytes.byteLength);
  copy.set(image.bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);

  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(
          new InvalidFileError(
            `Berkas gambar "${image.name}" tidak dapat didekodekan oleh peramban.`
          )
        );
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((res) => resolve(res), mimeType, quality)
  );
  if (!blob) {
    throw new ConversionFailedError(`Gagal menyandikan gambar ke format ${mimeType}.`);
  }
  return new Uint8Array(await blob.arrayBuffer());
}

export class ImageConvertAdapter implements IImageConverter {
  public async convertRaster(
    image: ImageInputItem,
    options: RasterConvertOptions
  ): Promise<ConvertedImageOutput> {
    if (!image.bytes || image.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas gambar kosong dan tidak dapat dikonversi.');
    }

    const img = await loadImageElement(image);
    const naturalW = Math.max(1, img.naturalWidth || img.width || 512);
    const naturalH = Math.max(1, img.naturalHeight || img.height || 512);

    if (options.target === 'ico') {
      const icoSize: IcoSizeOption = options.icoSize ?? 64;
      const canvas = document.createElement('canvas');
      canvas.width = icoSize;
      canvas.height = icoSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new ConversionFailedError('Konteks kanvas 2D tidak tersedia.');
      }
      ctx.clearRect(0, 0, icoSize, icoSize);
      const scale = Math.min(icoSize / naturalW, icoSize / naturalH);
      const drawW = Math.max(1, Math.round(naturalW * scale));
      const drawH = Math.max(1, Math.round(naturalH * scale));
      const offsetX = Math.floor((icoSize - drawW) / 2);
      const offsetY = Math.floor((icoSize - drawH) / 2);
      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

      const pngBytes = await canvasToBytes(canvas, 'image/png');
      const icoBytes = encodeIcoFromPng(pngBytes, icoSize, icoSize);

      return {
        bytes: icoBytes,
        mimeType: RASTER_MIME_MAP.ico,
        extension: 'ico',
        width: icoSize,
        height: icoSize,
      };
    }

    let targetW = naturalW;
    let targetH = naturalH;
    if (options.maxWidth && options.maxWidth > 0 && naturalW > options.maxWidth) {
      const ratio = options.maxWidth / naturalW;
      targetW = Math.max(1, Math.round(options.maxWidth));
      targetH = Math.max(1, Math.round(naturalH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new ConversionFailedError('Konteks kanvas 2D tidak tersedia.');
    }

    const needsOpaqueBg = options.target === 'jpg' || options.target === 'bmp';
    if (needsOpaqueBg || options.backgroundColor) {
      ctx.fillStyle = options.backgroundColor ?? '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    if (options.target === 'bmp') {
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const bmpBytes = encodeBmp24(
        targetW,
        targetH,
        imageData.data,
        parseHexColor(options.backgroundColor)
      );
      return {
        bytes: bmpBytes,
        mimeType: RASTER_MIME_MAP.bmp,
        extension: 'bmp',
        width: targetW,
        height: targetH,
      };
    }

    const mimeType = RASTER_MIME_MAP[options.target];
    const clampedQuality =
      options.target === 'png'
        ? undefined
        : Math.max(0.1, Math.min(1, options.quality ?? 0.9));
    const outBytes = await canvasToBytes(canvas, mimeType, clampedQuality);

    return {
      bytes: outBytes,
      mimeType,
      extension: options.target,
      width: targetW,
      height: targetH,
    };
  }

  public async toPngForEmbedding(
    image: ImageInputItem
  ): Promise<{ bytes: Uint8Array; width: number; height: number }> {
    const pngDims = readPngHeaderDimensions(image.bytes);
    if (pngDims) {
      return {
        bytes: image.bytes,
        width: pngDims.width,
        height: pngDims.height,
      };
    }

    const converted = await this.convertRaster(image, { target: 'png' });
    return {
      bytes: converted.bytes,
      width: converted.width,
      height: converted.height,
    };
  }
}
