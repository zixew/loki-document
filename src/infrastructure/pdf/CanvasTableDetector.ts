import type {
  PdfEmbeddedImage,
  PdfFilledRect,
  PdfVectorLine,
} from '@/domain/entities/Document';
import type { RasterPageAnalysis } from '@/domain/ports/Engines';

export interface GraphicRegionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RasterTableDetectionResult {
  vectorLines: PdfVectorLine[];
  filledRects: PdfFilledRect[];
  graphicRegions: GraphicRegionBox[];
  colXs: number[];
  rowYs: number[];
}

interface HorizontalRun {
  y: number;
  x1: number;
  x2: number;
}

interface VerticalRun {
  x: number;
  y1: number;
  y2: number;
}

function pixelLuminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Identifies dark achromatic gridline pixels while excluding vivid chromatic
 * fills (such as #FF0000 red weekend rows whose luminance is ~76).
 */
function isGridDarkPixel(r: number, g: number, b: number, a: number): boolean {
  if (a < 128) {
    return false;
  }
  const lum = pixelLuminance(r, g, b);
  if (lum >= 115) {
    return false;
  }
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min <= 50;
}

function toHexByte(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

function rgbToHex(r: number, g: number, b: number): string {
  return `${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return null;
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function clusterAxisValues(values: number[], tol: number): number[] {
  if (values.length === 0) {
    return [];
  }
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: Array<{ sum: number; count: number; avg: number }> = [];
  for (const v of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(v - last.avg) <= tol) {
      last.sum += v;
      last.count += 1;
      last.avg = last.sum / last.count;
    } else {
      clusters.push({ sum: v, count: 1, avg: v });
    }
  }
  return clusters.map((c) => Math.round(c.avg));
}

function rowDarkFraction(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  y: number,
  x1: number,
  x2: number
): number {
  if (y < 0 || y >= height || x2 <= x1) {
    return 0;
  }
  const startX = Math.max(0, Math.floor(x1));
  const endX = Math.min(width - 1, Math.ceil(x2));
  const rowOffset = y * width * 4;
  let total = 0;
  let dark = 0;
  for (let x = startX; x <= endX; x += 3) {
    const idx = rowOffset + x * 4;
    total += 1;
    if (isGridDarkPixel(rgba[idx], rgba[idx + 1], rgba[idx + 2], rgba[idx + 3])) {
      dark += 1;
    }
  }
  return total > 0 ? dark / total : 0;
}

function colDarkFraction(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y1: number,
  y2: number
): number {
  if (x < 0 || x >= width || y2 <= y1) {
    return 0;
  }
  const startY = Math.max(0, Math.floor(y1));
  const endY = Math.min(height - 1, Math.ceil(y2));
  let total = 0;
  let dark = 0;
  for (let y = startY; y <= endY; y += 3) {
    const idx = (y * width + x) * 4;
    total += 1;
    if (isGridDarkPixel(rgba[idx], rgba[idx + 1], rgba[idx + 2], rgba[idx + 3])) {
      dark += 1;
    }
  }
  return total > 0 ? dark / total : 0;
}

function detectHorizontalGridlines(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): HorizontalRun[] {
  const minRunLen = Math.max(80, width * 0.28);
  const rawRuns: HorizontalRun[] = [];

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    let runStart = -1;
    let lastDark = -1;

    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x * 4;
      const dark = isGridDarkPixel(
        rgba[idx],
        rgba[idx + 1],
        rgba[idx + 2],
        rgba[idx + 3]
      );
      if (dark) {
        if (runStart === -1) {
          runStart = x;
        }
        lastDark = x;
      } else if (runStart !== -1 && x - lastDark > 2) {
        if (lastDark - runStart + 1 >= minRunLen) {
          rawRuns.push({ y, x1: runStart, x2: lastDark });
        }
        runStart = -1;
        lastDark = -1;
      }
    }

    if (runStart !== -1 && lastDark - runStart + 1 >= minRunLen) {
      rawRuns.push({ y, x1: runStart, x2: lastDark });
    }
  }

  if (rawRuns.length === 0) {
    return [];
  }

  const yClusterTol = Math.max(4, Math.round(height * 0.004));
  const maxLineThickness = Math.max(6, Math.round(height * 0.008));

  const clusters: Array<{
    yMin: number;
    yMax: number;
    x1: number;
    x2: number;
  }> = [];

  for (const run of rawRuns) {
    let matched = false;
    for (let i = clusters.length - 1; i >= 0; i -= 1) {
      const c = clusters[i];
      if (run.y - c.yMax > yClusterTol) {
        break;
      }
      if (run.x1 <= c.x2 + 12 && run.x2 >= c.x1 - 12) {
        c.yMax = Math.max(c.yMax, run.y);
        c.x1 = Math.min(c.x1, run.x1);
        c.x2 = Math.max(c.x2, run.x2);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({
        yMin: run.y,
        yMax: run.y,
        x1: run.x1,
        x2: run.x2,
      });
    }
  }

  const segments: HorizontalRun[] = [];
  for (const c of clusters) {
    const thickness = c.yMax - c.yMin;
    if (thickness <= maxLineThickness) {
      segments.push({
        y: Math.round((c.yMin + c.yMax) / 2),
        x1: c.x1,
        x2: c.x2,
      });
    } else {
      // Thick dark band (e.g. #333333 header fill): emit only outer border transitions
      const lightAbove =
        c.yMin <= 2 ||
        rowDarkFraction(rgba, width, height, c.yMin - 3, c.x1, c.x2) < 0.45;
      const lightBelow =
        c.yMax >= height - 3 ||
        rowDarkFraction(rgba, width, height, c.yMax + 3, c.x1, c.x2) < 0.45;

      if (lightAbove) {
        segments.push({ y: c.yMin, x1: c.x1, x2: c.x2 });
      }
      if (lightBelow) {
        segments.push({ y: c.yMax, x1: c.x1, x2: c.x2 });
      }
    }
  }

  return segments;
}

function detectVerticalGridlines(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  hSegs: HorizontalRun[]
): VerticalRun[] {
  if (hSegs.length < 2) {
    return [];
  }

  let tableTop = Number.POSITIVE_INFINITY;
  let tableBottom = Number.NEGATIVE_INFINITY;
  let tableLeft = Number.POSITIVE_INFINITY;
  let tableRight = Number.NEGATIVE_INFINITY;

  for (const h of hSegs) {
    if (h.y < tableTop) tableTop = h.y;
    if (h.y > tableBottom) tableBottom = h.y;
    if (h.x1 < tableLeft) tableLeft = h.x1;
    if (h.x2 > tableRight) tableRight = h.x2;
  }

  const tableHeight = tableBottom - tableTop;
  if (tableHeight < 20) {
    return [];
  }

  const minRunLen = Math.max(40, tableHeight * 0.35);
  const scanLeft = Math.max(0, Math.floor(tableLeft) - 4);
  const scanRight = Math.min(width - 1, Math.ceil(tableRight) + 4);
  const scanTop = Math.max(0, Math.floor(tableTop) - 2);
  const scanBottom = Math.min(height - 1, Math.ceil(tableBottom) + 2);

  const rawRuns: VerticalRun[] = [];

  for (let x = scanLeft; x <= scanRight; x += 1) {
    let runStart = -1;
    let lastDark = -1;

    for (let y = scanTop; y <= scanBottom; y += 1) {
      const idx = (y * width + x) * 4;
      const dark = isGridDarkPixel(
        rgba[idx],
        rgba[idx + 1],
        rgba[idx + 2],
        rgba[idx + 3]
      );
      if (dark) {
        if (runStart === -1) {
          runStart = y;
        }
        lastDark = y;
      } else if (runStart !== -1 && y - lastDark > 3) {
        if (lastDark - runStart + 1 >= minRunLen) {
          rawRuns.push({ x, y1: runStart, y2: lastDark });
        }
        runStart = -1;
        lastDark = -1;
      }
    }

    if (runStart !== -1 && lastDark - runStart + 1 >= minRunLen) {
      rawRuns.push({ x, y1: runStart, y2: lastDark });
    }
  }

  if (rawRuns.length === 0) {
    return [];
  }

  const xClusterTol = Math.max(4, Math.round(width * 0.004));
  const maxLineThickness = Math.max(6, Math.round(width * 0.008));

  const clusters: Array<{
    xMin: number;
    xMax: number;
    y1: number;
    y2: number;
  }> = [];

  for (const run of rawRuns) {
    let matched = false;
    for (let i = clusters.length - 1; i >= 0; i -= 1) {
      const c = clusters[i];
      if (run.x - c.xMax > xClusterTol) {
        break;
      }
      if (run.y1 <= c.y2 + 12 && run.y2 >= c.y1 - 12) {
        c.xMax = Math.max(c.xMax, run.x);
        c.y1 = Math.min(c.y1, run.y1);
        c.y2 = Math.max(c.y2, run.y2);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({
        xMin: run.x,
        xMax: run.x,
        y1: run.y1,
        y2: run.y2,
      });
    }
  }

  const segments: VerticalRun[] = [];
  for (const c of clusters) {
    const thickness = c.xMax - c.xMin;
    if (thickness <= maxLineThickness) {
      segments.push({
        x: Math.round((c.xMin + c.xMax) / 2),
        y1: c.y1,
        y2: c.y2,
      });
    } else {
      const lightLeft =
        c.xMin <= 2 ||
        colDarkFraction(rgba, width, height, c.xMin - 3, c.y1, c.y2) < 0.45;
      const lightRight =
        c.xMax >= width - 3 ||
        colDarkFraction(rgba, width, height, c.xMax + 3, c.y1, c.y2) < 0.45;

      if (lightLeft) {
        segments.push({ x: c.xMin, y1: c.y1, y2: c.y2 });
      }
      if (lightRight) {
        segments.push({ x: c.xMax, y1: c.y1, y2: c.y2 });
      }
    }
  }

  return segments;
}

function sampleCellFillColors(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  colXs: number[],
  rowYs: number[]
): PdfFilledRect[] {
  if (colXs.length < 2 || rowYs.length < 2) {
    return [];
  }

  const filledRects: PdfFilledRect[] = [];

  for (let r = 0; r < rowYs.length - 1; r += 1) {
    const yTop = rowYs[r];
    const yBot = rowYs[r + 1];
    const sampleY1 = Math.max(0, Math.ceil(yTop) + 4);
    const sampleY2 = Math.min(height - 1, Math.floor(yBot) - 4);
    if (sampleY2 <= sampleY1) {
      continue;
    }

    for (let c = 0; c < colXs.length - 1; c += 1) {
      const xLeft = colXs[c];
      const xRight = colXs[c + 1];
      const sampleX1 = Math.max(0, Math.ceil(xLeft) + 4);
      const sampleX2 = Math.min(width - 1, Math.floor(xRight) - 4);
      if (sampleX2 <= sampleX1) {
        continue;
      }

      const step = Math.min(
        3,
        Math.max(1, Math.floor(Math.min(sampleX2 - sampleX1, sampleY2 - sampleY1) / 4))
      );

      const buckets = new Map<
        number,
        { count: number; sumR: number; sumG: number; sumB: number }
      >();
      let totalSamples = 0;

      for (let y = sampleY1; y <= sampleY2; y += step) {
        const rowOffset = y * width * 4;
        for (let x = sampleX1; x <= sampleX2; x += step) {
          const idx = rowOffset + x * 4;
          const a = rgba[idx + 3];
          if (a < 128) {
            continue;
          }
          const red = rgba[idx];
          const green = rgba[idx + 1];
          const blue = rgba[idx + 2];
          totalSamples += 1;

          const br = Math.round(red / 16);
          const bg = Math.round(green / 16);
          const bb = Math.round(blue / 16);
          const key = (br << 10) | (bg << 5) | bb;

          const entry = buckets.get(key);
          if (entry) {
            entry.count += 1;
            entry.sumR += red;
            entry.sumG += green;
            entry.sumB += blue;
          } else {
            buckets.set(key, { count: 1, sumR: red, sumG: green, sumB: blue });
          }
        }
      }

      if (totalSamples === 0) {
        continue;
      }

      let best: { count: number; sumR: number; sumG: number; sumB: number } | null = null;
      for (const entry of buckets.values()) {
        if (!best || entry.count > best.count) {
          best = entry;
        }
      }

      if (!best || best.count / totalSamples < 0.35) {
        continue;
      }

      const avgR = Math.round(best.sumR / best.count);
      const avgG = Math.round(best.sumG / best.count);
      const avgB = Math.round(best.sumB / best.count);

      if (avgR > 235 && avgG > 235 && avgB > 235) {
        continue;
      }

      filledRects.push({
        x: xLeft,
        y: yTop,
        width: xRight - xLeft,
        height: yBot - yTop,
        colorHex: rgbToHex(avgR, avgG, avgB),
      });
    }
  }

  return filledRects;
}

function detectNonTableGraphicRegions(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tableTop: number | null,
  tableBottom: number | null
): GraphicRegionBox[] {
  const cellSize = 8;
  const gridW = Math.ceil(width / cellSize);
  const gridH = Math.ceil(height / cellSize);
  const active = new Uint8Array(gridW * gridH);
  const chromatic = new Uint8Array(gridW * gridH);

  for (let gy = 0; gy < gridH; gy += 1) {
    const pyStart = gy * cellSize;
    const pyEnd = Math.min(height, pyStart + cellSize);

    if (
      tableTop !== null &&
      tableBottom !== null &&
      pyEnd > tableTop - 8 &&
      pyStart < tableBottom + 8
    ) {
      continue;
    }

    for (let gx = 0; gx < gridW; gx += 1) {
      const pxStart = gx * cellSize;
      const pxEnd = Math.min(width, pxStart + cellSize);
      let colorCount = 0;
      let inkCount = 0;

      for (let y = pyStart; y < pyEnd; y += 2) {
        const rowOffset = y * width * 4;
        for (let x = pxStart; x < pxEnd; x += 2) {
          const idx = rowOffset + x * 4;
          const a = rgba[idx + 3];
          if (a < 128) {
            continue;
          }
          const r = rgba[idx];
          const g = rgba[idx + 1];
          const b = rgba[idx + 2];
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          if (chroma > 45) {
            colorCount += 1;
          } else if (pixelLuminance(r, g, b) < 160) {
            inkCount += 1;
          }
        }
      }

      const cellIdx = gy * gridW + gx;
      if (colorCount >= 2) {
        active[cellIdx] = 1;
        chromatic[cellIdx] = 1;
      } else if (inkCount >= 4) {
        active[cellIdx] = 1;
      }
    }
  }

  const visited = new Uint8Array(gridW * gridH);
  const regions: GraphicRegionBox[] = [];
  const queue: number[] = [];

  for (let gy = 0; gy < gridH; gy += 1) {
    for (let gx = 0; gx < gridW; gx += 1) {
      const startIdx = gy * gridW + gx;
      if (!active[startIdx] || visited[startIdx]) {
        continue;
      }

      visited[startIdx] = 1;
      queue.length = 0;
      queue.push(startIdx);

      let minGx = gx;
      let maxGx = gx;
      let minGy = gy;
      let maxGy = gy;
      let colorCells = 0;
      let totalCells = 0;

      while (queue.length > 0) {
        const cur = queue.pop() as number;
        const cx = cur % gridW;
        const cy = (cur - cx) / gridW;
        totalCells += 1;
        if (chromatic[cur]) {
          colorCells += 1;
        }
        if (cx < minGx) minGx = cx;
        if (cx > maxGx) maxGx = cx;
        if (cy < minGy) minGy = cy;
        if (cy > maxGy) maxGy = cy;

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = cy + dy;
          if (ny < 0 || ny >= gridH) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= gridW) continue;
            const nIdx = ny * gridW + nx;
            if (active[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              queue.push(nIdx);
            }
          }
        }
      }

      const boxX = Math.max(0, minGx * cellSize - 2);
      const boxY = Math.max(0, minGy * cellSize - 2);
      const boxRight = Math.min(width, (maxGx + 1) * cellSize + 2);
      const boxBottom = Math.min(height, (maxGy + 1) * cellSize + 2);
      const boxW = boxRight - boxX;
      const boxH = boxBottom - boxY;

      const isFullPageBg = boxW >= width * 0.92 && boxH >= height * 0.35;
      if (isFullPageBg) {
        continue;
      }

      const minColorH = Math.max(16, Math.round(height * 0.024));
      const minSigH = Math.max(28, Math.round(height * 0.028));
      const isColoredLogoOrGraphic =
        colorCells >= 2 && boxW >= 16 && boxH >= minColorH;
      const isTallSignature =
        boxH >= minSigH && boxW >= 32 && boxW <= width * 0.65 && totalCells >= 6;

      if (isColoredLogoOrGraphic || isTallSignature) {
        regions.push({ x: boxX, y: boxY, width: boxW, height: boxH });
      }
    }
  }

  regions.sort((a, b) => a.y - b.y || a.x - b.x);
  return regions.slice(0, 12);
}

/**
 * Pure, DOM-free pixel detector for scanned/image PDF table gridlines,
 * cell background colors, and non-table graphic regions (logos/signatures).
 */
export function detectRasterTableAndColors(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): RasterTableDetectionResult {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return {
      vectorLines: [],
      filledRects: [],
      graphicRegions: [],
      colXs: [],
      rowYs: [],
    };
  }

  const hSegs = detectHorizontalGridlines(rgba, width, height);
  const vSegs = detectVerticalGridlines(rgba, width, height, hSegs);

  const vectorLines: PdfVectorLine[] = [];
  for (const h of hSegs) {
    vectorLines.push({ x1: h.x1, y1: h.y, x2: h.x2, y2: h.y });
  }
  for (const v of vSegs) {
    vectorLines.push({ x1: v.x, y1: v.y1, x2: v.x, y2: v.y2 });
  }

  const colTol = Math.max(4, Math.round(width * 0.004));
  const rowTol = Math.max(4, Math.round(height * 0.004));
  const colXs = clusterAxisValues(
    vSegs.map((v) => v.x),
    colTol
  );
  const rowYs = clusterAxisValues(
    hSegs.map((h) => h.y),
    rowTol
  );

  const filledRects = sampleCellFillColors(rgba, width, height, colXs, rowYs);

  const hasTable = colXs.length >= 2 && rowYs.length >= 2;
  const tableTop = hasTable ? rowYs[0] : null;
  const tableBottom = hasTable ? rowYs[rowYs.length - 1] : null;

  const graphicRegions = detectNonTableGraphicRegions(
    rgba,
    width,
    height,
    tableTop,
    tableBottom
  );

  return {
    vectorLines,
    filledRects,
    graphicRegions,
    colXs,
    rowYs,
  };
}

/**
 * Produces an OCR-optimized copy of an RGBA image:
 * 1. Dark-filled cells (#333333 header with white text) are inverted/binarized to black-on-white.
 * 2. Chromatic colored cells (#FF0000 red weekend rows with black text) have their background
 *    cleared to #FFFFFF while keeping dark ink crisp #000000.
 * 3. Detected horizontal and vertical gridlines are painted #FFFFFF (3px band) so Tesseract
 *    never hallucinates '|' pipe artifacts next to cell text.
 */
export function prepareOcrRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  vectorLines: PdfVectorLine[],
  filledRects: PdfFilledRect[]
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);

  for (const rect of filledRects) {
    const parsed = parseHexRgb(rect.colorHex);
    if (!parsed) {
      continue;
    }
    const [bgR, bgG, bgB] = parsed;
    const bgLum = pixelLuminance(bgR, bgG, bgB);
    const bgChroma = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);

    const x1 = Math.max(0, Math.floor(rect.x));
    const y1 = Math.max(0, Math.floor(rect.y));
    const x2 = Math.min(width - 1, Math.ceil(rect.x + rect.width));
    const y2 = Math.min(height - 1, Math.ceil(rect.y + rect.height));

    if (bgChroma > 60) {
      for (let y = y1; y <= y2; y += 1) {
        const rowOffset = y * width * 4;
        for (let x = x1; x <= x2; x += 1) {
          const idx = rowOffset + x * 4;
          const r = out[idx];
          const g = out[idx + 1];
          const b = out[idx + 2];
          const lum = pixelLuminance(r, g, b);
          const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);

          const isDarkText = lum < 90 && dist > 95;
          const isWhiteTextOnDarkChroma = bgLum < 120 && lum > 185 && dist > 140;

          if (isDarkText || isWhiteTextOnDarkChroma) {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 255;
          } else {
            out[idx] = 255;
            out[idx + 1] = 255;
            out[idx + 2] = 255;
            out[idx + 3] = 255;
          }
        }
      }
    } else if (bgLum < 105) {
      const lightThreshold = Math.min(180, bgLum + 55);
      for (let y = y1; y <= y2; y += 1) {
        const rowOffset = y * width * 4;
        for (let x = x1; x <= x2; x += 1) {
          const idx = rowOffset + x * 4;
          const lum = pixelLuminance(out[idx], out[idx + 1], out[idx + 2]);
          if (lum > lightThreshold) {
            out[idx] = 0;
            out[idx + 1] = 0;
            out[idx + 2] = 0;
            out[idx + 3] = 255;
          } else {
            out[idx] = 255;
            out[idx + 1] = 255;
            out[idx + 2] = 255;
            out[idx + 3] = 255;
          }
        }
      }
    }
  }

  for (const line of vectorLines) {
    const dx = Math.abs(line.x2 - line.x1);
    const dy = Math.abs(line.y2 - line.y1);

    if (dy <= 2 && dx >= 4) {
      const x1 = Math.max(0, Math.floor(Math.min(line.x1, line.x2)) - 1);
      const x2 = Math.min(width - 1, Math.ceil(Math.max(line.x1, line.x2)) + 1);
      const yCenter = (line.y1 + line.y2) / 2;
      const y1 = Math.max(0, Math.floor(yCenter) - 1);
      const y2 = Math.min(height - 1, Math.ceil(yCenter) + 1);

      for (let y = y1; y <= y2; y += 1) {
        const rowOffset = y * width * 4;
        for (let x = x1; x <= x2; x += 1) {
          const idx = rowOffset + x * 4;
          out[idx] = 255;
          out[idx + 1] = 255;
          out[idx + 2] = 255;
          out[idx + 3] = 255;
        }
      }
    } else if (dx <= 2 && dy >= 4) {
      const y1 = Math.max(0, Math.floor(Math.min(line.y1, line.y2)) - 1);
      const y2 = Math.min(height - 1, Math.ceil(Math.max(line.y1, line.y2)) + 1);
      const xCenter = (line.x1 + line.x2) / 2;
      const x1 = Math.max(0, Math.floor(xCenter) - 1);
      const x2 = Math.min(width - 1, Math.ceil(xCenter) + 1);

      for (let y = y1; y <= y2; y += 1) {
        const rowOffset = y * width * 4;
        for (let x = x1; x <= x2; x += 1) {
          const idx = rowOffset + x * 4;
          out[idx] = 255;
          out[idx + 1] = 255;
          out[idx + 2] = 255;
          out[idx + 3] = 255;
        }
      }
    }
  }

  return out;
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((res) => resolve(res), 'image/png')
  );
  if (!blob) {
    return null;
  }
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Browser wrapper that decodes PNG bytes onto an offscreen canvas, detects table
 * gridlines, cell colors, and non-table graphic regions, and generates an OCR-ready PNG.
 */
export async function analyzeRasterPngInBrowser(
  pngBytes: Uint8Array
): Promise<RasterPageAnalysis> {
  if (typeof document === 'undefined' || pngBytes.byteLength === 0) {
    return {
      width: 0,
      height: 0,
      vectorLines: [],
      filledRects: [],
      embeddedImages: [],
    };
  }

  const copy = new Uint8Array(pngBytes);
  const blob = new Blob([copy], { type: 'image/png' });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode raster PNG for table analysis.'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      return {
        width: 0,
        height: 0,
        vectorLines: [],
        filledRects: [],
        embeddedImages: [],
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        width,
        height,
        vectorLines: [],
        filledRects: [],
        embeddedImages: [],
      };
    }

    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, width, height);
    const detection = detectRasterTableAndColors(imageData.data, width, height);

    let ocrReadyPngBytes: Uint8Array | undefined;
    if (detection.vectorLines.length > 0 || detection.filledRects.length > 0) {
      const ocrRgba = prepareOcrRgba(
        imageData.data,
        width,
        height,
        detection.vectorLines,
        detection.filledRects
      );
      const ocrCanvas = document.createElement('canvas');
      ocrCanvas.width = width;
      ocrCanvas.height = height;
      const ocrCtx = ocrCanvas.getContext('2d');
      if (ocrCtx) {
        const ocrImageData = ocrCtx.createImageData(width, height);
        ocrImageData.data.set(ocrRgba);
        ocrCtx.putImageData(ocrImageData, 0, 0);
        const encoded = await canvasToPngBytes(ocrCanvas);
        if (encoded) {
          ocrReadyPngBytes = encoded;
        }
      }
    }

    const embeddedImages: PdfEmbeddedImage[] = [];
    for (const region of detection.graphicRegions) {
      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = region.width;
      cropCanvas.height = region.height;
      const cropCtx = cropCanvas.getContext('2d');
      if (!cropCtx) {
        continue;
      }
      cropCtx.drawImage(
        img,
        region.x,
        region.y,
        region.width,
        region.height,
        0,
        0,
        region.width,
        region.height
      );
      const cropBytes = await canvasToPngBytes(cropCanvas);
      if (cropBytes && cropBytes.byteLength > 0) {
        embeddedImages.push({
          x: region.x,
          y: region.y,
          width: region.width,
          height: region.height,
          pngBytes: cropBytes,
          widthPx: region.width,
          heightPx: region.height,
        });
      }
    }

    return {
      width,
      height,
      vectorLines: detection.vectorLines,
      filledRects: detection.filledRects,
      embeddedImages,
      ...(ocrReadyPngBytes ? { ocrReadyPngBytes } : {}),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
