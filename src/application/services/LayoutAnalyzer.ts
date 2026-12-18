import type {
  CompositeRowColumn,
  PageLayoutData,
  PdfFilledRect,
  PositionedTextItem,
  StructuredBlock,
  StructuredPage,
  TabbedTextSegment,
  TableCellStyle,
  TableRowData,
} from '@/domain/entities/Document';

interface VisualCell {
  text: string;
  x: number;
  right: number;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
}

interface VisualRow {
  y: number;
  height: number;
  cells: VisualCell[];
}

interface ColumnAnchor {
  left: number;
  right: number;
}

interface PositionedBlock {
  y: number;
  block: StructuredBlock;
}

interface HorizontalSeg {
  y: number;
  x1: number;
  x2: number;
}

interface VerticalSeg {
  x: number;
  y1: number;
  y2: number;
}

interface DetectedVectorTable {
  topY: number;
  bottomY: number;
  leftX: number;
  rightX: number;
  block: Extract<StructuredBlock, { kind: 'table' }>;
}

const NUMERIC_CELL_RE =
  /^[-+(]?(?:Rp\s*|\$\s*|USD\s*|IDR\s*)?[-+]?[\d.,]+%?[)]?$/i;

const TIME_CELL_RE = /^\d{1,2}:\d{2}$/;

const TOTAL_ROW_RE =
  /\b(total|subtotal|grand\s+total|jumlah\s+keseluruhan|total\s+keseluruhan|total\s+bayar)\b/i;

