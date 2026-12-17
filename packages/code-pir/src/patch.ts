import ts from 'typescript';
import { isUnsafeObjectKey } from '@prodivix/shared/safety';
import { maskAstroNonMarkup } from './liftAstro.js';
import { parseHtmlOpeningTag } from './liftHtml.js';
import type {
  PirComponentNode,
  PirDocument,
  PirElementNode,
  PirSourcePatch,
} from './types.js';

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
  order: number;
}

interface ParsedTsxView {
  sourceFile: ts.SourceFile;
  offsetDelta: number;
}

const VALID_ATTR_NAME_PATTERN = /^[A-Za-z_:][A-Za-z0-9_.:-]*$/;

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const escapeHtmlText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeHtmlAttr = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const formatTsxStringAttrValue = (value: string): string => {
  if (!value.includes('"') && !value.includes('\n') && !value.includes('\r')) {
    return `"${value}"`;
  }
  return `{${JSON.stringify(value)}}`;
};

const formatTsxTextContent = (
  value: string,
  wasJsxExpression: boolean
): string => {
  const needsExpression =
    wasJsxExpression || /[{}<>]/.test(value) || /^\s|\s$/.test(value);
  if (needsExpression) {
    return `{${JSON.stringify(value)}}`;
  }
  return value;
};

