import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import { truncatePreview } from './span.js';
import type { PirDocument, PirNode, SerializePirOptions } from './types.js';

const PRIORITY_PROP_KEYS: readonly string[] = [
  'href',
  'type',
  'src',
  'alt',
  'aria-label',
  'placeholder',
  'id',
  'name',
  'role',
  'disabled',
  'target',
];

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const formatPropSnippet = (
  props: Record<string, string | number | boolean>
): string[] => {
  const parts: string[] = [];
  const seen = new Set<string>();

  const emitKey = (key: string): void => {
    if (!hasOwn(props, key) || seen.has(key)) return;
    seen.add(key);
    const val = props[key];
    if (val === undefined) return;
    if (typeof val === 'boolean') {
      if (val) parts.push(key);
      return;
    }
    if (typeof val === 'number') {
      parts.push(`${key}=${val}`);
      return;
    }
    parts.push(`${key}="${truncatePreview(val, 40)}"`);
  };

  for (const key of PRIORITY_PROP_KEYS) {
    emitKey(key);
  }

  // Include up to 2 extra deterministic props if space allows.
  const extras = Object.keys(props)
    .filter((key) => !seen.has(key) && key !== 'data-pir-id')
    .sort(compareUnicodeCodePoints)
    .slice(0, 2);

  for (const key of extras) {
    emitKey(key);
  }

  return parts;
};

const formatNodeLine = (node: PirNode, depth: number): string => {
  const indent = '  '.repeat(depth);
  const tokens: string[] = [`${indent}[${node.id}]`];

  if (node.kind === 'code-island') {
    if (node.islandKind === 'fragment') {
      tokens.push('<>');
    } else {
      tokens.push(
        `{${node.islandKind}: ${truncatePreview(node.expressionPreview, 56)}}`
      );
    }
  } else if (node.kind === 'component') {
    const roleTag = node.role !== 'generic' ? ` role=${node.role}` : '';
    tokens.push(`<${node.componentName}${roleTag}>`);
  } else {
    const roleTag =
      node.role !== 'generic' && node.role !== node.tag.toLowerCase()
        ? ` role=${node.role}`
        : '';
    tokens.push(`<${node.tag}${roleTag}>`);
  }

  if (node.kind !== 'code-island') {
    if (node.events.length > 0) {
      const eventNames = node.events.map((evt) => evt.name).join(',');
      const hasNoop = node.events.some((evt) => evt.isSuspectedNoop);
      tokens.push(`events=${eventNames}`);
      if (hasNoop) {
        tokens.push('[NOOP]');
      }
    }

    const propParts = formatPropSnippet(node.props);
    if (propParts.length > 0) {
      tokens.push(propParts.join(' '));
    }

    if (node.className) {
      tokens.push(`class="${truncatePreview(node.className, 72)}"`);
    }

    if (node.kind === 'element' && node.text) {
      tokens.push(`"${truncatePreview(node.text, 72)}"`);
    }
  }

  if (node.bbox) {
    const x = Math.round(node.bbox.x);
    const y = Math.round(node.bbox.y);
    const w = Math.round(node.bbox.width);
    const h = Math.round(node.bbox.height);
    tokens.push(`(${x},${y} ${w}x${h})`);
    if (node.visible === false) {
      tokens.push('[hidden]');
    }
  }

  tokens.push(`[L${node.span.startLine}-${node.span.endLine}]`);

  return tokens.join(' ');
};

/**
 * Serializes a PirDocument into a compact, indented semantic outline suited
 * for LLM/VLM evaluation and surgical repair prompts.
 */
export const serializePirForLlm = (
  doc: PirDocument,
  options?: SerializePirOptions
): string => {
  const maxNodes = options?.maxNodes ?? 200;
  const headerMeta: string[] = [doc.framework];
  if (doc.componentName) {
    headerMeta.push(`component=${doc.componentName}`);
  }
  headerMeta.push(`nodes=${doc.stats.totalNodes}`);
  headerMeta.push(`interactive=${doc.stats.interactiveCount}`);
  if (doc.stats.suspectedNoopHandlerCount > 0) {
    headerMeta.push(`noops=${doc.stats.suspectedNoopHandlerCount}`);
  }

  const lines: string[] = [
    `# PIR ${doc.sourcePath} (${headerMeta.join(', ')})`,
  ];

  let emitted = 0;
  let truncated = false;

  const walk = (nodeId: string, depth: number): void => {
    if (emitted >= maxNodes) {
      truncated = true;
      return;
    }
    if (!hasOwn(doc.nodes, nodeId)) {
      return;
    }
    const node = doc.nodes[nodeId]!;
    lines.push(formatNodeLine(node, depth));
    emitted += 1;

    for (const childId of node.children) {
      if (emitted >= maxNodes) {
        truncated = true;
        return;
      }
      walk(childId, depth + 1);
    }
  };

  for (const rootId of doc.rootIds) {
    walk(rootId, 0);
  }

  if (truncated) {
    const omitted = Math.max(0, doc.stats.totalNodes - emitted);
    lines.push(`... (truncated, ${omitted} more nodes omitted)`);
  }

  return lines.join('\n');
};
