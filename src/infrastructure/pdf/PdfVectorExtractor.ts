import type {
  PdfEmbeddedImage,
  PdfFilledRect,
  PdfVectorLine,
} from '@/domain/entities/Document';

type Matrix2D = [number, number, number, number, number, number];

interface PathSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Box2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface GraphicsState {
  ctm: Matrix2D;
  fillHex: string;
}

export interface PdfJsViewportLike {
  width: number;
  height: number;
  convertToViewportPoint?: (x: number, y: number) => [number, number] | number[];
}

export interface PdfJsPageLike {
  getOperatorList: () => Promise<{
    fnArray: number[];
    argsArray: unknown[][];
  }>;
  getViewport: (params: { scale: number }) => PdfJsViewportLike;
  render: (params: {
    canvas: HTMLCanvasElement;
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfJsViewportLike;
  }) => { promise: Promise<void> };
}

export interface PdfJsOpsMap {
  save?: number;
  restore?: number;
  transform?: number;
  moveTo?: number;
  lineTo?: number;
  curveTo?: number;
  curveTo2?: number;
  curveTo3?: number;
  closePath?: number;
  rectangle?: number;
  stroke?: number;
  closeStroke?: number;
  fill?: number;
  eoFill?: number;
  fillStroke?: number;
  eoFillStroke?: number;
  closeFillStroke?: number;
  closeEOFillStroke?: number;
  endPath?: number;
  constructPath?: number;
  setFillRGBColor?: number;
  setFillGray?: number;
  setFillCMYKColor?: number;
  paintImageXObject?: number;
  paintInlineImageXObject?: number;
  paintImageXObjectRepeat?: number;
}

export interface ExtractedPageVectorsAndImages {
  vectorLines: PdfVectorLine[];
  filledRects: PdfFilledRect[];
  embeddedImages: PdfEmbeddedImage[];
}