const findExactTsxAstNode = (
  sourceFile: ts.SourceFile,
  start: number,
  end: number
): ts.Node | null => {
  let matched: ts.Node | null = null;

  const visit = (node: ts.Node): void => {
    if (matched) return;
    const nodeStart = node.getStart(sourceFile);
    const nodeEnd = node.getEnd();
    if (start < nodeStart || end > nodeEnd) {
      return;
    }
    if (
      nodeStart === start &&
      nodeEnd === end &&
      (ts.isJsxElement(node) ||
        ts.isJsxSelfClosingElement(node) ||
        ts.isJsxFragment(node) ||
        ts.isJsxExpression(node) ||
        ts.isConditionalExpression(node) ||
        ts.isBinaryExpression(node) ||
        ts.isCallExpression(node))
    ) {
      matched = node;
      return;
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);
  return matched;
};

const expandDeleteSpanToLine = (
  source: string,
  start: number,
  end: number
): { start: number; end: number } => {
  let lineStart = start;
  while (
    lineStart > 0 &&
    (source[lineStart - 1] === ' ' || source[lineStart - 1] === '\t')
  ) {
    lineStart -= 1;
  }
  const atStartOfLine =
    lineStart === 0 ||
    source[lineStart - 1] === '\n' ||
    source[lineStart - 1] === '\r';

  let lineEnd = end;
  while (
    lineEnd < source.length &&
    (source[lineEnd] === ' ' || source[lineEnd] === '\t')
  ) {
    lineEnd += 1;
  }
  let hasTrailingNewline = false;
  if (source[lineEnd] === '\r' && source[lineEnd + 1] === '\n') {
    lineEnd += 2;
    hasTrailingNewline = true;
  } else if (source[lineEnd] === '\n') {
    lineEnd += 1;
    hasTrailingNewline = true;
  }
  const atEndOfFile = lineEnd === source.length;

  if (atStartOfLine && (hasTrailingNewline || atEndOfFile)) {
    return { start: lineStart, end: lineEnd };
  }
  return { start, end };
};

const needsNullReplacementOnDelete = (astNode: ts.Node): boolean => {
  if (ts.isJsxExpression(astNode)) {
    return false;
  }
  let parent = astNode.parent;
  while (parent && ts.isParenthesizedExpression(parent)) {
    parent = parent.parent;
  }
  if (!parent) {
    return false;
  }
  return !(ts.isJsxElement(parent) || ts.isJsxFragment(parent));
};

const expandAttributeRemovalStart = (
  source: string,
  attrStart: number
): number => {
  if (
    attrStart > 0 &&
    (source[attrStart - 1] === ' ' || source[attrStart - 1] === '\t')
  ) {
    return attrStart - 1;
  }
  return attrStart;
};

const buildUpdatePropEditForTsx = (
  source: string,
  parsed: ParsedTsxView,
  node: PirElementNode | PirComponentNode,
  attrName: string,
  value: string | boolean | null,
  order: number
): TextEdit | null => {
  const { sourceFile, offsetDelta } = parsed;
  const astNode = findExactTsxAstNode(
    sourceFile,
    node.span.start + offsetDelta,
    node.span.end + offsetDelta
  );
  if (
    !astNode ||
    !(ts.isJsxElement(astNode) || ts.isJsxSelfClosingElement(astNode))
  ) {
    throw new Error(
      `Unable to locate JSX opening tag for node "${node.id}" when updating prop "${attrName}".`
    );
  }

  const opening = ts.isJsxElement(astNode) ? astNode.openingElement : astNode;
  let existingAttr: ts.JsxAttribute | undefined;
  for (const prop of opening.attributes.properties) {
    if (ts.isJsxAttribute(prop) && prop.name.getText(sourceFile) === attrName) {
      existingAttr = prop;
      break;
    }
  }

  if (value === null) {
    if (!existingAttr) {
      return null;
    }
    return {
      start: expandAttributeRemovalStart(
        source,
        existingAttr.getStart(sourceFile) - offsetDelta
      ),
      end: existingAttr.getEnd() - offsetDelta,
      replacement: '',
      order,
    };
  }

  const formattedAttr =
    value === true
      ? attrName
      : value === false
        ? `${attrName}={false}`
        : `${attrName}=${formatTsxStringAttrValue(value)}`;

  if (existingAttr) {
    return {
      start: existingAttr.getStart(sourceFile) - offsetDelta,
      end: existingAttr.getEnd() - offsetDelta,
      replacement: formattedAttr,
      order,
    };
  }

  const closeTokenLength = ts.isJsxSelfClosingElement(opening) ? 2 : 1;
  const openingStart = opening.getStart(sourceFile) - offsetDelta;
  let insertOffset = opening.getEnd() - offsetDelta - closeTokenLength;
  while (insertOffset > openingStart && source[insertOffset - 1] === ' ') {
    insertOffset -= 1;
  }
  return {
    start: insertOffset,
    end: insertOffset,
    replacement: ` ${formattedAttr}`,
    order,
  };
};

const buildUpdatePropEditForHtml = (
  source: string,
  node: PirElementNode,
  attrName: string,
  value: string | boolean | null,
  order: number
): TextEdit | null => {
  const openTag = parseHtmlOpeningTag(source, node.span.start);
  if (!openTag) {
    throw new Error(
      `Unable to locate HTML opening tag for node "${node.id}" when updating attribute "${attrName}".`
    );
  }

  const targetLower = attrName.toLowerCase();
  const existingAttr = openTag.attributes.find(
    (attr) => attr.name === targetLower
  );

  if (value === null || value === false) {
    if (!existingAttr) {
      return null;
    }
    return {
      start: expandAttributeRemovalStart(source, existingAttr.attrStart),
      end: existingAttr.attrEnd,
      replacement: '',
      order,
    };
  }

  const formattedAttr =
    value === true ? attrName : `${attrName}="${escapeHtmlAttr(value)}"`;

  if (existingAttr) {
    return {
      start: existingAttr.attrStart,
      end: existingAttr.attrEnd,
      replacement: formattedAttr,
      order,
    };
  }

  const closeTokenLength = openTag.selfClosing ? 2 : 1;
  let insertOffset = openTag.tagEnd - closeTokenLength;
  while (insertOffset > openTag.tagStart && source[insertOffset - 1] === ' ') {
    insertOffset -= 1;
  }

  return {
    start: insertOffset,
    end: insertOffset,
    replacement: ` ${formattedAttr}`,
    order,
  };
};

const buildEditForPatch = (
  source: string,
  doc: PirDocument,
  patch: PirSourcePatch,
  order: number,
  getTsxSourceFile: () => ParsedTsxView
): TextEdit | null => {
  if (!hasOwn(doc.nodes, patch.nodeId)) {
    throw new Error(`PIR node "${patch.nodeId}" not found in document.`);
  }
  const node = doc.nodes[patch.nodeId]!;

  if (patch.kind === 'delete-node') {
    if (doc.framework === 'react-tsx' || doc.framework === 'astro') {
      const { sourceFile, offsetDelta } = getTsxSourceFile();
      const astNode = findExactTsxAstNode(
        sourceFile,
        node.span.start + offsetDelta,
        node.span.end + offsetDelta
      );
      if (astNode && needsNullReplacementOnDelete(astNode)) {
        return {
          start: node.span.start,
          end: node.span.end,
          replacement: 'null',
          order,
        };
      }
    }
    const range = expandDeleteSpanToLine(
      source,
      node.span.start,
      node.span.end
    );
    return {
      start: range.start,
      end: range.end,
      replacement: '',
      order,
    };
  }

  if (patch.kind === 'update-text') {
    if (node.kind !== 'element') {
      throw new Error(
        `Cannot apply update-text to non-element node "${node.id}" (kind=${node.kind}).`
      );
    }

    if (node.textSpan) {
      if (doc.framework === 'html') {
        return {
          start: node.textSpan.start,
          end: node.textSpan.end,
          replacement: escapeHtmlText(patch.text),
          order,
        };
      }
      const existingSlice = source.slice(
        node.textSpan.start,
        node.textSpan.end
      );
      const wasJsxExpression = existingSlice.startsWith('{');
      return {
        start: node.textSpan.start,
        end: node.textSpan.end,
        replacement: formatTsxTextContent(patch.text, wasJsxExpression),
        order,
      };
    }

    if (node.children.length > 0) {
      throw new Error(
        `Node "${node.id}" has child nodes and no single textSpan; patch a child node directly.`
      );
    }

    if (doc.framework === 'html') {
      const openTag = parseHtmlOpeningTag(source, node.span.start);
      if (!openTag) {
        throw new Error(
          `Unable to locate HTML opening tag for node "${node.id}".`
        );
      }
      const escaped = escapeHtmlText(patch.text);
      if (openTag.selfClosing) {
        return {
          start: openTag.tagEnd - 2,
          end: openTag.tagEnd,
          replacement: `>${escaped}</${openTag.rawTagName}>`,
          order,
        };
      }
      const closeStart = source.lastIndexOf('</', node.span.end);
      if (closeStart < openTag.tagEnd) {
        throw new Error(
          `Unable to locate closing tag for HTML node "${node.id}".`
        );
      }
      return {
        start: openTag.tagEnd,
        end: closeStart,
        replacement: escaped,
        order,
      };
    }

    const { sourceFile: sf, offsetDelta } = getTsxSourceFile();
    const astNode = findExactTsxAstNode(
      sf,
      node.span.start + offsetDelta,
      node.span.end + offsetDelta
    );
    if (!astNode) {
      throw new Error(`Unable to locate JSX node "${node.id}".`);
    }
    const formatted = formatTsxTextContent(patch.text, false);
    if (ts.isJsxSelfClosingElement(astNode)) {
      const end = astNode.getEnd() - offsetDelta;
      return {
        start: end - 2,
        end,
        replacement: `>${formatted}</${node.tag}>`,
        order,
      };
    }
    if (ts.isJsxElement(astNode)) {
      return {
        start: astNode.openingElement.getEnd() - offsetDelta,
        end: astNode.closingElement.getStart(sf) - offsetDelta,
        replacement: formatted,
        order,
      };
    }
    throw new Error(
      `Unsupported JSX AST target for update-text on "${node.id}".`
    );
  }

  if (patch.kind === 'update-className') {
    if (node.kind === 'code-island') {
      throw new Error(
        `Cannot apply update-className to code-island node "${node.id}".`
      );
    }

    if (node.classNameSpan) {
      const replacement =
        doc.framework === 'html'
          ? `"${escapeHtmlAttr(patch.className)}"`
          : formatTsxStringAttrValue(patch.className);
      return {
        start: node.classNameSpan.start,
        end: node.classNameSpan.end,
        replacement,
        order,
      };
    }

    const targetAttr = doc.framework === 'react-tsx' ? 'className' : 'class';
    if (doc.framework === 'html') {
      if (node.kind !== 'element') {
        throw new Error(
          `Expected HTML element node for update-className on "${node.id}".`
        );
      }
      return buildUpdatePropEditForHtml(
        source,
        node,
        targetAttr,
        patch.className,
        order
      );
    }
    return buildUpdatePropEditForTsx(
      source,
      getTsxSourceFile(),
      node,
      targetAttr,
      patch.className,
      order
    );
  }

  // patch.kind === 'update-prop'
  if (node.kind === 'code-island') {
    throw new Error(
      `Cannot apply update-prop to code-island node "${node.id}".`
    );
  }
  if (
    isUnsafeObjectKey(patch.name) ||
    !VALID_ATTR_NAME_PATTERN.test(patch.name)
  ) {
    throw new Error(`Invalid attribute/prop name "${patch.name}".`);
  }

  const normalizedAttr =
    (doc.framework === 'html' || doc.framework === 'astro') &&
    patch.name === 'className'
      ? 'class'
      : doc.framework === 'react-tsx' && patch.name === 'class'
        ? 'className'
        : patch.name;

  if (doc.framework === 'html') {
    if (node.kind !== 'element') {
      throw new Error(
        `Expected HTML element node for update-prop on "${node.id}".`
      );
    }
    return buildUpdatePropEditForHtml(
      source,
      node,
      normalizedAttr,
      patch.value,
      order
    );
  }
  return buildUpdatePropEditForTsx(
    source,
    getTsxSourceFile(),
    node,
    normalizedAttr,
    patch.value,
    order
  );
};

const collectDescendants = (
  doc: PirDocument,
  rootId: string,
  out: Set<string>
): void => {
  const stack: string[] = [];
  const root = hasOwn(doc.nodes, rootId) ? doc.nodes[rootId] : undefined;
  if (!root) return;
  for (const childId of root.children) {
    stack.push(childId);
  }
  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (out.has(currentId)) continue;
    out.add(currentId);
    const current = hasOwn(doc.nodes, currentId)
      ? doc.nodes[currentId]
      : undefined;
    if (!current) continue;
    for (const childId of current.children) {
      stack.push(childId);
    }
  }
};