function computeMedian(values: number[], fallback: number): number {
  if (values.length === 0) {
    return fallback;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function clusterRows(
  items: PositionedTextItem[],
  medianHeight: number
): VisualRow[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const yTolerance = Math.max(4, 0.55 * medianHeight);

  const rawGroups: { avgY: number; items: PositionedTextItem[] }[] = [];

  for (const item of sorted) {
    const lastGroup = rawGroups[rawGroups.length - 1];
    if (lastGroup && Math.abs(item.y - lastGroup.avgY) <= yTolerance) {
      const prevCount = lastGroup.items.length;
      lastGroup.items.push(item);
      lastGroup.avgY = (lastGroup.avgY * prevCount + item.y) / (prevCount + 1);
    } else {
      rawGroups.push({ avgY: item.y, items: [item] });
    }
  }

  return rawGroups.map((group) => {
    const rowItems = [...group.items].sort((a, b) => a.x - b.x);
    const cells: VisualCell[] = [];

    for (const item of rowItems) {
      const text = item.text.trim();
      if (!text) {
        continue;
      }
      const itemWidth = Math.max(item.width, item.fontSize * 0.45 * text.length);
      const itemRight = item.x + itemWidth;
      const prev = cells[cells.length - 1];

      if (!prev) {
        cells.push({
          text,
          x: item.x,
          right: itemRight,
          fontSize: item.fontSize,
          isBold: item.isBold,
          isItalic: item.isItalic,
        });
        continue;
      }

      const refFont = Math.max(prev.fontSize, item.fontSize, 8);
      const gap = item.x - prev.right;
      const mergeThreshold = Math.max(6, refFont * 0.9);
      const splitThreshold = Math.max(10, refFont * 1.15);
      const shouldMerge =
        gap <= mergeThreshold ||
        (gap <= splitThreshold && gap <= Math.max(8, refFont * 1.02));

      if (shouldMerge) {
        const needsSpace =
          gap > Math.max(1.2, refFont * 0.14) &&
          !prev.text.endsWith(' ') &&
          !text.startsWith(' ');
        prev.text = needsSpace ? `${prev.text} ${text}` : `${prev.text}${text}`;
        prev.right = Math.max(prev.right, itemRight);
        prev.fontSize = Math.max(prev.fontSize, item.fontSize);
        prev.isBold = prev.isBold && item.isBold;
        prev.isItalic = prev.isItalic && item.isItalic;
      } else {
        cells.push({
          text,
          x: item.x,
          right: itemRight,
          fontSize: item.fontSize,
          isBold: item.isBold,
          isItalic: item.isItalic,
        });
      }
    }

    const rowHeight = Math.max(
      ...group.items.map((it) => it.height || it.fontSize || medianHeight)
    );

    return {
      y: group.avgY,
      height: rowHeight,
      cells,
    };
  });
}

function buildTableBlock(
  regionRows: VisualRow[],
  pageWidth: number
): Extract<StructuredBlock, { kind: 'table' }> {
  let maxCols = 0;
  let seedRowIdx = 0;

  regionRows.forEach((row, idx) => {
    if (row.cells.length > maxCols) {
      maxCols = row.cells.length;
      seedRowIdx = idx;
    }
  });

  const anchors: ColumnAnchor[] = regionRows[seedRowIdx].cells.map((cell) => ({
    left: cell.x,
    right: cell.right,
  }));

  const assignedIndicesPerRow: number[][] = new Array(regionRows.length);
  const colTol = Math.max(14, pageWidth * 0.032);

  // First pass: assign dense rows (exact maxCols) directly to refine anchor bounds
  regionRows.forEach((row, rIdx) => {
    if (row.cells.length === anchors.length) {
      const indices: number[] = [];
      row.cells.forEach((cell, cIdx) => {
        indices.push(cIdx);
        anchors[cIdx].left = Math.min(anchors[cIdx].left, cell.x);
        anchors[cIdx].right = Math.max(anchors[cIdx].right, cell.right);
      });
      assignedIndicesPerRow[rIdx] = indices;
    }
  });

  // Second pass: assign sparse rows to best matching anchors via left/right/overlap
  regionRows.forEach((row, rIdx) => {
    if (assignedIndicesPerRow[rIdx]) {
      return;
    }

    const indices: number[] = [];
    let minAllowedCol = 0;

    for (let i = 0; i < row.cells.length; i += 1) {
      const cell = row.cells[i];
      const remainingCells = row.cells.length - 1 - i;
      const maxAllowedCol = Math.max(minAllowedCol, anchors.length - 1 - remainingCells);
      const cellCenter = (cell.x + cell.right) / 2;

      let bestCol = minAllowedCol;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let c = minAllowedCol; c <= maxAllowedCol; c += 1) {
        const anchor = anchors[c];
        const anchorCenter = (anchor.left + anchor.right) / 2;
        const leftDist = Math.abs(cell.x - anchor.left);
        const rightDist = Math.abs(cell.right - anchor.right);
        const centerDist = Math.abs(cellCenter - anchorCenter);

        const overlaps = cell.x <= anchor.right + colTol && cell.right >= anchor.left - colTol;
        let score = Math.min(leftDist, rightDist);
        if (!overlaps) {
          score += centerDist * 0.5 + 20;
        }

        if (score < bestScore) {
          bestScore = score;
          bestCol = c;
        }
      }

      indices.push(bestCol);
      minAllowedCol = bestCol + 1;
    }

    assignedIndicesPerRow[rIdx] = indices;
  });

  const colCount = anchors.length;
  const rawTableRows = regionRows.map((row, rIdx) => {
    const cells = new Array<string>(colCount).fill('');
    const colIndices = assignedIndicesPerRow[rIdx];
    row.cells.forEach((cell, i) => {
      const targetCol = colIndices[i];
      if (targetCol >= 0 && targetCol < colCount) {
        cells[targetCol] = cells[targetCol]
          ? `${cells[targetCol]} ${cell.text}`
          : cell.text;
      }
    });
    return {
      cells,
      allBold: row.cells.length > 0 && row.cells.every((c) => c.isBold),
      hasNumeric: row.cells.some((c) => NUMERIC_CELL_RE.test(c.text.trim())),
      firstNonEmpty: row.cells[0]?.text.trim() ?? '',
    };
  });

  const hasSubsequentNumeric = rawTableRows.slice(1).some((r) => r.hasNumeric);
  const rows: TableRowData[] = rawTableRows.map((raw, idx) => {
    const isHeader =
      idx === 0 &&
      (raw.allBold || (rawTableRows.length >= 2 && !raw.hasNumeric && hasSubsequentNumeric));

    const isTotal =
      !isHeader &&
      (TOTAL_ROW_RE.test(raw.firstNonEmpty) ||
        (idx === rawTableRows.length - 1 &&
          rawTableRows.length >= 2 &&
          raw.allBold &&
          raw.hasNumeric));

    return {
      cells: raw.cells,
      isHeader,
      isTotal,
    };
  });

  // Compute column alignments
  const columnAligns: ('left' | 'center' | 'right')[] = [];
  for (let c = 0; c < colCount; c += 1) {
    let nonEmpty = 0;
    let numericCount = 0;
    for (const row of rows) {
      if (row.isHeader) {
        continue;
      }
      const val = row.cells[c]?.trim() ?? '';
      if (!val) {
        continue;
      }
      nonEmpty += 1;
      if (NUMERIC_CELL_RE.test(val)) {
        numericCount += 1;
      }
    }
    columnAligns.push(
      nonEmpty > 0 && numericCount >= nonEmpty / 2 ? 'right' : 'left'
    );
  }

  // Compute proportional column widths summing to 100
  const rawWidths = anchors.map((anchor, idx) => {
    const contentW = Math.max(24, anchor.right - anchor.left);
    if (idx < colCount - 1) {
      const spanToNext = anchors[idx + 1].left - anchor.left;
      return Math.max(contentW, spanToNext);
    }
    return Math.max(contentW, 48);
  });
  const totalRawWidth = rawWidths.reduce((sum, w) => sum + w, 0) || 1;
  const minPct = Math.max(1, Math.min(8, Math.floor(100 / colCount)));
  const columnWidthsPct = rawWidths.map((w) =>
    Math.max(minPct, Math.round((w / totalRawWidth) * 100))
  );
  let diff = 100 - columnWidthsPct.reduce((sum, w) => sum + w, 0);
  if (columnWidthsPct.length > 0 && diff !== 0) {
    let guard = 0;
    while (diff !== 0 && guard < 1000) {
      guard += 1;
      let progressed = false;
      for (let idx = columnWidthsPct.length - 1; idx >= 0 && diff !== 0; idx -= 1) {
        if (diff > 0) {
          columnWidthsPct[idx] += 1;
          diff -= 1;
          progressed = true;
        } else if (columnWidthsPct[idx] > minPct) {
          columnWidthsPct[idx] -= 1;
          diff += 1;
          progressed = true;
        }
      }
      if (!progressed) {
        break;
      }
    }
  }

  const hasAnyNumericCol = columnAligns.includes('right');
  const hasStyledHeaderOrTotal = rows.some((r) => r.isHeader || r.isTotal);
  const borderless = !hasAnyNumericCol && !hasStyledHeaderOrTotal;

  return {
    kind: 'table',
    rows,
    columnWidthsPct,
    columnAligns,
    ...(borderless ? { borderless: true } : {}),
  };
}

function classifySingleRow(
  row: VisualRow,
  medianFont: number,
  pageWidth: number
): StructuredBlock {
  const cell = row.cells[0];
  const text = cell.text.trim();

  if (cell.fontSize >= 1.45 * medianFont) {
    return { kind: 'heading', level: 1, text };
  }
  if (
    cell.fontSize >= 1.2 * medianFont ||
    (cell.isBold && /^\d+\.\s+/.test(text))
  ) {
    return { kind: 'heading', level: 2, text };
  }

  let align: 'left' | 'center' | 'right' = 'left';
  if (pageWidth > 0) {
    const leftMargin = cell.x;
    const rightMargin = Math.max(0, pageWidth - cell.right);
    const widthRatio = (cell.right - cell.x) / pageWidth;
    if (widthRatio < 0.72) {
      if (Math.abs(leftMargin - rightMargin) <= pageWidth * 0.08 && leftMargin > pageWidth * 0.15) {
        align = 'center';
      } else if (leftMargin > pageWidth * 0.55 && rightMargin < pageWidth * 0.18) {
        align = 'right';
      }
    }
  }

  return {
    kind: 'paragraph',
    text,
    ...(cell.isBold ? { isBold: true } : {}),
    ...(cell.isItalic ? { isItalic: true } : {}),
    ...(align !== 'left' ? { align } : {}),
  };
}

function clusterAxisValues(values: number[], tol: number): number[] {
  if (values.length === 0) {
    return [];
  }
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: { sum: number; count: number; avg: number }[] = [];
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
  return clusters.map((c) => c.avg);
}

function mergeHorizontalSegments(segs: HorizontalSeg[], yTol: number): HorizontalSeg[] {
  if (segs.length === 0) {
    return [];
  }
  const sorted = [...segs].sort((a, b) => a.y - b.y || a.x1 - b.x1);
  const yGroups: { avgY: number; segs: HorizontalSeg[] }[] = [];

  for (const s of sorted) {
    const last = yGroups[yGroups.length - 1];
    if (last && Math.abs(s.y - last.avgY) <= yTol) {
      const n = last.segs.length;
      last.segs.push(s);
      last.avgY = (last.avgY * n + s.y) / (n + 1);
    } else {
      yGroups.push({ avgY: s.y, segs: [s] });
    }
  }

  const merged: HorizontalSeg[] = [];
  for (const group of yGroups) {
    const byX = [...group.segs].sort((a, b) => a.x1 - b.x1);
    let curX1 = byX[0].x1;
    let curX2 = byX[0].x2;
    for (let i = 1; i < byX.length; i += 1) {
      if (byX[i].x1 <= curX2 + 4) {
        curX2 = Math.max(curX2, byX[i].x2);
      } else {
        merged.push({ y: group.avgY, x1: curX1, x2: curX2 });
        curX1 = byX[i].x1;
        curX2 = byX[i].x2;
      }
    }
    merged.push({ y: group.avgY, x1: curX1, x2: curX2 });
  }
  return merged;
}

function mergeVerticalSegments(segs: VerticalSeg[], xTol: number): VerticalSeg[] {
  if (segs.length === 0) {
    return [];
  }
  const sorted = [...segs].sort((a, b) => a.x - b.x || a.y1 - b.y1);
  const xGroups: { avgX: number; segs: VerticalSeg[] }[] = [];

  for (const s of sorted) {
    const last = xGroups[xGroups.length - 1];
    if (last && Math.abs(s.x - last.avgX) <= xTol) {
      const n = last.segs.length;
      last.segs.push(s);
      last.avgX = (last.avgX * n + s.x) / (n + 1);
    } else {
      xGroups.push({ avgX: s.x, segs: [s] });
    }
  }

  const merged: VerticalSeg[] = [];
  for (const group of xGroups) {
    const byY = [...group.segs].sort((a, b) => a.y1 - b.y1);
    let curY1 = byY[0].y1;
    let curY2 = byY[0].y2;
    for (let i = 1; i < byY.length; i += 1) {
      if (byY[i].y1 <= curY2 + 4) {
        curY2 = Math.max(curY2, byY[i].y2);
      } else {
        merged.push({ x: group.avgX, y1: curY1, y2: curY2 });
        curY1 = byY[i].y1;
        curY2 = byY[i].y2;
      }
    }
    merged.push({ x: group.avgX, y1: curY1, y2: curY2 });
  }
  return merged;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) {
    return 1;
  }
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return 1;
  }
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function findCellFillHex(
  filledRects: PdfFilledRect[],
  leftX: number,
  topY: number,
  rightX: number,
  botY: number
): string | undefined {
  const cellArea = Math.max(1, (rightX - leftX) * (botY - topY));
  let matchedHex: string | undefined;

  for (const rect of filledRects) {
    const ix1 = Math.max(leftX, rect.x);
    const iy1 = Math.max(topY, rect.y);
    const ix2 = Math.min(rightX, rect.x + rect.width);
    const iy2 = Math.min(botY, rect.y + rect.height);
    if (ix2 <= ix1 || iy2 <= iy1) {
      continue;
    }
    const overlapArea = (ix2 - ix1) * (iy2 - iy1);
    if (overlapArea / cellArea >= 0.45) {
      matchedHex = rect.colorHex.toUpperCase();
    }
  }
  return matchedHex;
}