const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrix(m: Matrix2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function clampByte(v: number): number {
  if (!Number.isFinite(v)) {
    return 0;
  }
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function parseColorHexFromArgs(
  kind: 'rgb' | 'gray' | 'cmyk',
  args: unknown[] | undefined
): string | null {
  if (!args || args.length === 0) {
    return null;
  }

  // pdfjs-dist v5/v6 often passes a CSS hex string such as ['#ff0000']
  if (typeof args[0] === 'string') {
    const raw = args[0].trim();
    const hex6 = /^#?([0-9a-fA-F]{6})$/.exec(raw);
    if (hex6) {
      return hex6[1].toUpperCase();
    }
    const hex3 = /^#?([0-9a-fA-F]{3})$/.exec(raw);
    if (hex3) {
      const s = hex3[1].toUpperCase();
      return `${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
    }
    const rgbFn = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(raw);
    if (rgbFn) {
      return rgbToHex(Number(rgbFn[1]), Number(rgbFn[2]), Number(rgbFn[3]));
    }
    return null;
  }

  if (kind === 'rgb' && args.length >= 3) {
    const r = Number(args[0]);
    const g = Number(args[1]);
    const b = Number(args[2]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      return null;
    }
    const scale = Math.max(r, g, b) <= 1 ? 255 : 1;
    return rgbToHex(r * scale, g * scale, b * scale);
  }

  if (kind === 'gray') {
    const g = Number(args[0]);
    if (!Number.isFinite(g)) {
      return null;
    }
    const byte = g <= 1 ? g * 255 : g;
    return rgbToHex(byte, byte, byte);
  }

  if (kind === 'cmyk' && args.length >= 4) {
    const c = Math.max(0, Math.min(1, Number(args[0])));
    const m = Math.max(0, Math.min(1, Number(args[1])));
    const y = Math.max(0, Math.min(1, Number(args[2])));
    const k = Math.max(0, Math.min(1, Number(args[3])));
    if ([c, m, y, k].some((v) => !Number.isFinite(v))) {
      return null;
    }
    const r = 255 * (1 - c) * (1 - k);
    const g = 255 * (1 - m) * (1 - k);
    const b = 255 * (1 - y) * (1 - k);
    return rgbToHex(r, g, b);
  }

  return null;
}

function toViewportPoint(
  viewport: PdfJsViewportLike,
  px: number,
  py: number
): [number, number] {
  if (typeof viewport.convertToViewportPoint === 'function') {
    const pt = viewport.convertToViewportPoint(px, py);
    return [pt[0], pt[1]];
  }
  return [px, viewport.height - py];
}

function boundingBoxFromPoints(points: Array<[number, number]>): Box2D {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

function boxesOverlapHeavily(a: Box2D, b: Box2D): boolean {
  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(a.x + a.width, b.x + b.width);
  const iy2 = Math.min(a.y + a.height, b.y + b.height);
  if (ix2 <= ix1 || iy2 <= iy1) {
    return false;
  }
  const inter = (ix2 - ix1) * (iy2 - iy1);
  const minArea = Math.max(1, Math.min(a.width * a.height, b.width * b.height));
  return inter / minArea >= 0.75;
}

function isStrokePaintOp(op: number, ops: PdfJsOpsMap): boolean {
  return (
    op === ops.stroke ||
    op === ops.closeStroke ||
    op === ops.fillStroke ||
    op === ops.eoFillStroke ||
    op === ops.closeFillStroke ||
    op === ops.closeEOFillStroke
  );
}

function isFillPaintOp(op: number, ops: PdfJsOpsMap): boolean {
  return (
    op === ops.fill ||
    op === ops.eoFill ||
    op === ops.fillStroke ||
    op === ops.eoFillStroke ||
    op === ops.closeFillStroke ||
    op === ops.closeEOFillStroke
  );
}

function isClosePaintOp(op: number, ops: PdfJsOpsMap): boolean {
  return (
    op === ops.closeStroke ||
    op === ops.closeFillStroke ||
    op === ops.closeEOFillStroke
  );
}

async function cropBoxFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  box: Box2D,
  scale: number
): Promise<PdfEmbeddedImage | null> {
  const sx = Math.max(0, Math.floor(box.x * scale));
  const sy = Math.max(0, Math.floor(box.y * scale));
  const sw = Math.min(
    sourceCanvas.width - sx,
    Math.max(1, Math.ceil(box.width * scale))
  );
  const sh = Math.min(
    sourceCanvas.height - sy,
    Math.max(1, Math.ceil(box.height * scale))
  );
  if (sw < 2 || sh < 2) {
    return null;
  }

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) {
    return null;
  }

  cropCtx.fillStyle = '#FFFFFF';
  cropCtx.fillRect(0, 0, sw, sh);
  cropCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const blob = await new Promise<Blob | null>((resolve) =>
    cropCanvas.toBlob((res) => resolve(res), 'image/png')
  );
  if (!blob) {
    return null;
  }

  const pngBytes = new Uint8Array(await blob.arrayBuffer());
  if (pngBytes.byteLength === 0) {
    return null;
  }

  return {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    pngBytes,
    widthPx: sw,
    heightPx: sh,
  };
}

export async function extractPageVectorsAndImages(
  page: PdfJsPageLike,
  viewport: PdfJsViewportLike,
  ops: PdfJsOpsMap,
  renderCanvasForCrops?: (scale: number) => Promise<HTMLCanvasElement | null>
): Promise<ExtractedPageVectorsAndImages> {
  const opList = await page.getOperatorList();
  const fnArray = opList?.fnArray ?? [];
  const argsArray = opList?.argsArray ?? [];

  const vectorLines: PdfVectorLine[] = [];
  const filledRects: PdfFilledRect[] = [];
  const rawImageBoxes: Box2D[] = [];

  const stateStack: GraphicsState[] = [];
  let ctm: Matrix2D = [...IDENTITY_MATRIX];
  let currentFillHex = '000000';

  let pathSegments: PathSegment[] = [];
  let pathRects: Box2D[] = [];
  let hasCur = false;
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;

  const resetPath = () => {
    pathSegments = [];
    pathRects = [];
    hasCur = false;
  };

  const mapPoint = (ux: number, uy: number): [number, number] => {
    const [px, py] = applyMatrix(ctm, ux, uy);
    return toViewportPoint(viewport, px, py);
  };

  const pushAxisLineIfValid = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (dy <= 2 && dx >= 6) {
      const y = (y1 + y2) / 2;
      vectorLines.push({
        x1: Math.min(x1, x2),
        y1: y,
        x2: Math.max(x1, x2),
        y2: y,
      });
    } else if (dx <= 2 && dy >= 6) {
      const x = (x1 + x2) / 2;
      vectorLines.push({
        x1: x,
        y1: Math.min(y1, y2),
        x2: x,
        y2: Math.max(y1, y2),
      });
    }
  };

  const addUserRect = (rx: number, ry: number, rw: number, rh: number) => {
    const p1 = mapPoint(rx, ry);
    const p2 = mapPoint(rx + rw, ry);
    const p3 = mapPoint(rx + rw, ry + rh);
    const p4 = mapPoint(rx, ry + rh);
    const box = boundingBoxFromPoints([p1, p2, p3, p4]);
    pathRects.push(box);
  };

  const addUserLine = (x1: number, y1: number, x2: number, y2: number) => {
    const [vx1, vy1] = mapPoint(x1, y1);
    const [vx2, vy2] = mapPoint(x2, y2);
    pathSegments.push({ x1: vx1, y1: vy1, x2: vx2, y2: vy2 });
  };

  const closeCurrentSubpath = () => {
    if (hasCur && (Math.abs(curX - startX) > 0.01 || Math.abs(curY - startY) > 0.01)) {
      addUserLine(curX, curY, startX, startY);
      curX = startX;
      curY = startY;
    }
  };

  const inferRectFromSegments = (segs: PathSegment[]): Box2D | null => {
    if (segs.length < 3 || segs.length > 8) {
      return null;
    }
    const pts: Array<[number, number]> = [];
    let axisCount = 0;
    for (const s of segs) {
      pts.push([s.x1, s.y1], [s.x2, s.y2]);
      if (Math.abs(s.y1 - s.y2) <= 2 || Math.abs(s.x1 - s.x2) <= 2) {
        axisCount += 1;
      }
    }
    if (axisCount < 3) {
      return null;
    }
    const box = boundingBoxFromPoints(pts);
    if (box.width <= 0.1 && box.height <= 0.1) {
      return null;
    }
    return box;
  };

  const flushPath = (doStroke: boolean, doFill: boolean, doClose = false) => {
    if (doClose) {
      closeCurrentSubpath();
    }

    if (doStroke) {
      for (const seg of pathSegments) {
        pushAxisLineIfValid(seg.x1, seg.y1, seg.x2, seg.y2);
      }
      for (const rect of pathRects) {
        if (rect.width >= 6) {
          pushAxisLineIfValid(rect.x, rect.y, rect.x + rect.width, rect.y);
          pushAxisLineIfValid(
            rect.x,
            rect.y + rect.height,
            rect.x + rect.width,
            rect.y + rect.height
          );
        }
        if (rect.height >= 6) {
          pushAxisLineIfValid(rect.x, rect.y, rect.x, rect.y + rect.height);
          pushAxisLineIfValid(
            rect.x + rect.width,
            rect.y,
            rect.x + rect.width,
            rect.y + rect.height
          );
        }
      }
    }

    if (doFill) {
      const candidateRects = [...pathRects];
      if (candidateRects.length === 0 && pathSegments.length >= 3) {
        const inferred = inferRectFromSegments(pathSegments);
        if (inferred) {
          candidateRects.push(inferred);
        }
      }

      for (const rect of candidateRects) {
        if (rect.height <= 2.5 && rect.width >= 6) {
          const midY = rect.y + rect.height / 2;
          vectorLines.push({
            x1: rect.x,
            y1: midY,
            x2: rect.x + rect.width,
            y2: midY,
          });
        } else if (rect.width <= 2.5 && rect.height >= 6) {
          const midX = rect.x + rect.width / 2;
          vectorLines.push({
            x1: midX,
            y1: rect.y,
            x2: midX,
            y2: rect.y + rect.height,
          });
        } else if (
          rect.width >= 10 &&
          rect.height >= 8 &&
          currentFillHex !== 'FFFFFF'
        ) {
          filledRects.push({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            colorHex: currentFillHex,
          });
        }
      }
    }

    resetPath();
  };

  const parseConstructPath = (args: unknown[]) => {
    if (!args || args.length === 0) {
      return;
    }

    // pdfjs-dist v5/v6 format: [paintOp, [Float32Array], minMax]
    if (typeof args[0] === 'number') {
      const paintOp = args[0];
      const dataContainer = args[1];
      const rawBuffer = Array.isArray(dataContainer)
        ? (dataContainer[0] as ArrayLike<number> | undefined)
        : (dataContainer as ArrayLike<number> | undefined);

      if (rawBuffer && typeof rawBuffer.length === 'number') {
        let idx = 0;
        const len = rawBuffer.length;
        while (idx < len) {
          const drawOp = rawBuffer[idx];
          idx += 1;
          if (drawOp === 0 && idx + 1 < len) {
            // DrawOPS.moveTo
            curX = rawBuffer[idx];
            curY = rawBuffer[idx + 1];
            startX = curX;
            startY = curY;
            hasCur = true;
            idx += 2;
          } else if (drawOp === 1 && idx + 1 < len) {
            // DrawOPS.lineTo
            const nx = rawBuffer[idx];
            const ny = rawBuffer[idx + 1];
            if (hasCur) {
              addUserLine(curX, curY, nx, ny);
            }
            curX = nx;
            curY = ny;
            hasCur = true;
            idx += 2;
          } else if (drawOp === 2 && idx + 5 < len) {
            // DrawOPS.curveTo
            curX = rawBuffer[idx + 4];
            curY = rawBuffer[idx + 5];
            hasCur = true;
            idx += 6;
          } else if (drawOp === 3 && idx + 3 < len) {
            // DrawOPS.quadraticCurveTo
            curX = rawBuffer[idx + 2];
            curY = rawBuffer[idx + 3];
            hasCur = true;
            idx += 4;
          } else if (drawOp === 4) {
            // DrawOPS.closePath
            closeCurrentSubpath();
          } else {
            break;
          }
        }
      }

      if (paintOp === ops.endPath) {
        resetPath();
      } else {
        flushPath(
          isStrokePaintOp(paintOp, ops),
          isFillPaintOp(paintOp, ops),
          isClosePaintOp(paintOp, ops)
        );
      }
      return;
    }

    // Legacy pdfjs format: [subOps: number[], coords: number[]]
    if (Array.isArray(args[0])) {
      const subOps = args[0] as number[];
      const coords = (args[1] as ArrayLike<number> | undefined) ?? [];
      let cIdx = 0;
      for (const subOp of subOps) {
        if (subOp === ops.moveTo) {
          curX = Number(coords[cIdx] ?? 0);
          curY = Number(coords[cIdx + 1] ?? 0);
          startX = curX;
          startY = curY;
          hasCur = true;
          cIdx += 2;
        } else if (subOp === ops.lineTo) {
          const nx = Number(coords[cIdx] ?? 0);
          const ny = Number(coords[cIdx + 1] ?? 0);
          if (hasCur) {
            addUserLine(curX, curY, nx, ny);
          }
          curX = nx;
          curY = ny;
          hasCur = true;
          cIdx += 2;
        } else if (subOp === ops.rectangle) {
          const rx = Number(coords[cIdx] ?? 0);
          const ry = Number(coords[cIdx + 1] ?? 0);
          const rw = Number(coords[cIdx + 2] ?? 0);
          const rh = Number(coords[cIdx + 3] ?? 0);
          addUserRect(rx, ry, rw, rh);
          cIdx += 4;
        } else if (subOp === ops.curveTo) {
          curX = Number(coords[cIdx + 4] ?? curX);
          curY = Number(coords[cIdx + 5] ?? curY);
          hasCur = true;
          cIdx += 6;
        } else if (subOp === ops.curveTo2 || subOp === ops.curveTo3) {
          curX = Number(coords[cIdx + 2] ?? curX);
          curY = Number(coords[cIdx + 3] ?? curY);
          hasCur = true;
          cIdx += 4;
        } else if (subOp === ops.closePath) {
          closeCurrentSubpath();
        }
      }
    }
  };

  for (let i = 0; i < fnArray.length; i += 1) {
    const fn = fnArray[i];
    const args = argsArray[i];

    try {
      if (fn === ops.save) {
        stateStack.push({ ctm: [...ctm], fillHex: currentFillHex });
      } else if (fn === ops.restore) {
        const prev = stateStack.pop();
        if (prev) {
          ctm = prev.ctm;
          currentFillHex = prev.fillHex;
        }
      } else if (fn === ops.transform && Array.isArray(args) && args.length >= 6) {
        const next: Matrix2D = [
          Number(args[0]),
          Number(args[1]),
          Number(args[2]),
          Number(args[3]),
          Number(args[4]),
          Number(args[5]),
        ];
        if (next.every((n) => Number.isFinite(n))) {
          ctm = multiplyMatrix(ctm, next);
        }
      } else if (fn === ops.setFillRGBColor) {
        const hex = parseColorHexFromArgs('rgb', args);
        if (hex) currentFillHex = hex;
      } else if (fn === ops.setFillGray) {
        const hex = parseColorHexFromArgs('gray', args);
        if (hex) currentFillHex = hex;
      } else if (fn === ops.setFillCMYKColor) {
        const hex = parseColorHexFromArgs('cmyk', args);
        if (hex) currentFillHex = hex;
      } else if (fn === ops.constructPath) {
        parseConstructPath(args);
      } else if (fn === ops.moveTo && Array.isArray(args) && args.length >= 2) {
        curX = Number(args[0]);
        curY = Number(args[1]);
        startX = curX;
        startY = curY;
        hasCur = true;
      } else if (fn === ops.lineTo && Array.isArray(args) && args.length >= 2) {
        const nx = Number(args[0]);
        const ny = Number(args[1]);
        if (hasCur) {
          addUserLine(curX, curY, nx, ny);
        }
        curX = nx;
        curY = ny;
        hasCur = true;
      } else if (fn === ops.rectangle && Array.isArray(args) && args.length >= 4) {
        addUserRect(
          Number(args[0]),
          Number(args[1]),
          Number(args[2]),
          Number(args[3])
        );
      } else if (fn === ops.closePath) {
        closeCurrentSubpath();
      } else if (fn === ops.endPath) {
        resetPath();
      } else if (isStrokePaintOp(fn, ops) || isFillPaintOp(fn, ops)) {
        flushPath(
          isStrokePaintOp(fn, ops),
          isFillPaintOp(fn, ops),
          isClosePaintOp(fn, ops)
        );
      } else if (
        fn === ops.paintImageXObject ||
        fn === ops.paintInlineImageXObject ||
        fn === ops.paintImageXObjectRepeat
      ) {
        const p1 = mapPoint(0, 0);
        const p2 = mapPoint(1, 0);
        const p3 = mapPoint(1, 1);
        const p4 = mapPoint(0, 1);
        const box = boundingBoxFromPoints([p1, p2, p3, p4]);
        const isFullPageBg =
          box.width > viewport.width * 0.92 && box.height > viewport.height * 0.92;
        if (box.width >= 16 && box.height >= 12 && !isFullPageBg) {
          rawImageBoxes.push(box);
        }
      }
    } catch {
      // Never allow an unusual PDF operator to abort vector extraction
    }
  }

  // Deduplicate heavily overlapping image bounding boxes
  const imageBoxes: Box2D[] = [];
  for (const box of rawImageBoxes) {
    if (!imageBoxes.some((existing) => boxesOverlapHeavily(existing, box))) {
      imageBoxes.push(box);
    }
  }

  const embeddedImages: PdfEmbeddedImage[] = [];
  if (imageBoxes.length > 0 && typeof document !== 'undefined') {
    const cropScale = 2;
    try {
      let renderedCanvas: HTMLCanvasElement | null = null;
      if (renderCanvasForCrops) {
        renderedCanvas = await renderCanvasForCrops(cropScale);
      } else {
        const hiViewport = page.getViewport({ scale: cropScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(hiViewport.width));
        canvas.height = Math.max(1, Math.floor(hiViewport.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({
            canvas,
            canvasContext: ctx,
            viewport: hiViewport,
          }).promise;
          renderedCanvas = canvas;
        }
      }

      if (renderedCanvas) {
        for (const box of imageBoxes) {
          const cropped = await cropBoxFromCanvas(renderedCanvas, box, cropScale);
          if (cropped) {
            embeddedImages.push(cropped);
          }
        }
      }
    } catch {
      // Skip image cropping if canvas rendering is unavailable
    }
  }

  return {
    vectorLines,
    filledRects,
    embeddedImages,
  };
}
