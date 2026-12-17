import type { PirDocument, PirElementNode } from './types.js';

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const isTagBoundaryChar = (ch: string | undefined): boolean =>
  ch === undefined ||
  ch === '>' ||
  ch === '/' ||
  ch === ' ' ||
  ch === '\t' ||
  ch === '\n' ||
  ch === '\r';

const findInsertionOffset = (
  source: string,
  node: PirElementNode
): number | null => {
  if (
    hasOwn(node.props, 'data-pir-id') ||
    node.dynamicProps.includes('data-pir-id')
  ) {
    return null;
  }

  const start = node.span.start;
  if (start < 0 || start >= source.length || source[start] !== '<') {
    return null;
  }

  const tagEnd = start + 1 + node.tag.length;
  if (tagEnd > source.length) {
    return null;
  }

  const rawTag = source.slice(start + 1, tagEnd);
  if (rawTag.toLowerCase() !== node.tag.toLowerCase()) {
    return null;
  }

  if (!isTagBoundaryChar(source[tagEnd])) {
    return null;
  }

  return tagEnd;
};

/**
 * Surgically injects `data-pir-id="<id>"` onto every lifted HTML element
 * opening tag in reverse UTF-16 offset order. Skips React component tags,
 * code-islands, and elements that already carry `data-pir-id`.
 *
 * Inserting immediately after `<tagName` guarantees JSX expressions containing
 * `=>` or `>` inside attributes can never corrupt the injected attribute.
 */
export const instrumentSourceWithPirIds = (
  source: string,
  doc: PirDocument
): string => {
  const insertions: Array<{ offset: number; text: string }> = [];
  const seenOffsets = new Set<number>();

  for (const node of Object.values(doc.nodes)) {
    if (node.kind !== 'element') {
      continue;
    }
    const offset = findInsertionOffset(source, node);
    if (offset === null || seenOffsets.has(offset)) {
      continue;
    }
    seenOffsets.add(offset);
    insertions.push({
      offset,
      text: ` data-pir-id="${node.id}"`,
    });
  }

  if (insertions.length === 0) {
    return source;
  }

  insertions.sort((a, b) => b.offset - a.offset);

  let output = source;
  for (const insertion of insertions) {
    output =
      output.slice(0, insertion.offset) +
      insertion.text +
      output.slice(insertion.offset);
  }

  return output;
};
