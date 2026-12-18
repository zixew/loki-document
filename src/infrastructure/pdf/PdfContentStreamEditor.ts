import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from 'pdf-lib';

export interface PdfPointRect {
  /** PDF user-space coordinates (origin at bottom-left, in points) */
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Mat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY: Mat2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function multiplyMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function applyMat(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  };
}

function pointInsideAnyTarget(
  px: number,
  py: number,
  targets: PdfPointRect[],
  hitSet: Set<number>
): boolean {
  let matched = false;
  for (let i = 0; i < targets.length; i += 1) {
    const r = targets[i];
    const tolX = Math.max(8, r.width * 0.12);
    const tolY = Math.max(6, r.height * 0.45);
    if (
      px >= r.x - tolX &&
      px <= r.x + r.width + tolX &&
      py >= r.y - tolY &&
      py <= r.y + r.height + tolY
    ) {
      hitSet.add(i);
      matched = true;
    }
  }
  return matched;
}

/**
 * Strips matching text-drawing operators (`Tj`, `TJ`, `'`, `"`) inside `BT ... ET`
 * blocks whose transformed PDF coordinates fall within any target rectangle.
 * Tracks `q`/`Q`/`cm` CTM and `Tm`/`Td`/`TD`/`TL`/`T*` text matrices.
 */
function stripTextOperatorsFromStreamText(
  streamText: string,
  targets: PdfPointRect[],
  hitSet: Set<number>
): { output: string; modified: boolean } {
  if (targets.length === 0 || !streamText.includes('BT')) {
    return { output: streamText, modified: false };
  }

  let modified = false;
  const ctmStack: Mat2D[] = [];
  let ctm: Mat2D = { ...IDENTITY };
  let inText = false;
  let tm: Mat2D = { ...IDENTITY };
  let tlm: Mat2D = { ...IDENTITY };
  let leading = 0;

  // Tokenize PDF content stream while preserving exact raw slices for unmodified ops
  const len = streamText.length;
  let pos = 0;
  let out = '';

  const isWs = (ch: string) =>
    ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0';
  const isDelim = (ch: string) =>
    ch === '(' ||
    ch === ')' ||
    ch === '<' ||
    ch === '>' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === '/' ||
    ch === '%';

  interface Token {
    raw: string;
    start: number;
    end: number;
    kind: 'word' | 'string' | 'hex' | 'array' | 'dict' | 'name' | 'comment';
  }

  const readToken = (): Token | null => {
    while (pos < len && isWs(streamText[pos])) {
      pos += 1;
    }
    if (pos >= len) return null;
    const start = pos;
    const ch = streamText[pos];

    if (ch === '%') {
      while (pos < len && streamText[pos] !== '\n' && streamText[pos] !== '\r') {
        pos += 1;
      }
      return { raw: streamText.slice(start, pos), start, end: pos, kind: 'comment' };
    }

    if (ch === '(') {
      let depth = 1;
      pos += 1;
      while (pos < len && depth > 0) {
        if (streamText[pos] === '\\') {
          pos += 2;
          continue;
        }
        if (streamText[pos] === '(') depth += 1;
        else if (streamText[pos] === ')') depth -= 1;
        pos += 1;
      }
      return { raw: streamText.slice(start, pos), start, end: pos, kind: 'string' };
    }

    if (ch === '<') {
      if (streamText[pos + 1] === '<') {
        let depth = 1;
        pos += 2;
        while (pos < len && depth > 0) {
          if (streamText[pos] === '<' && streamText[pos + 1] === '<') {
            depth += 1;
            pos += 2;
          } else if (streamText[pos] === '>' && streamText[pos + 1] === '>') {
            depth -= 1;
            pos += 2;
          } else {
            pos += 1;
          }
        }
        return { raw: streamText.slice(start, pos), start, end: pos, kind: 'dict' };
      }
      pos += 1;
      while (pos < len && streamText[pos] !== '>') {
        pos += 1;
      }
      if (pos < len) pos += 1;
      return { raw: streamText.slice(start, pos), start, end: pos, kind: 'hex' };
    }

    if (ch === '[') {
      let depth = 1;
      pos += 1;
      while (pos < len && depth > 0) {
        const c = streamText[pos];
        if (c === '(') {
          let sDepth = 1;
          pos += 1;
          while (pos < len && sDepth > 0) {
            if (streamText[pos] === '\\') {
              pos += 2;
              continue;
            }
            if (streamText[pos] === '(') sDepth += 1;
            else if (streamText[pos] === ')') sDepth -= 1;
            pos += 1;
          }
          continue;
        }
        if (c === '[') depth += 1;
        else if (c === ']') depth -= 1;
        pos += 1;
      }
      return { raw: streamText.slice(start, pos), start, end: pos, kind: 'array' };
    }

    if (ch === '/') {
      pos += 1;
      while (pos < len && !isWs(streamText[pos]) && !isDelim(streamText[pos])) {
        pos += 1;
      }
      return { raw: streamText.slice(start, pos), start, end: pos, kind: 'name' };
    }

    while (pos < len && !isWs(streamText[pos]) && !isDelim(streamText[pos])) {
      pos += 1;
    }
    return { raw: streamText.slice(start, pos), start, end: pos, kind: 'word' };
  };

  const isNumericToken = (tok: Token) =>
    tok.kind === 'word' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(tok.raw);

  const operands: Token[] = [];
  let cursor = 0;

  while (pos < len) {
    const tok = readToken();
    if (!tok) break;
    if (tok.kind === 'comment') continue;

    // Operands accumulate until a non-numeric word operator arrives
    if (
      tok.kind !== 'word' ||
      isNumericToken(tok) ||
      tok.raw === 'true' ||
      tok.raw === 'false' ||
      tok.raw === 'null'
    ) {
      operands.push(tok);
      continue;
    }

    const op = tok.raw;
    const nums = operands.map((o) => Number.parseFloat(o.raw));

    if (op === 'q') {
      ctmStack.push({ ...ctm });
    } else if (op === 'Q') {
      ctm = ctmStack.pop() ?? { ...IDENTITY };
    } else if (op === 'cm' && nums.length >= 6 && nums.slice(-6).every(Number.isFinite)) {
      const [a, b, c, d, e, f] = nums.slice(-6);
      ctm = multiplyMat(ctm, { a, b, c, d, e, f });
    } else if (op === 'BT') {
      inText = true;
      tm = { ...IDENTITY };
      tlm = { ...IDENTITY };
    } else if (op === 'ET') {
      inText = false;
    } else if (inText && op === 'Tm' && nums.length >= 6 && nums.slice(-6).every(Number.isFinite)) {
      const [a, b, c, d, e, f] = nums.slice(-6);
      tm = { a, b, c, d, e, f };
      tlm = { ...tm };
    } else if (inText && (op === 'Td' || op === 'TD') && nums.length >= 2) {
      const tx = nums[nums.length - 2];
      const ty = nums[nums.length - 1];
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        if (op === 'TD') {
          leading = -ty;
        }
        tlm = multiplyMat(tlm, { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty });
        tm = { ...tlm };
      }
    } else if (inText && op === 'TL' && nums.length >= 1 && Number.isFinite(nums[nums.length - 1])) {
      leading = nums[nums.length - 1];
    } else if (inText && op === 'T*') {
      tlm = multiplyMat(tlm, { a: 1, b: 0, c: 0, d: 1, e: 0, f: -leading });
      tm = { ...tlm };
    } else if (inText && (op === 'Tj' || op === 'TJ' || op === "'" || op === '"')) {
      if (op === "'" || op === '"') {
        tlm = multiplyMat(tlm, { a: 1, b: 0, c: 0, d: 1, e: 0, f: -leading });
        tm = { ...tlm };
      }
      const combined = multiplyMat(ctm, tm);
      const pt = applyMat(combined, 0, 0);
      if (pointInsideAnyTarget(pt.x, pt.y, targets, hitSet)) {
        // Strip this text-drawing instruction directly from the PDF content stream!
        const opStart = operands.length > 0 ? operands[0].start : tok.start;
        out += streamText.slice(cursor, opStart);
        cursor = tok.end;
        modified = true;
      }
    }

    operands.length = 0;
  }

  if (!modified) {
    return { output: streamText, modified: false };
  }

  out += streamText.slice(cursor);
  return { output: out, modified: true };
}