function formatCellItems(cellItems: PositionedTextItem[]): string {
  if (cellItems.length === 0) {
    return '';
  }
  const medianFont = computeMedian(
    cellItems.map((it) => it.fontSize || it.height || 10),
    10
  );
  const itemCenterY = (it: PositionedTextItem): number =>
    it.y + (it.height || it.fontSize || medianFont) / 2;

  const sorted = [...cellItems].sort(
    (a, b) => itemCenterY(a) - itemCenterY(b) || a.x - b.x
  );
  const yTol = Math.max(5, 0.72 * medianFont);

  const lineGroups: { avgCy: number; items: PositionedTextItem[] }[] = [];
  for (const it of sorted) {
    const cy = itemCenterY(it);
    const last = lineGroups[lineGroups.length - 1];
    if (last && Math.abs(cy - last.avgCy) <= yTol) {
      const n = last.items.length;
      last.items.push(it);
      last.avgCy = (last.avgCy * n + cy) / (n + 1);
    } else {
      lineGroups.push({ avgCy: cy, items: [it] });
    }
  }

  const rawLines: string[] = [];
  for (const group of lineGroups) {
    const rowItems = [...group.items].sort((a, b) => a.x - b.x);
    let lineText = '';
    let prevRight = Number.NEGATIVE_INFINITY;
    let prevFont = medianFont;

    for (const it of rowItems) {
      const text = it.text
        .trim()
        .replace(/^\|+\s*|\s*\|+$/g, '')
        .trim();
      if (!text) {
        continue;
      }
      const itemW = Math.max(it.width, (it.fontSize || 9) * 0.45 * text.length);
      if (!lineText) {
        lineText = text;
      } else {
        const refFont = Math.max(prevFont, it.fontSize || 9, 8);
        const gap = it.x - prevRight;
        const needsSpace =
          gap > Math.max(1.2, refFont * 0.14) &&
          !lineText.endsWith(' ') &&
          !text.startsWith(' ');
        lineText = needsSpace ? `${lineText} ${text}` : `${lineText}${text}`;
      }
      prevRight = Math.max(prevRight, it.x + itemW);
      prevFont = it.fontSize || prevFont;
    }
    const cleanedLine = lineText.replace(/^\|+\s*|\s*\|+$/g, '').trim();
    if (cleanedLine) {
      rawLines.push(cleanedLine);
    }
  }

  // Merge standalone bullet dashes ("-") onto the following line when OCR splits them vertically
  const lines: string[] = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const cur = rawLines[i];
    if (cur === '-' && i + 1 < rawLines.length && rawLines[i + 1] !== '-') {
      lines.push(`- ${rawLines[i + 1]}`);
      i += 1;
    } else {
      lines.push(cur);
    }
  }

  return lines.join('\n');
}

