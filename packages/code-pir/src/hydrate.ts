import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import { normalizeWhitespace } from './span.js';
import type {
  DomElementSnapshot,
  PirDocument,
  PirElementNode,
  PirNode,
} from './types.js';

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const cloneNode = (node: PirNode): PirNode => {
  const base = {
    id: node.id,
    parentId: node.parentId,
    children: [...node.children],
    span: { ...node.span },
    role: node.role,
    ...(node.bbox ? { bbox: { ...node.bbox } } : {}),
    ...(node.visible !== undefined ? { visible: node.visible } : {}),
    ...(node.accessibleName !== undefined
      ? { accessibleName: node.accessibleName }
      : {}),
  };

  if (node.kind === 'code-island') {
    return {
      ...base,
      kind: 'code-island',
      islandKind: node.islandKind,
      expressionPreview: node.expressionPreview,
    };
  }

  if (node.kind === 'component') {
    return {
      ...base,
      kind: 'component',
      componentName: node.componentName,
      ...(node.className !== undefined ? { className: node.className } : {}),
      ...(node.classNameSpan
        ? { classNameSpan: { ...node.classNameSpan } }
        : {}),
      props: { ...node.props },
      dynamicProps: [...node.dynamicProps],
      events: node.events.map((evt) => ({ ...evt })),
    };
  }

  return {
    ...base,
    kind: 'element',
    tag: node.tag,
    ...(node.text !== undefined ? { text: node.text } : {}),
    ...(node.textSpan ? { textSpan: { ...node.textSpan } } : {}),
    ...(node.className !== undefined ? { className: node.className } : {}),
    ...(node.classNameSpan ? { classNameSpan: { ...node.classNameSpan } } : {}),
    ...(node.tailwind
      ? {
          tailwind: {
            layout: [...node.tailwind.layout],
            spacing: [...node.tailwind.spacing],
            sizing: [...node.tailwind.sizing],
            typography: [...node.tailwind.typography],
            colors: [...node.tailwind.colors],
            effects: [...node.tailwind.effects],
            other: [...node.tailwind.other],
          },
        }
      : {}),
    ...(node.style ? { style: { ...node.style } } : {}),
    props: { ...node.props },
    dynamicProps: [...node.dynamicProps],
    events: node.events.map((evt) => ({ ...evt })),
  };
};

const classTokenSet = (className: string | undefined): Set<string> => {
  const tokens = new Set<string>();
  if (!className) return tokens;
  for (const part of className.trim().split(/\s+/)) {
    if (part) tokens.add(part);
  }
  return tokens;
};

const classJaccard = (
  left: ReadonlySet<string>,
  right: ReadonlySet<string>
): number => {
  if (left.size === 0 || right.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) {
      intersection += 1;
    }
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
};

const attachDomSnapshot = (
  target: PirNode,
  domNode: DomElementSnapshot
): void => {
  target.bbox = {
    x: domNode.bbox.x,
    y: domNode.bbox.y,
    width: domNode.bbox.width,
    height: domNode.bbox.height,
  };
  target.visible = domNode.visible;
  if (
    domNode.accessibleName !== undefined &&
    domNode.accessibleName.trim().length > 0
  ) {
    target.accessibleName = domNode.accessibleName.trim();
  }
};

