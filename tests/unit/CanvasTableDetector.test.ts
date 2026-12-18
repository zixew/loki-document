import { describe, expect, it } from 'vitest';
import { analyzePageLayout } from '@/application/services/LayoutAnalyzer';
import type { PageLayoutData, PositionedTextItem } from '@/domain/entities/Document';
import {
  detectRasterTableAndColors,
  prepareOcrRgba,
} from '@/infrastructure/pdf/CanvasTableDetector';

function createWhiteRgba(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  buf.fill(255);
  return buf;
}

function fillRectRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number
): void {
  const xStart = Math.max(0, Math.floor(x));
  const yStart = Math.max(0, Math.floor(y));
  const xEnd = Math.min(width - 1, Math.floor(x + w - 1));
  const yEnd = Math.min(height - 1, Math.floor(y + h - 1));

  for (let py = yStart; py <= yEnd; py += 1) {
    const rowOffset = py * width * 4;
    for (let px = xStart; px <= xEnd; px += 1) {
      const idx = rowOffset + px * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
}

function getPixel(
  rgba: Uint8ClampedArray,
  width: number,
  x: number,
  y: number
): [number, number, number] {
  const idx = (y * width + x) * 4;
  return [rgba[idx], rgba[idx + 1], rgba[idx + 2]];
}

describe('CanvasTableDetector', () => {
  const WIDTH = 600;
  const HEIGHT = 400;
  const COL_XS = [60, 180, 300, 420, 540];
  const ROW_YS = [100, 160, 220, 280];

  function buildSyntheticTimesheetBuffer(): Uint8ClampedArray {
    const rgba = createWhiteRgba(WIDTH, HEIGHT);

    // Row 0: #333333 dark header background
    fillRectRgba(rgba, WIDTH, HEIGHT, 60, 100, 480, 60, 0x33, 0x33, 0x33);

    // Row 2: #FF0000 red weekend background
    fillRectRgba(rgba, WIDTH, HEIGHT, 60, 220, 480, 60, 0xff, 0x00, 0x00);

    // Draw black 2px horizontal borders
    for (const y of ROW_YS) {
      fillRectRgba(rgba, WIDTH, HEIGHT, 60, y, 482, 2, 0, 0, 0);
    }

    // Draw black 2px vertical borders
    for (const x of COL_XS) {
      fillRectRgba(rgba, WIDTH, HEIGHT, x, 100, 2, 182, 0, 0, 0);
    }

    // Simulated white text strokes inside dark header row (Row 0)
    fillRectRgba(rgba, WIDTH, HEIGHT, 85, 122, 28, 12, 255, 255, 255);
    fillRectRgba(rgba, WIDTH, HEIGHT, 205, 122, 32, 12, 255, 255, 255);
    fillRectRgba(rgba, WIDTH, HEIGHT, 325, 122, 32, 12, 255, 255, 255);
    fillRectRgba(rgba, WIDTH, HEIGHT, 445, 122, 36, 12, 255, 255, 255);

    // Simulated black text strokes inside normal row (Row 1)
    fillRectRgba(rgba, WIDTH, HEIGHT, 85, 182, 24, 12, 0, 0, 0);
    fillRectRgba(rgba, WIDTH, HEIGHT, 205, 182, 30, 12, 0, 0, 0);

    // Simulated black text strokes inside red weekend row (Row 2)
    fillRectRgba(rgba, WIDTH, HEIGHT, 85, 242, 18, 12, 0, 0, 0);
    fillRectRgba(rgba, WIDTH, HEIGHT, 205, 242, 24, 12, 0, 0, 0);

    // Red logo graphic above table
    fillRectRgba(rgba, WIDTH, HEIGHT, 40, 20, 56, 32, 220, 30, 30);

    // Dark handwritten signature block below table
    fillRectRgba(rgba, WIDTH, HEIGHT, 410, 320, 72, 36, 20, 20, 20);

    return rgba;
  }

  it('detects all 5 vertical lines, 4 horizontal lines, #333333 header, #FF0000 weekend row, and non-table graphics', () => {
    const rgba = buildSyntheticTimesheetBuffer();
    const detected = detectRasterTableAndColors(rgba, WIDTH, HEIGHT);

    expect(detected.colXs).toHaveLength(5);
    expect(detected.rowYs).toHaveLength(4);

    COL_XS.forEach((expectedX, idx) => {
      expect(Math.abs(detected.colXs[idx] - expectedX)).toBeLessThanOrEqual(3);
    });
    ROW_YS.forEach((expectedY, idx) => {
      expect(Math.abs(detected.rowYs[idx] - expectedY)).toBeLessThanOrEqual(3);
    });

    const hLines = detected.vectorLines.filter(
      (l) => Math.abs(l.y2 - l.y1) <= 2 && Math.abs(l.x2 - l.x1) >= 80
    );
    const vLines = detected.vectorLines.filter(
      (l) => Math.abs(l.x2 - l.x1) <= 2 && Math.abs(l.y2 - l.y1) >= 40
    );
    expect(hLines.length).toBeGreaterThanOrEqual(4);
    expect(vLines.length).toBeGreaterThanOrEqual(5);

    const headerRects = detected.filledRects.filter((r) => r.colorHex === '333333');
    const weekendRects = detected.filledRects.filter((r) => r.colorHex === 'FF0000');
    expect(headerRects).toHaveLength(4);
    expect(weekendRects).toHaveLength(4);
    // White Row 1 cells are ignored
    expect(detected.filledRects).toHaveLength(8);

    // Non-table logo and signature regions are detected
    expect(detected.graphicRegions.length).toBeGreaterThanOrEqual(2);
  });

  it('preprocesses RGBA for OCR: erases gridlines, inverts dark header to black-on-white, and clears red background while preserving black text', () => {
    const rgba = buildSyntheticTimesheetBuffer();
    const originalSnapshot = new Uint8ClampedArray(rgba);
    const detected = detectRasterTableAndColors(rgba, WIDTH, HEIGHT);

    const ocrRgba = prepareOcrRgba(
      rgba,
      WIDTH,
      HEIGHT,
      detected.vectorLines,
      detected.filledRects
    );

    // Input buffer must remain unmutated
    expect(ocrRgba).not.toBe(rgba);
    expect(rgba).toEqual(originalSnapshot);

    // Gridlines painted white (#FFFFFF)
    expect(getPixel(ocrRgba, WIDTH, 180, 190)).toEqual([255, 255, 255]);
    expect(getPixel(ocrRgba, WIDTH, 240, 160)).toEqual([255, 255, 255]);

    // Dark #333333 header: background -> white, white text -> black
    expect(getPixel(ocrRgba, WIDTH, 72, 112)).toEqual([255, 255, 255]);
    expect(getPixel(ocrRgba, WIDTH, 95, 128)).toEqual([0, 0, 0]);

    // Red #FF0000 weekend row: red background -> white, black text -> black
    expect(getPixel(ocrRgba, WIDTH, 72, 232)).toEqual([255, 255, 255]);
    expect(getPixel(ocrRgba, WIDTH, 92, 248)).toEqual([0, 0, 0]);
  });

  it('produces 1 unified 4-column table with exact colors and zero pipe artifacts when fed into analyzePageLayout', () => {
    const rgba = buildSyntheticTimesheetBuffer();
    const detected = detectRasterTableAndColors(rgba, WIDTH, HEIGHT);

    const mockOcrItems: PositionedTextItem[] = [
      // Row 0 (header)
      { text: 'Date', x: 80, y: 120, width: 40, height: 14, fontSize: 12, isBold: true, isItalic: false },
      { text: 'In', x: 200, y: 120, width: 20, height: 14, fontSize: 12, isBold: true, isItalic: false },
      { text: 'Out', x: 320, y: 120, width: 30, height: 14, fontSize: 12, isBold: true, isItalic: false },
      { text: 'Location', x: 440, y: 120, width: 60, height: 14, fontSize: 12, isBold: true, isItalic: false },
      // Row 1 (normal row with stray OCR pipe artifacts)
      { text: '1', x: 85, y: 180, width: 10, height: 14, fontSize: 11, isBold: false, isItalic: false },
      { text: '08:00', x: 200, y: 180, width: 38, height: 14, fontSize: 11, isBold: false, isItalic: false },
      { text: '16:30|', x: 320, y: 180, width: 42, height: 14, fontSize: 11, isBold: false, isItalic: false },
      { text: '|Menara', x: 440, y: 180, width: 52, height: 14, fontSize: 11, isBold: false, isItalic: false },
      // Row 2 (red weekend row)
      { text: '7', x: 85, y: 240, width: 10, height: 14, fontSize: 11, isBold: false, isItalic: false },
      { text: 'OFF', x: 200, y: 240, width: 28, height: 14, fontSize: 11, isBold: false, isItalic: false },
      { text: 'OFF', x: 320, y: 240, width: 28, height: 14, fontSize: 11, isBold: false, isItalic: false },
      { text: 'Weekend', x: 440, y: 240, width: 58, height: 14, fontSize: 11, isBold: false, isItalic: false },
    ];

    const pageData: PageLayoutData = {
      pageWidth: WIDTH,
      pageHeight: HEIGHT,
      items: mockOcrItems,
      vectorLines: detected.vectorLines,
      filledRects: detected.filledRects,
    };

    const structured = analyzePageLayout(pageData, 1);
    const tables = structured.blocks.filter((b) => b.kind === 'table');
    expect(tables).toHaveLength(1);

    const table = tables[0];
    expect(table.rows).toHaveLength(3);
    expect(table.rows[0].cells).toEqual(['Date', 'In', 'Out', 'Location']);
    expect(table.rows[0].isHeader).toBe(true);
    expect(table.rows[0].cellStyles?.[0]?.bgHex).toBe('333333');
    expect(table.rows[0].cellStyles?.[0]?.textHex).toBe('FFFFFF');

    // Pipe artifacts stripped cleanly
    expect(table.rows[1].cells).toEqual(['1', '08:00', '16:30', 'Menara']);
    expect(table.rows[1].cellStyles?.[0]?.bgHex).toBeUndefined();

    // Weekend row preserves #FF0000 red fill
    expect(table.rows[2].cells).toEqual(['7', 'OFF', 'OFF', 'Weekend']);
    expect(table.rows[2].cellStyles?.[0]?.bgHex).toBe('FF0000');
    expect(table.rows[2].cellStyles?.[3]?.bgHex).toBe('FF0000');
  });
});