function normalizeColumnWidthsPct(rawWidths: number[]): number[] {
  const colCount = rawWidths.length;
  if (colCount === 0) {
    return [];
  }
  const total = rawWidths.reduce((sum, w) => sum + w, 0) || 1;
  const minPct = Math.max(1, Math.min(5, Math.floor(100 / colCount)));
  const pcts = rawWidths.map((w) =>
    Math.max(minPct, Math.round((w / total) * 100))
  );

  let diff = 100 - pcts.reduce((sum, w) => sum + w, 0);
  let guard = 0;
  while (diff !== 0 && guard < 1000) {
    guard += 1;
    let progressed = false;
    for (let idx = pcts.length - 1; idx >= 0 && diff !== 0; idx -= 1) {
      if (diff > 0) {
        pcts[idx] += 1;
        diff -= 1;
        progressed = true;
      } else if (pcts[idx] > minPct) {
        pcts[idx] -= 1;
        diff += 1;
        progressed = true;
      }
    }
    if (!progressed) {
      break;
    }
  }
  return pcts;
}

function detectVectorTables(
  page: PageLayoutData,
  cleanItems: PositionedTextItem[],
  consumedIndices: Set<number>
): DetectedVectorTable[] {
  const lines = page.vectorLines ?? [];
  if (lines.length < 4) {
    return [];
  }

  const rawH: HorizontalSeg[] = [];
  const rawV: VerticalSeg[] = [];

  for (const l of lines) {
    const dx = Math.abs(l.x2 - l.x1);
    const dy = Math.abs(l.y2 - l.y1);
    if (dy <= 2 && dx >= 6) {
      rawH.push({
        y: (l.y1 + l.y2) / 2,
        x1: Math.min(l.x1, l.x2),
        x2: Math.max(l.x1, l.x2),
      });
    } else if (dx <= 2 && dy >= 6) {
      rawV.push({
        x: (l.x1 + l.x2) / 2,
        y1: Math.min(l.y1, l.y2),
        y2: Math.max(l.y1, l.y2),
      });
    }
  }

  if (rawH.length < 2 || rawV.length < 2) {
    return [];
  }

  const GRID_TOL = 3.5;
  const hSegs = mergeHorizontalSegments(rawH, GRID_TOL);
  const vSegs = mergeVerticalSegments(rawV, GRID_TOL);

  const intersects = (h: HorizontalSeg, v: VerticalSeg): boolean =>
    v.x >= h.x1 - 4 && v.x <= h.x2 + 4 && h.y >= v.y1 - 4 && h.y <= v.y2 + 4;

  // Group connected horizontal and vertical segments into table grid components
  const visitedH = new Array<boolean>(hSegs.length).fill(false);
  const visitedV = new Array<boolean>(vSegs.length).fill(false);
  const grids: Array<{ colXs: number[]; rowYs: number[] }> = [];

  for (let hIdx = 0; hIdx < hSegs.length; hIdx += 1) {
    if (visitedH[hIdx]) {
      continue;
    }
    const compH: HorizontalSeg[] = [];
    const compV: VerticalSeg[] = [];
    const queueH: number[] = [hIdx];
    const queueV: number[] = [];
    visitedH[hIdx] = true;

    while (queueH.length > 0 || queueV.length > 0) {
      while (queueH.length > 0) {
        const curHIdx = queueH.pop() as number;
        const curH = hSegs[curHIdx];
        compH.push(curH);
        for (let vIdx = 0; vIdx < vSegs.length; vIdx += 1) {
          if (!visitedV[vIdx] && intersects(curH, vSegs[vIdx])) {
            visitedV[vIdx] = true;
            queueV.push(vIdx);
          }
        }
      }
      while (queueV.length > 0) {
        const curVIdx = queueV.pop() as number;
        const curV = vSegs[curVIdx];
        compV.push(curV);
        for (let nextH = 0; nextH < hSegs.length; nextH += 1) {
          if (!visitedH[nextH] && intersects(hSegs[nextH], curV)) {
            visitedH[nextH] = true;
            queueH.push(nextH);
          }
        }
      }
    }

    if (compH.length === 0 || compV.length === 0) {
      continue;
    }

    const colXs = clusterAxisValues(
      compV.map((v) => v.x),
      GRID_TOL
    );
    const rowYs = clusterAxisValues(
      compH.map((h) => h.y),
      GRID_TOL
    );

    const isValidGrid =
      (colXs.length >= 3 && rowYs.length >= 2) ||
      (colXs.length >= 2 && rowYs.length >= 3);
    if (!isValidGrid) {
      continue;
    }

    const totalW = colXs[colXs.length - 1] - colXs[0];
    const totalH = rowYs[rowYs.length - 1] - rowYs[0];
    if (totalW < 40 || totalH < 14) {
      continue;
    }

    grids.push({ colXs, rowYs });
  }

  grids.sort((a, b) => a.rowYs[0] - b.rowYs[0]);

  const filledRects = page.filledRects ?? [];
  const detectedTables: DetectedVectorTable[] = [];

  for (const grid of grids) {
    const { colXs, rowYs } = grid;
    const numCols = colXs.length - 1;
    const numRows = rowYs.length - 1;
    const tableFontSizes: number[] = [];

    // Pre-assign unconsumed items into grid cells (r, c)
    const cellItemMatrix: PositionedTextItem[][][] = Array.from(
      { length: numRows },
      () => Array.from({ length: numCols }, () => [])
    );

    const leftBound = colXs[0] - 2;
    const rightBound = colXs[colXs.length - 1] + 2;
    const topBound = rowYs[0] - 2;
    const botBound = rowYs[rowYs.length - 1] + 2;

    for (let idx = 0; idx < cleanItems.length; idx += 1) {
      if (consumedIndices.has(idx)) {
        continue;
      }
      const it = cleanItems[idx];
      const cx = it.x + it.width / 2;
      const cy = it.y + it.height / 2;

      if (cx < leftBound || cx > rightBound) {
        continue;
      }

      // Match column by horizontal center
      let matchedCol = -1;
      for (let c = 0; c < numCols; c += 1) {
        if (cx >= colXs[c] - 2 && cx <= colXs[c + 1] + 2) {
          matchedCol = c;
          break;
        }
      }
      if (matchedCol === -1) {
        continue;
      }

      // Match row by vertical center first; fall back to baseline Y for tight PDF rows
      let matchedRow = -1;
      if (cy >= topBound && cy <= botBound) {
        for (let r = 0; r < numRows; r += 1) {
          if (cy >= rowYs[r] - 2 && cy <= rowYs[r + 1] + 2) {
            matchedRow = r;
            break;
          }
        }
      }
      if (matchedRow === -1 && it.y >= topBound && it.y <= botBound) {
        for (let r = 0; r < numRows; r += 1) {
          if (it.y >= rowYs[r] - 2 && it.y <= rowYs[r + 1] + 2) {
            matchedRow = r;
            break;
          }
        }
      }

      if (matchedRow !== -1) {
        cellItemMatrix[matchedRow][matchedCol].push(it);
        consumedIndices.add(idx);
        if (it.fontSize > 0) {
          tableFontSizes.push(it.fontSize);
        }
      }
    }

    const rawRows: Array<{
      cells: string[];
      cellStyles: TableCellStyle[];
      allBold: boolean;
      hasFill: boolean;
      hasNumeric: boolean;
      firstNonEmpty: string;
    }> = [];

    for (let r = 0; r < numRows; r += 1) {
      const topY = rowYs[r];
      const botY = rowYs[r + 1];
      const cells: string[] = [];
      const cellStyles: TableCellStyle[] = [];
      let nonEmptyCount = 0;
      let boldCellCount = 0;
      let filledCellCount = 0;
      let hasNumeric = false;
      let firstNonEmpty = '';

      for (let c = 0; c < numCols; c += 1) {
        const leftX = colXs[c];
        const rightX = colXs[c + 1];
        const cellW = Math.max(1, rightX - leftX);
        const cellItems = cellItemMatrix[r][c];
        const text = formatCellItems(cellItems);
        cells.push(text);

        if (text) {
          nonEmptyCount += 1;
          if (!firstNonEmpty) {
            firstNonEmpty = text.split('\n')[0] ?? '';
          }
          if (NUMERIC_CELL_RE.test(text) || TIME_CELL_RE.test(text)) {
            hasNumeric = true;
          }
        }

        const bgHex = findCellFillHex(filledRects, leftX, topY, rightX, botY);
        let textHex: string | undefined;
        if (bgHex) {
          filledCellCount += 1;
          textHex = hexLuminance(bgHex) < 0.35 ? 'FFFFFF' : '111111';
        }

        const isCellBold =
          cellItems.length > 0 && cellItems.every((it) => it.isBold);
        if (isCellBold) {
          boldCellCount += 1;
        }

        let align: 'left' | 'center' | 'right' = 'left';
        const trimmed = text.trim();
        if (trimmed) {
          if (TIME_CELL_RE.test(trimmed) || NUMERIC_CELL_RE.test(trimmed)) {
            align = 'right';
          } else if (
            !trimmed.includes('\n') &&
            !trimmed.includes(' ') &&
            trimmed.length <= 24 &&
            cellItems.length > 0
          ) {
            const minX = Math.min(...cellItems.map((it) => it.x));
            const maxX = Math.max(
              ...cellItems.map((it) => it.x + Math.max(it.width, 4))
            );
            const tokenW = maxX - minX;
            const tokenCenter = (minX + maxX) / 2;
            const cellMid = (leftX + rightX) / 2;
            if (
              tokenW < cellW * 0.78 &&
              Math.abs(tokenCenter - cellMid) <= Math.max(4, cellW * 0.16)
            ) {
              align = 'center';
            }
          }
        }

        const style: TableCellStyle = {
          ...(bgHex ? { bgHex } : {}),
          ...(textHex ? { textHex } : {}),
          ...(isCellBold ? { bold: true } : {}),
          align,
        };
        cellStyles.push(style);
      }

      rawRows.push({
        cells,
        cellStyles,
        allBold: nonEmptyCount > 0 && boldCellCount === nonEmptyCount,
        hasFill: filledCellCount >= Math.ceil(numCols * 0.5),
        hasNumeric,
        firstNonEmpty,
      });
    }

    const hasSubsequentNumeric = rawRows.slice(1).some((row) => row.hasNumeric);
    const rows: TableRowData[] = rawRows.map((raw, rIdx) => {
      const isHeader =
        rIdx === 0 &&
        (raw.allBold ||
          raw.hasFill ||
          (rawRows.length >= 2 && !raw.hasNumeric && hasSubsequentNumeric));
      const isTotal =
        !isHeader &&
        (TOTAL_ROW_RE.test(raw.firstNonEmpty) ||
          (rIdx === rawRows.length - 1 &&
            rawRows.length >= 2 &&
            raw.allBold &&
            raw.hasNumeric));

      const cellStyles = raw.cellStyles.map((st) =>
        isHeader || isTotal ? { ...st, bold: true } : st
      );

      return {
        cells: raw.cells,
        isHeader,
        isTotal,
        cellStyles,
      };
    });

    const columnAligns: Array<'left' | 'center' | 'right'> = [];
    for (let c = 0; c < numCols; c += 1) {
      let rightCount = 0;
      let centerCount = 0;
      let nonEmpty = 0;
      for (const row of rows) {
        if (row.isHeader) {
          continue;
        }
        if (!row.cells[c]?.trim()) {
          continue;
        }
        nonEmpty += 1;
        const a = row.cellStyles?.[c]?.align ?? 'left';
        if (a === 'right') rightCount += 1;
        else if (a === 'center') centerCount += 1;
      }
      if (nonEmpty > 0 && rightCount >= nonEmpty / 2) {
        columnAligns.push('right');
      } else if (nonEmpty > 0 && centerCount >= nonEmpty / 2) {
        columnAligns.push('center');
      } else {
        columnAligns.push('left');
      }
    }

    const rawWidths = Array.from(
      { length: numCols },
      (_, c) => Math.max(1, colXs[c + 1] - colXs[c])
    );
    const columnWidthsPct = normalizeColumnWidthsPct(rawWidths);

    const pageW = page.pageWidth || 595;
    const ptScale = pageW > 800 ? 595 / pageW : 1;
    const medianTableFont = computeMedian(tableFontSizes, 9) * ptScale;
    const fontSizePt = Math.max(7.5, Math.min(11, Math.round(medianTableFont * 2) / 2));

    detectedTables.push({
      topY: rowYs[0],
      bottomY: rowYs[rowYs.length - 1],
      leftX: colXs[0],
      rightX: colXs[colXs.length - 1],
      block: {
        kind: 'table',
        rows,
        columnWidthsPct,
        columnAligns,
        fontSizePt,
        hasExplicitBorders: true,
      },
    });
  }

  return detectedTables;
}