function decodeBytesLatin1(bytes: Uint8Array): string {
  let result = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    result += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return result;
}

function encodeBytesLatin1(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * Attempts to remove existing PDF text operators matching `targets` directly
 * from the page's content stream(s). Returns the set of target indices that
 * were cleanly stripped from the native PDF stream.
 */
export function removeTextFromPageContentStream(
  doc: PDFDocument,
  page: PDFPage,
  targets: PdfPointRect[]
): Set<number> {
  const hitSet = new Set<number>();
  if (targets.length === 0) {
    return hitSet;
  }

  const contents = page.node.Contents();
  if (!contents) {
    return hitSet;
  }

  const processStream = (rawStream: PDFRawStream): PDFRef | null => {
    try {
      const decodedBytes = decodePDFRawStream(rawStream).decode();
      const text = decodeBytesLatin1(decodedBytes);
      const { output, modified } = stripTextOperatorsFromStreamText(text, targets, hitSet);
      if (!modified) {
        return null;
      }
      const newStream = doc.context.flateStream(encodeBytesLatin1(output));
      return doc.context.register(newStream);
    } catch {
      return null;
    }
  };

  if (contents instanceof PDFRawStream) {
    const newRef = processStream(contents);
    if (newRef) {
      page.node.set(PDFName.of('Contents'), newRef);
    }
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i += 1) {
      const obj = contents.lookup(i);
      if (obj instanceof PDFRawStream) {
        const newRef = processStream(obj);
        if (newRef) {
          contents.set(i, newRef);
        }
      }
    }
  }

  return hitSet;
}
