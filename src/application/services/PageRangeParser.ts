import type { SplitRange } from '@/domain/entities/Document';
import { InvalidPageRangeError } from '@/domain/errors/DomainError';

export class PageRangeParser {
  public parse(rawInput: string, totalPages: number): SplitRange[] {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      throw new InvalidPageRangeError(
        'Jumlah halaman dokumen tidak valid untuk pemisahan.'
      );
    }

    const trimmed = rawInput.trim();
    if (!trimmed) {
      throw new InvalidPageRangeError(
        'Rentang halaman tidak boleh kosong. Contoh: 1-3, 4, 6-8.'
      );
    }

    const segments = trimmed.split(',');
    const ranges: SplitRange[] = [];

    for (const rawSegment of segments) {
      const segment = rawSegment.trim();
      if (!segment) {
        throw new InvalidPageRangeError(
          'Terdapat tanda koma berlebih atau segmen rentang kosong.'
        );
      }

      if (segment.includes('-')) {
        const parts = segment.split('-').map((p) => p.trim());
        if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
          throw new InvalidPageRangeError(
            `Format rentang "${segment}" tidak valid. Gunakan angka seperti 1-3.`
          );
        }

        const start = Number.parseInt(parts[0], 10);
        const end = Number.parseInt(parts[1], 10);

        if (start <= 0 || end <= 0) {
          throw new InvalidPageRangeError(
            `Nomor halaman pada "${segment}" harus lebih besar dari 0.`
          );
        }

        if (start > end) {
          throw new InvalidPageRangeError(
            `Rentang terbalik "${segment}": halaman awal (${start}) lebih besar dari halaman akhir (${end}).`
          );
        }

        if (end > totalPages) {
          throw new InvalidPageRangeError(
            `Rentang "${segment}" melebihi jumlah halaman dokumen (${totalPages} halaman).`
          );
        }

        ranges.push({
          startPage: start,
          endPage: end,
          label: start === end ? `hal-${start}` : `hal-${start}-${end}`,
        });
      } else {
        if (!/^\d+$/.test(segment)) {
          throw new InvalidPageRangeError(
            `Nomor halaman "${segment}" tidak valid. Hanya angka dan tanda hubung yang diizinkan.`
          );
        }

        const page = Number.parseInt(segment, 10);

        if (page <= 0) {
          throw new InvalidPageRangeError(
            `Nomor halaman "${segment}" harus lebih besar dari 0.`
          );
        }

        if (page > totalPages) {
          throw new InvalidPageRangeError(
            `Halaman ${page} melebihi jumlah halaman dokumen (${totalPages} halaman).`
          );
        }

        ranges.push({
          startPage: page,
          endPage: page,
          label: `hal-${page}`,
        });
      }
    }

    return ranges;
  }
}
