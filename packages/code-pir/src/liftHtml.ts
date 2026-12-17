import { isUnsafeObjectKey } from '@prodivix/shared/safety';
import { inferSemanticRole } from './roles.js';
import {
  SourceLineIndex,
  normalizeWhitespace,
  trimmedRange,
  truncatePreview,
} from './span.js';
import { parseTailwindClasses } from './tailwind.js';
import type {
  PirElementNode,
  PirEventInfo,
  PirNode,
  SourceSpan,
} from './types.js';

export interface HtmlLiftResult {
  rootIds: string[];
  nodes: Record<string, PirNode>;
  warnings: string[];
}

export interface ParsedHtmlAttribute {
  name: string;
  rawName: string;
  nameStart: number;
  nameEnd: number;
  attrStart: number;
  attrEnd: number;
  hasValue: boolean;
  value: string;
  valueStart?: number;
  valueEnd?: number;
}

export interface ParsedHtmlOpeningTag {
  tagName: string;
  rawTagName: string;
  tagStart: number;
  tagEnd: number;
  selfClosing: boolean;
  attributes: ParsedHtmlAttribute[];
}

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template']);

const SKIPPED_NON_UI_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
]);

const decodeHtmlEntities = (value: string): string =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&copy;/g, '©');

const isWhitespace = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 13 || code === 12;

const isTagNameChar = (ch: string): boolean => /[A-Za-z0-9:_-]/.test(ch);

