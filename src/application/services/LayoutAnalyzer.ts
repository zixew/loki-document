import type {
  PageLayoutData,
  PositionedTextItem,
  StructuredBlock,
  StructuredPage,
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

const NUMERIC_CELL_RE =
  /^[-+(]?(?:Rp\s*|\$\s*|USD\s*|IDR\s*)?[-+]?[\d.,]+%?[)]?$/i;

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

  return {
    kind: 'table',
    rows,
    columnWidthsPct,
    columnAligns,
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

export function analyzePageLayout(
  page: PageLayoutData,
  pageNumber: number
): StructuredPage {
  const cleanItems = page.items.filter((it) => it.text.trim().length > 0);

  if (cleanItems.length === 0) {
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

  const rows = clusterRows(cleanItems, medianHeight).filter(
    (r) => r.cells.length > 0
  );

  const blocks: StructuredBlock[] = [];
  let tableBuffer: VisualRow[] = [];

  const flushTableBuffer = () => {
    if (tableBuffer.length === 0) {
      return;
    }
    blocks.push(buildTableBlock(tableBuffer, pageWidth));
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

        if (gapY > medianHeight * 4.2 && !isSparseSubtotal && row.cells.length !== maxColsInBuf) {
          flushTableBuffer();
        }
      }
      tableBuffer.push(row);
    } else {
      flushTableBuffer();
      blocks.push(classifySingleRow(row, medianFont, pageWidth));
    }
  }

  flushTableBuffer();

  return {
    pageNumber,
    blocks,
  };
}