const coalesceAndApplyEdits = (
  source: string,
  rawEdits: readonly TextEdit[]
): string => {
  if (rawEdits.length === 0) {
    return source;
  }

  const byKey = new Map<string, TextEdit>();
  for (const edit of rawEdits) {
    const key = `${edit.start}:${edit.end}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...edit });
    } else if (edit.start === edit.end) {
      // Combine multiple zero-width insertions at the same opening-tag offset.
      existing.replacement += edit.replacement;
      existing.order = edit.order;
    } else {
      // Exact same span targeted twice: later patch wins.
      byKey.set(key, { ...edit });
    }
  }

  const edits = [...byKey.values()].sort((a, b) => {
    if (b.start !== a.start) return b.start - a.start;
    if (b.end !== a.end) return b.end - a.end;
    return b.order - a.order;
  });

  // Verify non-overlapping spans after coalescing.
  for (let i = 1; i < edits.length; i += 1) {
    const later = edits[i - 1]!;
    const earlier = edits[i]!;
    if (earlier.end > later.start) {
      throw new Error(
        `Conflicting overlapping source edits at [${earlier.start}, ${earlier.end}) and [${later.start}, ${later.end}).`
      );
    }
  }

  let output = source;
  for (const edit of edits) {
    output =
      output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  }
  return output;
};

/**
 * Applies a batch of surgical span-based PIR patches to `source` in a single
 * reverse-offset pass, preserving surrounding imports, hooks, comments, and
 * formatting. Patches targeting descendants of deleted nodes are skipped.
 */
export const applyPirPatchesToSource = (
  source: string,
  doc: PirDocument,
  patches: readonly PirSourcePatch[]
): string => {
  if (patches.length === 0) {
    return source;
  }

  const deletedIds = new Set<string>();
  const deletedDescendants = new Set<string>();
  for (const patch of patches) {
    if (patch.kind === 'delete-node') {
      deletedIds.add(patch.nodeId);
    }
  }
  for (const id of deletedIds) {
    collectDescendants(doc, id, deletedDescendants);
  }

  let cachedTsxView: ParsedTsxView | null = null;
  const getTsxSourceFile = (): ParsedTsxView => {
    if (!cachedTsxView) {
      const isAstro = doc.framework === 'astro';
      const parseSource = isAstro
        ? `<>${maskAstroNonMarkup(source)}</>`
        : source;
      cachedTsxView = {
        sourceFile: ts.createSourceFile(
          doc.sourcePath,
          parseSource,
          ts.ScriptTarget.Latest,
          true,
          ts.ScriptKind.TSX
        ),
        offsetDelta: isAstro ? 2 : 0,
      };
    }
    return cachedTsxView;
  };

  const edits: TextEdit[] = [];
  const emittedDeletes = new Set<string>();

  for (let i = 0; i < patches.length; i += 1) {
    const patch = patches[i]!;
    if (deletedDescendants.has(patch.nodeId)) {
      continue;
    }
    if (patch.kind === 'delete-node') {
      if (emittedDeletes.has(patch.nodeId)) {
        continue;
      }
      emittedDeletes.add(patch.nodeId);
    }
    const edit = buildEditForPatch(source, doc, patch, i, getTsxSourceFile);
    if (edit) {
      edits.push(edit);
    }
  }

  return coalesceAndApplyEdits(source, edits);
};

/**
 * Applies a single surgical span-based PIR patch to `source`.
 */
export const applyPirPatchToSource = (
  source: string,
  doc: PirDocument,
  patch: PirSourcePatch
): string => applyPirPatchesToSource(source, doc, [patch]);