const isAttrNameChar = (ch: string): boolean => !/[\s=/>"']/.test(ch);

/**
 * Parses an HTML opening tag starting at `startOffset` (which must point to `<`).
 * Exported internally for reuse by `patch.ts` when editing HTML attributes.
 */
export const parseHtmlOpeningTag = (
  source: string,
  startOffset: number
): ParsedHtmlOpeningTag | null => {
  const len = source.length;
  if (startOffset >= len || source[startOffset] !== '<') {
    return null;
  }

  let cursor = startOffset + 1;
  const nameStart = cursor;
  while (cursor < len && isTagNameChar(source[cursor]!)) {
    cursor += 1;
  }
  if (cursor === nameStart) {
    return null;
  }

  const rawTagName = source.slice(nameStart, cursor);
  const tagName = rawTagName.toLowerCase();
  const attributes: ParsedHtmlAttribute[] = [];
  let selfClosing = false;

  while (cursor < len) {
    while (cursor < len && isWhitespace(source.charCodeAt(cursor))) {
      cursor += 1;
    }
    if (cursor >= len) break;

    const ch = source[cursor]!;
    if (ch === '>') {
      cursor += 1;
      return {
        tagName,
        rawTagName,
        tagStart: startOffset,
        tagEnd: cursor,
        selfClosing,
        attributes,
      };
    }
    if (ch === '/' && source[cursor + 1] === '>') {
      selfClosing = true;
      cursor += 2;
      return {
        tagName,
        rawTagName,
        tagStart: startOffset,
        tagEnd: cursor,
        selfClosing,
        attributes,
      };
    }
    if (ch === '/') {
      cursor += 1;
      continue;
    }

    const attrStart = cursor;
    const attrNameStart = cursor;
    while (cursor < len && isAttrNameChar(source[cursor]!)) {
      cursor += 1;
    }
    if (cursor === attrNameStart) {
      cursor += 1;
      continue;
    }
    const rawAttrName = source.slice(attrNameStart, cursor);
    const attrName = rawAttrName.toLowerCase();
    const attrNameEnd = cursor;

    let lookahead = cursor;
    while (lookahead < len && isWhitespace(source.charCodeAt(lookahead))) {
      lookahead += 1;
    }

    if (source[lookahead] === '=') {
      cursor = lookahead + 1;
      while (cursor < len && isWhitespace(source.charCodeAt(cursor))) {
        cursor += 1;
      }
      const valueStart = cursor;
      let value = '';
      if (source[cursor] === '"' || source[cursor] === "'") {
        const quote = source[cursor]!;
        cursor += 1;
        const innerStart = cursor;
        while (cursor < len && source[cursor] !== quote) {
          cursor += 1;
        }
        value = decodeHtmlEntities(source.slice(innerStart, cursor));
        if (cursor < len && source[cursor] === quote) {
          cursor += 1;
        }
      } else {
        const innerStart = cursor;
        while (
          cursor < len &&
          !isWhitespace(source.charCodeAt(cursor)) &&
          source[cursor] !== '>' &&
          !(source[cursor] === '/' && source[cursor + 1] === '>')
        ) {
          cursor += 1;
        }
        value = decodeHtmlEntities(source.slice(innerStart, cursor));
      }
      const valueEnd = cursor;
      attributes.push({
        name: attrName,
        rawName: rawAttrName,
        nameStart: attrNameStart,
        nameEnd: attrNameEnd,
        attrStart,
        attrEnd: valueEnd,
        hasValue: true,
        value,
        valueStart,
        valueEnd,
      });
    } else {
      attributes.push({
        name: attrName,
        rawName: rawAttrName,
        nameStart: attrNameStart,
        nameEnd: attrNameEnd,
        attrStart,
        attrEnd: attrNameEnd,
        hasValue: false,
        value: '',
      });
    }
  }

  return {
    tagName,
    rawTagName,
    tagStart: startOffset,
    tagEnd: cursor,
    selfClosing,
    attributes,
  };
};

export const parseInlineCssStyle = (
  rawStyle: string
): Record<string, string | number> | undefined => {
  const result: Record<string, string | number> = {};
  for (const decl of rawStyle.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const rawProp = decl.slice(0, colon).trim().toLowerCase();
    const rawVal = decl.slice(colon + 1).trim();
    if (!rawProp || !rawVal || isUnsafeObjectKey(rawProp)) continue;
    result[rawProp] = rawVal;
  }
  return Object.keys(result).length > 0 ? result : undefined;
};

export const isSuspectedNoopInlineHandler = (handlerCode: string): boolean => {
  const trimmed = handlerCode.trim().replace(/;+$/, '').trim();
  if (!trimmed) {
    return true;
  }
  if (
    /^(?:return\s+(?:false|true|undefined|null)|void\s*\(\s*0\s*\)|javascript\s*:\s*void\s*\(\s*0\s*\)|undefined|null)$/i.test(
      trimmed
    )
  ) {
    return true;
  }

  const statements = trimmed
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (statements.length === 0) {
    return true;
  }

  return statements.every((stmt) =>
    /^(?:return\s+(?:false|true|undefined|null)?|void\s*\(\s*0\s*\)|console\.(?:log|warn|info|debug|trace)\s*\([\s\S]*\)|[A-Za-z_$][\w$]*\.(?:preventDefault|stopPropagation|stopImmediatePropagation)\s*\(\s*\))$/.test(
      stmt
    )
  );
};

interface HtmlTreeElement {
  tag: string;
  start: number;
  end: number;
  attributes: ParsedHtmlAttribute[];
  children: HtmlTreeElement[];
  textSegments: Array<{ text: string; start: number; end: number }>;
}

const findRawTagClose = (
  source: string,
  fromOffset: number,
  tagName: string
): number => {
  const pattern = new RegExp(`</${tagName}\\s*>`, 'i');
  const slice = source.slice(fromOffset);
  const match = pattern.exec(slice);
  if (!match) {
    return source.length;
  }
  return fromOffset + match.index + match[0].length;
};

const parseHtmlTree = (
  source: string,
  warnings: string[]
): HtmlTreeElement[] => {
  const roots: HtmlTreeElement[] = [];
  const stack: HtmlTreeElement[] = [];
  const len = source.length;
  let cursor = 0;

  const pushText = (rawStart: number, rawEnd: number): void => {
    const parent = stack[stack.length - 1];
    if (!parent) return;
    const range = trimmedRange(source, rawStart, rawEnd);
    if (!range) return;
    const cleaned = normalizeWhitespace(
      decodeHtmlEntities(source.slice(range.start, range.end))
    );
    if (cleaned) {
      parent.textSegments.push({
        text: cleaned,
        start: range.start,
        end: range.end,
      });
    }
  };

  while (cursor < len) {
    const lt = source.indexOf('<', cursor);
    if (lt === -1) {
      pushText(cursor, len);
      break;
    }

    if (lt > cursor) {
      pushText(cursor, lt);
      cursor = lt;
    }

    if (source.startsWith('<!--', cursor)) {
      const commentEnd = source.indexOf('-->', cursor + 4);
      cursor = commentEnd === -1 ? len : commentEnd + 3;
      continue;
    }

    if (source.startsWith('<!', cursor) || source.startsWith('<?', cursor)) {
      const declEnd = source.indexOf('>', cursor + 2);
      cursor = declEnd === -1 ? len : declEnd + 1;
      continue;
    }

    if (source.startsWith('</', cursor)) {
      let endTagCursor = cursor + 2;
      while (
        endTagCursor < len &&
        isWhitespace(source.charCodeAt(endTagCursor))
      ) {
        endTagCursor += 1;
      }
      const closeNameStart = endTagCursor;
      while (endTagCursor < len && isTagNameChar(source[endTagCursor]!)) {
        endTagCursor += 1;
      }
      const closeName = source
        .slice(closeNameStart, endTagCursor)
        .toLowerCase();
      const gt = source.indexOf('>', endTagCursor);
      const closeEnd = gt === -1 ? len : gt + 1;

      let matchIdx = -1;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]!.tag === closeName) {
          matchIdx = i;
          break;
        }
      }

      if (matchIdx >= 0) {
        for (let i = stack.length - 1; i > matchIdx; i -= 1) {
          stack[i]!.end = cursor;
        }
        const matched = stack[matchIdx]!;
        matched.end = closeEnd;
        stack.length = matchIdx;
      } else if (closeName) {
        warnings.push(`Ignored unmatched closing HTML tag </${closeName}>.`);
      }

      cursor = closeEnd;
      continue;
    }

    const openTag = parseHtmlOpeningTag(source, cursor);
    if (!openTag) {
      pushText(cursor, cursor + 1);
      cursor += 1;
      continue;
    }

    if (RAW_TEXT_TAGS.has(openTag.tagName) && !openTag.selfClosing) {
      cursor = findRawTagClose(source, openTag.tagEnd, openTag.tagName);
      continue;
    }

    if (SKIPPED_NON_UI_TAGS.has(openTag.tagName)) {
      cursor = openTag.tagEnd;
      continue;
    }

    const element: HtmlTreeElement = {
      tag: openTag.tagName,
      start: openTag.tagStart,
      end: openTag.tagEnd,
      attributes: openTag.attributes,
      children: [],
      textSegments: [],
    };

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(element);
    } else {
      roots.push(element);
    }

    cursor = openTag.tagEnd;
    if (!openTag.selfClosing && !VOID_HTML_TAGS.has(openTag.tagName)) {
      stack.push(element);
    }
  }

  for (const unclosed of stack) {
    unclosed.end = len;
  }

  return roots;
};

