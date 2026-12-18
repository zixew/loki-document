import { describe, expect, it } from 'vitest';
import { PageRangeParser } from '@/application/services/PageRangeParser';
import { InvalidPageRangeError } from '@/domain/errors/DomainError';

describe('PageRangeParser', () => {
  const parser = new PageRangeParser();

  describe('valid ranges', () => {
    it('parses a single page', () => {
      expect(parser.parse('1', 5)).toEqual([
        { startPage: 1, endPage: 1, label: 'hal-1' },
      ]);
    });

    it('parses a single range', () => {
      expect(parser.parse('1-3', 5)).toEqual([
        { startPage: 1, endPage: 3, label: 'hal-1-3' },
      ]);
    });

    it('parses same start and end page as single-page label', () => {
      expect(parser.parse('3-3', 5)).toEqual([
        { startPage: 3, endPage: 3, label: 'hal-3' },
      ]);
    });

    it('parses multiple ranges and single pages with extra whitespace', () => {
      expect(parser.parse('  1 - 2 ,  3 , 4-5  ', 5)).toEqual([
        { startPage: 1, endPage: 2, label: 'hal-1-2' },
        { startPage: 3, endPage: 3, label: 'hal-3' },
        { startPage: 4, endPage: 5, label: 'hal-4-5' },
      ]);
    });

    it('allows overlapping and duplicate ranges', () => {
      expect(parser.parse('1-3, 2-4, 2, 1-3', 5)).toEqual([
        { startPage: 1, endPage: 3, label: 'hal-1-3' },
        { startPage: 2, endPage: 4, label: 'hal-2-4' },
        { startPage: 2, endPage: 2, label: 'hal-2' },
        { startPage: 1, endPage: 3, label: 'hal-1-3' },
      ]);
    });

    it('allows single-page document with page 1', () => {
      expect(parser.parse('1', 1)).toEqual([
        { startPage: 1, endPage: 1, label: 'hal-1' },
      ]);
    });
  });

  describe('invalid ranges', () => {
    it('rejects empty or whitespace-only input', () => {
      expect(() => parser.parse('', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('   ', 5)).toThrow(InvalidPageRangeError);
    });

    it('rejects empty segments from trailing, leading, or double commas', () => {
      expect(() => parser.parse('1,', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse(',1', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1, , 3', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1,,3', 5)).toThrow(InvalidPageRangeError);
    });

    it('rejects zero and negative page numbers', () => {
      expect(() => parser.parse('0', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('0-2', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('-1', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('-2-3', 5)).toThrow(InvalidPageRangeError);
    });

    it('rejects reversed ranges', () => {
      expect(() => parser.parse('5-2', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('3-1', 5)).toThrow(InvalidPageRangeError);
    });

    it('rejects out-of-bounds pages and ranges', () => {
      expect(() => parser.parse('6', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1-99', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1-3, 6', 5)).toThrow(InvalidPageRangeError);
    });

    it('rejects malformed syntax, letters, decimals, and double hyphens', () => {
      expect(() => parser.parse('abc', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1--3', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1-2-3', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1-', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1.5', 5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1-a', 5)).toThrow(InvalidPageRangeError);
    });

    it('rejects invalid totalPages values', () => {
      expect(() => parser.parse('1', 0)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1', -3)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1', 2.5)).toThrow(InvalidPageRangeError);
      expect(() => parser.parse('1', Number.NaN)).toThrow(InvalidPageRangeError);
    });
  });
});