const scoreHeuristicMatch = (
  pirNode: PirElementNode,
  pirOrderIndex: number,
  domNode: DomElementSnapshot,
  domOrderIndex: number
): number => {
  if (pirNode.tag.toLowerCase() !== domNode.tag.toLowerCase()) {
    return -Infinity;
  }

  let score = 0;

  const pirIdAttr =
    typeof pirNode.props.id === 'string' ? pirNode.props.id.trim() : '';
  const domIdAttr = (domNode.idAttr ?? '').trim();
  if (pirIdAttr && domIdAttr) {
    if (pirIdAttr === domIdAttr) {
      score += 100;
    } else {
      return -Infinity;
    }
  }

  const pirText = normalizeWhitespace(pirNode.text ?? '').toLowerCase();
  const domText = normalizeWhitespace(domNode.text ?? '').toLowerCase();
  if (pirText && domText) {
    if (pirText === domText) {
      score += 60;
    } else if (
      pirText.length >= 3 &&
      domText.length >= 3 &&
      (pirText.includes(domText) || domText.includes(pirText))
    ) {
      score += 30;
    } else {
      score -= 40;
    }
  }

  const pirClasses = classTokenSet(pirNode.className);
  const domClasses = classTokenSet(domNode.className);
  if (pirClasses.size > 0 && domClasses.size > 0) {
    score += 40 * classJaccard(pirClasses, domClasses);
  }

  const pirAccessible = (pirNode.accessibleName ?? '').trim().toLowerCase();
  const domAccessible = (domNode.accessibleName ?? '').trim().toLowerCase();
  if (pirAccessible && domAccessible && pirAccessible === domAccessible) {
    score += 25;
  }

  const pirAriaRole =
    typeof pirNode.props.role === 'string'
      ? pirNode.props.role.trim().toLowerCase()
      : '';
  const domRole = (domNode.role ?? '').trim().toLowerCase();
  if (pirAriaRole && domRole && pirAriaRole === domRole) {
    score += 15;
  }

  // Natural document-order proximity tie-breaker for identical tags.
  score += 5 / (1 + Math.abs(pirOrderIndex - domOrderIndex));

  return score;
};

/**
 * Hydrates a lifted PirDocument with live DOM bounding boxes, visibility, and
 * computed accessible names without mutating the input document.
 *
 * Matches primarily by exact `pirId` (`data-pir-id`) and falls back to
 * deterministic heuristic matching by tag, id, normalized text, class overlap,
 * accessible name, and document order.
 */
export const hydratePirWithDom = (
  doc: PirDocument,
  domNodes: readonly DomElementSnapshot[]
): PirDocument => {
  const clonedNodes: Record<string, PirNode> = {};
  for (const [id, node] of Object.entries(doc.nodes)) {
    clonedNodes[id] = cloneNode(node);
  }

  const matchedPirIds = new Set<string>();
  const matchedDomIndices = new Set<number>();

  // Phase 1: exact `pirId` match.
  for (let i = 0; i < domNodes.length; i += 1) {
    const domNode = domNodes[i]!;
    const pirId = domNode.pirId;
    if (!pirId || matchedPirIds.has(pirId) || !hasOwn(clonedNodes, pirId)) {
      continue;
    }
    const target = clonedNodes[pirId];
    if (!target) continue;
    attachDomSnapshot(target, domNode);
    matchedPirIds.add(pirId);
    matchedDomIndices.add(i);
  }

  // Phase 2: fallback heuristic matching for unmatched element nodes.
  const unmatchedElements: PirElementNode[] = [];
  for (const node of Object.values(clonedNodes)) {
    if (node.kind === 'element' && !matchedPirIds.has(node.id)) {
      unmatchedElements.push(node);
    }
  }
  unmatchedElements.sort((a, b) => {
    if (a.span.start !== b.span.start) {
      return a.span.start - b.span.start;
    }
    return compareUnicodeCodePoints(a.id, b.id);
  });

  for (let pirIdx = 0; pirIdx < unmatchedElements.length; pirIdx += 1) {
    const pirNode = unmatchedElements[pirIdx]!;
    let bestDomIndex = -1;
    let bestScore = 0;

    for (let domIdx = 0; domIdx < domNodes.length; domIdx += 1) {
      if (matchedDomIndices.has(domIdx)) {
        continue;
      }
      const domNode = domNodes[domIdx]!;
      const score = scoreHeuristicMatch(pirNode, pirIdx, domNode, domIdx);
      if (score > bestScore) {
        bestScore = score;
        bestDomIndex = domIdx;
      }
    }

    if (bestDomIndex >= 0) {
      attachDomSnapshot(pirNode, domNodes[bestDomIndex]!);
      matchedPirIds.add(pirNode.id);
      matchedDomIndices.add(bestDomIndex);
    }
  }

  return {
    ...doc,
    rootIds: [...doc.rootIds],
    nodes: clonedNodes,
    stats: { ...doc.stats },
    warnings: [...doc.warnings],
  };
};