const selectRenderRoots = (
  parsedRoots: readonly HtmlTreeElement[]
): HtmlTreeElement[] => {
  const htmlEl = parsedRoots.find((el) => el.tag === 'html');
  if (htmlEl) {
    const bodyEl = htmlEl.children.find((el) => el.tag === 'body');
    if (bodyEl) {
      return [bodyEl];
    }
    return htmlEl.children.filter((el) => el.tag !== 'head');
  }

  const topBody = parsedRoots.find((el) => el.tag === 'body');
  if (topBody) {
    return [topBody];
  }

  return parsedRoots.filter((el) => el.tag !== 'head');
};

/**
 * Deterministically lifts standalone HTML documents or HTML fragments into a
 * PirDocument node graph with exact UTF-16 SourceSpans, Tailwind classification,
 * inline style/event extraction, and semantic role inference.
 */
export const liftHtmlToPir = (source: string): HtmlLiftResult => {
  const lineIndex = new SourceLineIndex(source);
  const warnings: string[] = [];
  const parsedRoots = parseHtmlTree(source, warnings);
  const effectiveRoots = selectRenderRoots(parsedRoots);

  const nodes: Record<string, PirNode> = {};
  const rootIds: string[] = [];
  let nextId = 1;
  const allocId = (): string => `pir_${nextId++}`;

  const liftElement = (
    el: HtmlTreeElement,
    parentId: string | null,
    isRoot: boolean
  ): string => {
    const id = allocId();
    const span = lineIndex.spanOf(el.start, el.end);
    const props: Record<string, string | number | boolean> = {};
    const dynamicProps: string[] = [];
    const events: PirEventInfo[] = [];
    let className: string | undefined;
    let classNameSpan: SourceSpan | undefined;
    let style: Record<string, string | number> | undefined;

    for (const attr of el.attributes) {
      if (attr.name === 'class') {
        className = attr.value;
        if (attr.valueStart !== undefined && attr.valueEnd !== undefined) {
          classNameSpan = lineIndex.spanOf(attr.valueStart, attr.valueEnd);
        }
        continue;
      }

      if (attr.name === 'style') {
        style = parseInlineCssStyle(attr.value);
        continue;
      }

      if (/^on[a-z]+$/.test(attr.name)) {
        events.push({
          name: attr.name,
          isSuspectedNoop: isSuspectedNoopInlineHandler(attr.value),
          preview: truncatePreview(attr.value, 80),
        });
        continue;
      }

      if (isUnsafeObjectKey(attr.name)) {
        continue;
      }

      if (!attr.hasValue) {
        props[attr.name] = true;
      } else {
        props[attr.name] = attr.value;
      }
    }

    const children: string[] = [];
    for (const child of el.children) {
      if (child.tag === 'head' || SKIPPED_NON_UI_TAGS.has(child.tag)) {
        continue;
      }
      children.push(liftElement(child, id, false));
    }

    const combinedText =
      el.textSegments.length > 0
        ? el.textSegments.map((seg) => seg.text).join(' ')
        : undefined;
    const singleTextSpan =
      el.textSegments.length === 1
        ? lineIndex.spanOf(el.textSegments[0]!.start, el.textSegments[0]!.end)
        : undefined;

    const role = inferSemanticRole({
      kind: 'element',
      tag: el.tag,
      className,
      props,
      text: combinedText,
      isRoot,
      hasInteractiveHandler: events.length > 0,
    });

    const accessibleName =
      typeof props['aria-label'] === 'string' && props['aria-label'].trim()
        ? props['aria-label'].trim()
        : el.tag === 'img' && typeof props.alt === 'string' && props.alt.trim()
          ? props.alt.trim()
          : undefined;

    const pirNode: PirElementNode = {
      id,
      kind: 'element',
      parentId,
      children,
      span,
      role,
      tag: el.tag,
      props,
      dynamicProps,
      events,
    };

    if (accessibleName !== undefined) {
      pirNode.accessibleName = accessibleName;
    }
    if (combinedText !== undefined) {
      pirNode.text = combinedText;
    }
    if (singleTextSpan !== undefined) {
      pirNode.textSpan = singleTextSpan;
    }
    if (className !== undefined) {
      pirNode.className = className;
      pirNode.tailwind = parseTailwindClasses(className);
    }
    if (classNameSpan !== undefined) {
      pirNode.classNameSpan = classNameSpan;
    }
    if (style !== undefined) {
      pirNode.style = style;
    }

    nodes[id] = pirNode;
    return id;
  };

  for (const rootEl of effectiveRoots) {
    rootIds.push(liftElement(rootEl, null, true));
  }

  if (rootIds.length === 0) {
    warnings.push('No renderable HTML elements found in source.');
  }

  return {
    rootIds,
    nodes,
    warnings,
  };
};