function buildTabbedParagraph(
  row: VisualRow,
  medianFont: number,
  pageWidth: number
): StructuredBlock {
  const ptScale = pageWidth > 800 ? 595 / pageWidth : 1;
  const tabSegments: TabbedTextSegment[] = row.cells.map((cell) => ({
    text: cell.text.trim(),
    xPt: Math.max(0, Math.round(cell.x * ptScale)),
    ...(cell.isBold ? { isBold: true } : {}),
    ...(cell.isItalic ? { isItalic: true } : {}),
  }));
  const fullText = tabSegments.map((s) => s.text).join('\t');
  const firstXPt = tabSegments[0]?.xPt ?? 0;
  const avgFontPt = Math.max(
    8,
    Math.min(14, Math.round((row.cells[0]?.fontSize || medianFont) * ptScale * 2) / 2)
  );

  return {
    kind: 'paragraph',
    text: fullText,
    fontSizePt: avgFontPt,
    ...(firstXPt > 50 ? { indentLeftPt: firstXPt } : {}),
    tabSegments,
  };
}

function analyzeSpatialBand(
  bandItems: PositionedTextItem[],
  medianHeight: number,
  medianFont: number,
  pageWidth: number,
  hasExplicitTables = false
): PositionedBlock[] {
  if (bandItems.length === 0) {
    return [];
  }

  const rows = clusterRows(bandItems, medianHeight).filter(
    (r) => r.cells.length > 0
  );

  const positioned: PositionedBlock[] = [];
  let tableBuffer: VisualRow[] = [];

  const flushTableBuffer = () => {
    if (tableBuffer.length === 0) {
      return;
    }
    const candidate = buildTableBlock(tableBuffer, pageWidth);
    const shouldBeTabbedParagraphs =
      tableBuffer.length === 1 ||
      (hasExplicitTables && Boolean(candidate.borderless));

    if (shouldBeTabbedParagraphs) {
      for (const row of tableBuffer) {
        positioned.push({
          y: row.y,
          block: buildTabbedParagraph(row, medianFont, pageWidth),
        });
      }
    } else {
      positioned.push({
        y: tableBuffer[0].y,
        block: candidate,
      });
    }
    tableBuffer = [];
  };

  for (const row of rows) {
    if (row.cells.length >= 2) {
      if (tableBuffer.length > 0) {
        const prevRow = tableBuffer[tableBuffer.length - 1];
        const gapY = row.y - prevRow.y;
        const maxColsInBuf = Math.max(...tableBuffer.map((r) => r.cells.length));
        const isSparseSubtotal =
          row.cells.length === 2 &&
          maxColsInBuf >= 3 &&
          TOTAL_ROW_RE.test(row.cells[0]?.text ?? '');

        if (
          gapY > medianHeight * 4.2 &&
          !isSparseSubtotal &&
          row.cells.length !== maxColsInBuf
        ) {
          flushTableBuffer();
        }
      }
      tableBuffer.push(row);
    } else {
      flushTableBuffer();
      positioned.push({
        y: row.y,
        block: classifySingleRow(row, medianFont, pageWidth),
      });
    }
  }

  flushTableBuffer();
  return positioned;
}

