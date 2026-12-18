import type { CsvDelimiter } from '@/domain/entities/OfficeTools';
import { InvalidFileError } from '@/domain/errors/DomainError';

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function detectDelimiter(text: string): CsvDelimiter {
  let commaCount = 0;
  let semicolonCount = 0;
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (commaCount > 0 || semicolonCount > 0) {
        break;
      }
      atFieldStart = true;
    } else if (ch === ',') {
      commaCount += 1;
      atFieldStart = true;
    } else if (ch === ';') {
      semicolonCount += 1;
      atFieldStart = true;
    } else {
      atFieldStart = false;
    }
  }

  return semicolonCount > commaCount ? ';' : ',';
}

export function parseCsv(text: string): string[][] {
  const clean = stripBom(text);
  if (clean.trim().length === 0) {
    return [];
  }

  const delimiter = detectDelimiter(clean);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Drop trailing blank line produced by final newline
  while (
    rows.length > 0 &&
    rows[rows.length - 1].length === 1 &&
    rows[rows.length - 1][0] === ''
  ) {
    rows.pop();
  }

  return rows;
}

export function serializeCsv(rows: string[][], delimiter: CsvDelimiter): string {
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        const value = cell ?? '';
        const needsQuote =
          value.includes(delimiter) ||
          value.includes('"') ||
          value.includes('\n') ||
          value.includes('\r');
        if (!needsQuote) {
          return value;
        }
        return `"${value.replace(/"/g, '""')}"`;
      })
      .join(delimiter)
  );

  return `\uFEFF${lines.join('\r\n')}`;
}

function stringifyJsonCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

export function parseJsonToTable(text: string): string[][] {
  const clean = stripBom(text).trim();
  if (!clean) {
    throw new InvalidFileError('Berkas JSON kosong dan tidak dapat dikonversi.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    throw new InvalidFileError('Format JSON tidak valid. Periksa sintaks tanda kutip dan kurung.');
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      throw new InvalidFileError('Array JSON kosong dan tidak memiliki data baris.');
    }

    if (Array.isArray(parsed[0])) {
      return parsed.map((row) =>
        Array.isArray(row) ? row.map((cell) => stringifyJsonCell(cell)) : [stringifyJsonCell(row)]
      );
    }

    if (typeof parsed[0] === 'object' && parsed[0] !== null) {
      const headers: string[] = [];
      const headerSet = new Set<string>();

      for (const item of parsed) {
        if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
          for (const key of Object.keys(item as Record<string, unknown>)) {
            if (!headerSet.has(key)) {
              headerSet.add(key);
              headers.push(key);
            }
          }
        }
      }

      if (headers.length === 0) {
        throw new InvalidFileError('Objek di dalam array JSON tidak memiliki kolom.');
      }

      const rows: string[][] = [headers];
      for (const item of parsed) {
        if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
          const rec = item as Record<string, unknown>;
          rows.push(headers.map((key) => stringifyJsonCell(rec[key])));
        } else {
          rows.push([stringifyJsonCell(item)]);
        }
      }
      return rows;
    }

    // Array of primitives
    return [['Nilai'], ...parsed.map((item) => [stringifyJsonCell(item)])];
  }

  if (typeof parsed === 'object' && parsed !== null) {
    const rec = parsed as Record<string, unknown>;
    const keys = Object.keys(rec);
    if (keys.length === 0) {
      throw new InvalidFileError('Objek JSON kosong dan tidak memiliki kolom.');
    }
    return [keys, keys.map((key) => stringifyJsonCell(rec[key]))];
  }

  throw new InvalidFileError(
    'JSON harus berupa array objek, array 2 dimensi, atau objek dengan pasangan kunci-nilai.'
  );
}

export function serializeTableToJson(rows: string[][]): string {
  if (rows.length === 0) {
    return '[]';
  }

  const rawHeaders = rows[0];
  const colCount = Math.max(
    rawHeaders.length,
    ...rows.slice(1).map((r) => r.length)
  );

  const keys: string[] = [];
  const usedKeys = new Set<string>();

  for (let i = 0; i < colCount; i += 1) {
    const base = (rawHeaders[i] ?? '').trim() || `kolom_${i + 1}`;
    let candidate = base;
    let suffix = 2;
    while (usedKeys.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    usedKeys.add(candidate);
    keys.push(candidate);
  }

  const records = rows.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    for (let i = 0; i < keys.length; i += 1) {
      obj[keys[i]] = row[i] ?? '';
    }
    return obj;
  });

  return JSON.stringify(records, null, 2);
}
