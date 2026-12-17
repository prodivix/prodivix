import type { SourceSpan } from './types.js';

/**
 * Precomputed line-start offset index for O(log N) UTF-16 offset to
 * 1-based line/column conversion. Shared across TSX and HTML lifters so both
 * backends guarantee identical SourceSpan semantics on LF and CRLF files.
 */
export class SourceLineIndex {
  private readonly lineStarts: readonly number[];
  private readonly length: number;

  constructor(source: string) {
    const starts: number[] = [0];
    for (let i = 0; i < source.length; i += 1) {
      if (source.charCodeAt(i) === 10) {
        starts.push(i + 1);
      }
    }
    this.lineStarts = starts;
    this.length = source.length;
  }

  positionAt(offset: number): { line: number; column: number } {
    const clamped = Math.max(0, Math.min(offset, this.length));
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const lineStart = this.lineStarts[mid]!;
      if (lineStart <= clamped) {
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const lineIndex = Math.max(0, high);
    const lineStart = this.lineStarts[lineIndex]!;
    return {
      line: lineIndex + 1,
      column: clamped - lineStart + 1,
    };
  }

  spanOf(start: number, end: number): SourceSpan {
    const safeStart = Math.max(0, Math.min(start, this.length));
    const safeEnd = Math.max(safeStart, Math.min(end, this.length));
    const startPos = this.positionAt(safeStart);
    const endPos = this.positionAt(safeEnd);
    return {
      start: safeStart,
      end: safeEnd,
      startLine: startPos.line,
      startColumn: startPos.column,
      endLine: endPos.line,
      endColumn: endPos.column,
    };
  }
}

export const normalizeWhitespace = (value: string): string =>
  value.replace(/\s+/g, ' ').trim();

export const truncatePreview = (value: string, maxLength = 80): string => {
  const normalized = normalizeWhitespace(value);
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, maxLength - 3))}...`;
};

/**
 * Computes the trimmed UTF-16 offset range inside `source` for a raw text slice
 * `[rawStart, rawEnd)`, returning `null` if the slice is whitespace-only.
 */
export const trimmedRange = (
  source: string,
  rawStart: number,
  rawEnd: number
): { start: number; end: number } | null => {
  let start = Math.max(0, rawStart);
  let end = Math.min(source.length, rawEnd);
  while (start < end && /\s/.test(source[start]!)) {
    start += 1;
  }
  while (end > start && /\s/.test(source[end - 1]!)) {
    end -= 1;
  }
  if (start >= end) {
    return null;
  }
  return { start, end };
};