export function analyzePageLayout(
  page: PageLayoutData,
  pageNumber: number
): StructuredPage {
  const cleanItems = page.items.filter((it) => it.text.trim().length > 0);
  const embeddedImages = page.embeddedImages ?? [];

  if (cleanItems.length === 0 && embeddedImages.length === 0) {
    if (page.fallbackImageBytes && page.fallbackImageBytes.byteLength > 0) {
      return {
        pageNumber,
        blocks: [
          {
            kind: 'page-image',
            imageBytes: page.fallbackImageBytes,
            widthPx: page.fallbackImageWidth || Math.round(page.pageWidth || 595),
            heightPx: page.fallbackImageHeight || Math.round(page.pageHeight || 842),
          },
        ],
      };
    }
    return { pageNumber, blocks: [] };
  }

  const medianHeight = computeMedian(
    cleanItems.map((it) => it.height || it.fontSize || 12),
    12
  );
  const medianFont = computeMedian(
    cleanItems.map((it) => it.fontSize || it.height || 11),
    11
  );
  const pageWidth = page.pageWidth || 595;

  const consumedIndices = new Set<number>();
  const vectorTables = detectVectorTables(page, cleanItems, consumedIndices);

  const positionedBlocks: PositionedBlock[] = [];

  // 1. Add detected vector tables
  for (const vt of vectorTables) {
    positionedBlocks.push({ y: vt.topY, block: vt.block });
  }

  // 2. Add embedded images outside vector tables, grouping horizontally aligned graphics into image-rows
  const ptScale = pageWidth > 800 ? 595 / pageWidth : 1;
  const unconsumedForImgCheck = cleanItems.filter((_, idx) => !consumedIndices.has(idx));
  const keptImages: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    pngBytes: Uint8Array;
    align: 'left' | 'center' | 'right';
  }> = [];

  for (const img of embeddedImages) {
    const cx = img.x + img.width / 2;
    const cy = img.y + img.height / 2;
    const insideTable = vectorTables.some(
      (vt) =>
        cx >= vt.leftX - 2 &&
        cx <= vt.rightX + 2 &&
        cy >= vt.topY - 2 &&
        cy <= vt.bottomY + 2
    );
    if (insideTable) {
      continue;
    }

    // Skip cropped graphic boxes that are actually ordinary OCR text words
    const imgArea = Math.max(1, img.width * img.height);
    let overlappingTextArea = 0;
    for (const it of unconsumedForImgCheck) {
      const itW = Math.max(1, it.width || (it.fontSize || 10) * 0.5 * it.text.length);
      const itH = Math.max(1, it.height || it.fontSize || 10);
      const ox1 = Math.max(img.x, it.x);
      const oy1 = Math.max(img.y, it.y);
      const ox2 = Math.min(img.x + img.width, it.x + itW);
      const oy2 = Math.min(img.y + img.height, it.y + itH);
      if (ox2 > ox1 && oy2 > oy1) {
        overlappingTextArea += (ox2 - ox1) * (oy2 - oy1);
      }
    }
    if (overlappingTextArea / imgArea >= 0.25) {
      continue;
    }

    let align: 'left' | 'center' | 'right' = 'left';
    if (pageWidth > 0) {
      const leftMargin = img.x;
      const rightMargin = Math.max(0, pageWidth - (img.x + img.width));
      if (
        Math.abs(leftMargin - rightMargin) <= pageWidth * 0.08 &&
        leftMargin > pageWidth * 0.12
      ) {
        align = 'center';
      } else if (leftMargin > pageWidth * 0.55 && rightMargin < pageWidth * 0.2) {
        align = 'right';
      }
    }

    keptImages.push({
      x: img.x,
      y: img.y,
      width: img.width,
      height: img.height,
      pngBytes: img.pngBytes,
      align,
    });
  }

  keptImages.sort((a, b) => a.y - b.y || a.x - b.x);
  const imageBands: typeof keptImages[] = [];
  for (const img of keptImages) {
    const cy = img.y + img.height / 2;
    const lastBand = imageBands[imageBands.length - 1];
    if (lastBand) {
      const bandTop = Math.min(...lastBand.map((b) => b.y));
      const bandBottom = Math.max(...lastBand.map((b) => b.y + b.height));
      const bandMidY = (bandTop + bandBottom) / 2;
      const maxH = Math.max(bandBottom - bandTop, img.height);
      const overlapsY = img.y <= bandBottom + 8 && img.y + img.height >= bandTop - 8;
      if (overlapsY || Math.abs(cy - bandMidY) <= maxH * 1.15) {
        lastBand.push(img);
        continue;
      }
    }
    imageBands.push([img]);
  }

  // Filter out tiny stray OCR artifacts (1-2 chars) hallucinated strictly inside kept graphics
  for (let idx = 0; idx < cleanItems.length; idx += 1) {
    if (consumedIndices.has(idx)) {
      continue;
    }
    const it = cleanItems[idx];
    if (it.text.trim().length > 2) {
      continue;
    }
    const itW = Math.max(1, it.width || (it.fontSize || 10) * 0.5 * it.text.length);
    const itH = Math.max(1, it.height || it.fontSize || 10);
    const cx = it.x + itW / 2;
    const cy = it.y + itH / 2;
    const insideGraphic = keptImages.some(
      (img) =>
        cx >= img.x - 4 &&
        cx <= img.x + img.width + 4 &&
        cy >= img.y - 4 &&
        cy <= img.y + img.height + 4
    );
    if (insideGraphic) {
      consumedIndices.add(idx);
    }
  }

  for (const band of imageBands) {
    band.sort((a, b) => a.x - b.x);
    const bandTop = Math.min(...band.map((b) => b.y));
    const bandBottom = Math.max(...band.map((b) => b.y + b.height));

    // Check for unconsumed non-table text sharing the exact same vertical band (e.g. letterhead)
    const sameBandTextIndices: number[] = [];
    for (let idx = 0; idx < cleanItems.length; idx += 1) {
      if (consumedIndices.has(idx)) {
        continue;
      }
      const it = cleanItems[idx];
      const itH = Math.max(1, it.height || it.fontSize || medianHeight);
      const itW = Math.max(1, it.width || (it.fontSize || 10) * 0.5 * it.text.length);
      const itCy = it.y + itH / 2;
      if (itCy < bandTop - 10 || itCy > bandBottom + 18) {
        continue;
      }
      const overlapsImageX = band.some((img) => {
        const ox1 = Math.max(it.x, img.x);
        const ox2 = Math.min(it.x + itW, img.x + img.width);
        return ox2 > ox1 && (ox2 - ox1) / itW > 0.25;
      });
      if (!overlapsImageX) {
        sameBandTextIndices.push(idx);
      }
    }

    if (sameBandTextIndices.length > 0) {
      const bandTextItems = sameBandTextIndices.map((idx) => cleanItems[idx]);
      for (const idx of sameBandTextIndices) {
        consumedIndices.add(idx);
      }
      const textRows = clusterRows(bandTextItems, medianHeight).filter(
        (r) => r.cells.length > 0
      );
      const textMinX = Math.min(...bandTextItems.map((it) => it.x));
      const textMaxX = Math.max(
        ...bandTextItems.map(
          (it) => it.x + Math.max(it.width, (it.fontSize || 10) * 0.5 * it.text.length)
        )
      );

      type RawCol =
        | { x: number; right: number; kind: 'image'; entry: (typeof band)[number] }
        | { x: number; right: number; kind: 'text'; rows: VisualRow[] };

      const rawCols: RawCol[] = [
        ...band.map((entry) => ({
          x: entry.x,
          right: entry.x + entry.width,
          kind: 'image' as const,
          entry,
        })),
        {
          x: textMinX,
          right: textMaxX,
          kind: 'text' as const,
          rows: textRows,
        },
      ].sort((a, b) => a.x - b.x);

      const spans = rawCols.map((col, idx) => {
        const leftBound = idx === 0 ? 0 : (rawCols[idx - 1].right + col.x) / 2;
        const rightBound =
          idx === rawCols.length - 1
            ? Math.max(pageWidth, col.right)
            : (col.right + rawCols[idx + 1].x) / 2;
        return Math.max(20, rightBound - leftBound);
      });
      const widthPcts = normalizeColumnWidthsPct(spans);

      const columns: CompositeRowColumn[] = rawCols.map((col, idx) => {
        if (col.kind === 'image') {
          const colAlign: 'left' | 'center' | 'right' =
            idx === rawCols.length - 1 && col.x > pageWidth * 0.65
              ? 'right'
              : 'left';
          return {
            kind: 'image',
            imageBytes: col.entry.pngBytes,
            widthPt: Math.max(16, Math.round(col.entry.width * ptScale)),
            heightPt: Math.max(12, Math.round(col.entry.height * ptScale)),
            widthPct: widthPcts[idx],
            align: colAlign,
          };
        }
        return {
          kind: 'text',
          widthPct: widthPcts[idx],
          align: 'left',
          lines: col.rows.map((r, rIdx) => {
            const lineText = r.cells.map((c) => c.text.trim()).join(' ');
            const rawFs = r.cells[0]?.fontSize || medianFont;
            const fsPt = Math.max(
              8.5,
              Math.min(14, Math.round(rawFs * ptScale * 2) / 2)
            );
            return {
              text: lineText,
              isBold: rIdx === 0 || r.cells.every((c) => c.isBold),
              fontSizePt: rIdx === 0 ? Math.max(11, fsPt) : Math.min(10, fsPt),
            };
          }),
        };
      });

      positionedBlocks.push({
        y: bandTop,
        block: {
          kind: 'composite-row',
          columns,
        },
      });
      continue;
    }

    if (band.length === 1) {
      const single = band[0];
      positionedBlocks.push({
        y: bandTop,
        block: {
          kind: 'inline-image',
          imageBytes: single.pngBytes,
          widthPt: Math.max(16, Math.round(single.width * ptScale)),
          heightPt: Math.max(12, Math.round(single.height * ptScale)),
          align: single.align,
        },
      });
    } else {
      const spans = band.map((entry, idx) => {
        const leftBound = idx === 0 ? 0 : (band[idx - 1].x + band[idx - 1].width + entry.x) / 2;
        const rightBound =
          idx === band.length - 1
            ? Math.max(pageWidth, entry.x + entry.width)
            : (entry.x + entry.width + band[idx + 1].x) / 2;
        return Math.max(20, rightBound - leftBound);
      });
      const widthPcts = normalizeColumnWidthsPct(spans);
      const lastEntry = band[band.length - 1];
      const lastIsFarRight = lastEntry.x > pageWidth * 0.6;

      positionedBlocks.push({
        y: bandTop,
        block: {
          kind: 'image-row',
          images: band.map((entry, idx) => ({
            imageBytes: entry.pngBytes,
            widthPt: Math.max(16, Math.round(entry.width * ptScale)),
            heightPt: Math.max(12, Math.round(entry.height * ptScale)),
            widthPct: widthPcts[idx],
            align:
              idx === band.length - 1 && lastIsFarRight
                ? 'right'
                : 'left',
          })),
        },
      });
    }
  }

  // 3. Partition unconsumed text items into vertical bands around vector tables
  const unconsumedItems = cleanItems.filter((_, idx) => !consumedIndices.has(idx));
  if (vectorTables.length === 0) {
    positionedBlocks.push(
      ...analyzeSpatialBand(unconsumedItems, medianHeight, medianFont, pageWidth, false)
    );
  } else if (unconsumedItems.length > 0) {
    const bands: PositionedTextItem[][] = Array.from(
      { length: vectorTables.length + 1 },
      () => []
    );

    for (const it of unconsumedItems) {
      const cy = it.y + it.height / 2;
      let bandIdx = vectorTables.length;
      for (let t = 0; t < vectorTables.length; t += 1) {
        if (cy < vectorTables[t].topY) {
          bandIdx = t;
          break;
        }
        if (cy <= vectorTables[t].bottomY) {
          bandIdx = t;
          break;
        }
      }
      bands[bandIdx].push(it);
    }

    for (const band of bands) {
      if (band.length > 0) {
        positionedBlocks.push(
          ...analyzeSpatialBand(band, medianHeight, medianFont, pageWidth, true)
        );
      }
    }
  }

  positionedBlocks.sort((a, b) => a.y - b.y);

  return {
    pageNumber,
    blocks: positionedBlocks.map((entry) => entry.block),
  };
}
