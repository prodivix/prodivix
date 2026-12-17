import type { DomRectBox } from '@prodivix/code-pir';
import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import type {
  EditLocalityReport,
  EditLocalityViolation,
  EvalSeverity,
  MarkedElement,
  OverlapPair,
  SpatialDiffStatus,
  SpatialElementDiff,
} from './types.js';

const POSITION_TOLERANCE_PX = 2;
const SIZE_TOLERANCE_PX = 2;

const EDIT_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'onto',
  'make',
  'change',
  'update',
  'edit',
  'modify',
  'set',
  'turn',
  'please',
  'text',
  'copy',
  'label',
  'only',
  'just',
  'add',
  'remove',
  'replace',
  'new',
  'more',
  'less',
  'very',
  'some',
  'page',
  'site',
  'website',
]);

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalizeLabel(el: MarkedElement): string {
  const source = el.accessibleName || el.text || el.role || el.tag;
  const compact = source.replace(/\s+/gu, ' ').trim();
  if (!compact) return `<${el.tag}>`;
  return compact.length > 64 ? `${compact.slice(0, 61)}...` : compact;
}

function normalizedIdentityText(el: MarkedElement): string {
  return (el.accessibleName || el.text || '')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

function boxCenterDistance(a: DomRectBox, b: DomRectBox): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

function boxIntersectionArea(a: DomRectBox, b: DomRectBox): number {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= left || bottom <= top) return 0;
  return (right - left) * (bottom - top);
}

function boxContains(outer: DomRectBox, inner: DomRectBox): boolean {
  const pad = 4;
  return (
    inner.x >= outer.x - pad &&
    inner.y >= outer.y - pad &&
    inner.x + inner.width <= outer.x + outer.width + pad &&
    inner.y + inner.height <= outer.y + outer.height + pad
  );
}

/**
 * Matches marked elements across BEFORE and AFTER snapshots and computes
 * deterministic geometric deltas (`dx`, `dy`, `dw`, `dh`, `shiftMagnitude`).
 */
export function computeSpatialDiff(
  beforeElements: readonly MarkedElement[],
  afterElements: readonly MarkedElement[]
): SpatialElementDiff[] {
  const matchedAfter = new Set<number>();
  const matchedBefore = new Set<number>();
  const pairs: Array<{ before: MarkedElement; after: MarkedElement }> = [];

  // Pass 1: exact unique pirNodeId match.
  const beforeByPir = new Map<string, number[]>();
  beforeElements.forEach((el, index) => {
    if (!el.pirNodeId) return;
    const list = beforeByPir.get(el.pirNodeId) ?? [];
    list.push(index);
    beforeByPir.set(el.pirNodeId, list);
  });

  const afterByPir = new Map<string, number[]>();
  afterElements.forEach((el, index) => {
    if (!el.pirNodeId) return;
    const list = afterByPir.get(el.pirNodeId) ?? [];
    list.push(index);
    afterByPir.set(el.pirNodeId, list);
  });

  for (const [pirId, bIndices] of beforeByPir.entries()) {
    const aIndices = afterByPir.get(pirId);
    if (!aIndices || bIndices.length !== 1 || aIndices.length !== 1) continue;
    const bIdx = bIndices[0]!;
    const aIdx = aIndices[0]!;
    matchedBefore.add(bIdx);
    matchedAfter.add(aIdx);
    pairs.push({ before: beforeElements[bIdx]!, after: afterElements[aIdx]! });
  }

  // Pass 2: exact ID selector (#foo) match.
  for (let bIdx = 0; bIdx < beforeElements.length; bIdx += 1) {
    if (matchedBefore.has(bIdx)) continue;
    const bEl = beforeElements[bIdx]!;
    if (!bEl.selector.startsWith('#')) continue;
    const aIdx = afterElements.findIndex(
      (aEl, idx) => !matchedAfter.has(idx) && aEl.selector === bEl.selector
    );
    if (aIdx >= 0) {
      matchedBefore.add(bIdx);
      matchedAfter.add(aIdx);
      pairs.push({ before: bEl, after: afterElements[aIdx]! });
    }
  }

  // Pass 3: same tag + role + normalized non-empty text (nearest distance tie-breaker).
  for (let bIdx = 0; bIdx < beforeElements.length; bIdx += 1) {
    if (matchedBefore.has(bIdx)) continue;
    const bEl = beforeElements[bIdx]!;
    const bText = normalizedIdentityText(bEl);
    if (!bText) continue;

    let bestIdx = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let aIdx = 0; aIdx < afterElements.length; aIdx += 1) {
      if (matchedAfter.has(aIdx)) continue;
      const aEl = afterElements[aIdx]!;
      if (aEl.tag !== bEl.tag || aEl.role !== bEl.role) continue;
      if (normalizedIdentityText(aEl) !== bText) continue;
      const dist = boxCenterDistance(bEl.bbox, aEl.bbox);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = aIdx;
      }
    }
    if (bestIdx >= 0) {
      matchedBefore.add(bIdx);
      matchedAfter.add(bestIdx);
      pairs.push({ before: bEl, after: afterElements[bestIdx]! });
    }
  }

  // Pass 4: same tag + role + selector or close spatial proximity (catches elements
  // whose text was edited by the prompt, e.g., hero CTA button renamed).
  for (let bIdx = 0; bIdx < beforeElements.length; bIdx += 1) {
    if (matchedBefore.has(bIdx)) continue;
    const bEl = beforeElements[bIdx]!;
    let bestIdx = -1;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let aIdx = 0; aIdx < afterElements.length; aIdx += 1) {
      if (matchedAfter.has(aIdx)) continue;
      const aEl = afterElements[aIdx]!;
      if (aEl.tag !== bEl.tag || aEl.role !== bEl.role) continue;
      const dist = boxCenterDistance(bEl.bbox, aEl.bbox);
      const sameSelector = aEl.selector === bEl.selector;
      if (!sameSelector && dist > 180) continue;
      const score = sameSelector ? dist * 0.25 : dist;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = aIdx;
      }
    }

    if (bestIdx >= 0) {
      matchedBefore.add(bIdx);
      matchedAfter.add(bestIdx);
      pairs.push({ before: bEl, after: afterElements[bestIdx]! });
    }
  }

  const diffs: SpatialElementDiff[] = [];

  for (const { before, after } of pairs) {
    const dx = round1(after.bbox.x - before.bbox.x);
    const dy = round1(after.bbox.y - before.bbox.y);
    const dw = round1(after.bbox.width - before.bbox.width);
    const dh = round1(after.bbox.height - before.bbox.height);
    const shiftMagnitude = round1(Math.hypot(dx, dy));

    let status: SpatialDiffStatus = 'unchanged';
    if (
      Math.abs(dx) > POSITION_TOLERANCE_PX ||
      Math.abs(dy) > POSITION_TOLERANCE_PX
    ) {
      status = 'moved';
    } else if (
      Math.abs(dw) > SIZE_TOLERANCE_PX ||
      Math.abs(dh) > SIZE_TOLERANCE_PX
    ) {
      status = 'resized';
    }

    const pirNodeId = after.pirNodeId ?? before.pirNodeId;
    const key =
      pirNodeId ??
      `${after.tag}:${after.role}:${after.markId}:${before.markId}`;

    diffs.push({
      key,
      beforeMarkId: before.markId,
      afterMarkId: after.markId,
      ...(pirNodeId ? { pirNodeId } : {}),
      label: normalizeLabel(after),
      status,
      beforeBox: before.bbox,
      afterBox: after.bbox,
      dx,
      dy,
      dw,
      dh,
      shiftMagnitude,
    });
  }

  beforeElements.forEach((before, index) => {
    if (matchedBefore.has(index)) return;
    diffs.push({
      key: before.pirNodeId ?? `removed:${before.markId}`,
      beforeMarkId: before.markId,
      ...(before.pirNodeId ? { pirNodeId: before.pirNodeId } : {}),
      label: normalizeLabel(before),
      status: 'removed',
      beforeBox: before.bbox,
      dx: 0,
      dy: 0,
      dw: round1(-before.bbox.width),
      dh: round1(-before.bbox.height),
      shiftMagnitude: 0,
    });
  });

  afterElements.forEach((after, index) => {
    if (matchedAfter.has(index)) return;
    diffs.push({
      key: after.pirNodeId ?? `added:${after.markId}`,
      afterMarkId: after.markId,
      ...(after.pirNodeId ? { pirNodeId: after.pirNodeId } : {}),
      label: normalizeLabel(after),
      status: 'added',
      afterBox: after.bbox,
      dx: 0,
      dy: 0,
      dw: round1(after.bbox.width),
      dh: round1(after.bbox.height),
      shiftMagnitude: 0,
    });
  });

  diffs.sort((left, right) => {
    if (right.shiftMagnitude !== left.shiftMagnitude) {
      return right.shiftMagnitude - left.shiftMagnitude;
    }
    return compareUnicodeCodePoints(left.key, right.key);
  });

  return diffs;
}

/**
 * Detects genuine unintended visual overlaps between visible peer elements
 * (skipping normal container-to-descendant containment).
 */
export function detectOverlaps(
  elements: readonly MarkedElement[]
): OverlapPair[] {
  // Check leaf-like visual items (interactive controls, headings, media) to avoid
  // false positives on nested structural containers (<header> containing <nav>).
  const peers = elements.filter(
    (el) =>
      el.visible &&
      el.bbox.width >= 6 &&
      el.bbox.height >= 6 &&
      (el.kind === 'interactive' ||
        el.kind === 'media' ||
        el.role === 'heading')
  );

  const overlaps: OverlapPair[] = [];
  for (let i = 0; i < peers.length; i += 1) {
    const first = peers[i]!;
    for (let j = i + 1; j < peers.length; j += 1) {
      const second = peers[j]!;
      // Skip strict containment (e.g. an image inside a link card).
      if (
        boxContains(first.bbox, second.bbox) ||
        boxContains(second.bbox, first.bbox)
      ) {
        continue;
      }

      const left = Math.max(first.bbox.x, second.bbox.x);
      const right = Math.min(
        first.bbox.x + first.bbox.width,
        second.bbox.x + second.bbox.width
      );
      const top = Math.max(first.bbox.y, second.bbox.y);
      const bottom = Math.min(
        first.bbox.y + first.bbox.height,
        second.bbox.y + second.bbox.height
      );

      const interW = right - left;
      const interH = bottom - top;
      if (interW < 6 || interH < 6) continue;

      const intersectionArea = boxIntersectionArea(first.bbox, second.bbox);
      const minArea = Math.min(
        first.bbox.width * first.bbox.height,
        second.bbox.width * second.bbox.height
      );
      if (minArea <= 0) continue;

      const overlapRatio = Number((intersectionArea / minArea).toFixed(3));
      if (overlapRatio >= 0.15) {
        overlaps.push({
          firstMarkId: first.markId,
          secondMarkId: second.markId,
          firstLabel: normalizeLabel(first),
          secondLabel: normalizeLabel(second),
          ...(first.pirNodeId ? { firstPirNodeId: first.pirNodeId } : {}),
          ...(second.pirNodeId ? { secondPirNodeId: second.pirNodeId } : {}),
          overlapRatio,
          intersectionArea: Math.round(intersectionArea),
        });
      }
    }
  }

  return overlaps;
}

function tokenizePromptKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((token) => token.length >= 3 && !EDIT_STOP_WORDS.has(token));
}

function isDiffTargetedByEdit(
  diff: SpatialElementDiff,
  editPrompt: string,
  afterElementsByMarkId: ReadonlyMap<string, MarkedElement>
): boolean {
  const promptLower = editPrompt.toLowerCase();
  const keywords = tokenizePromptKeywords(editPrompt);
  const el = diff.afterMarkId
    ? afterElementsByMarkId.get(diff.afterMarkId)
    : undefined;

  const haystack = [
    diff.label,
    diff.key,
    el?.tag ?? '',
    el?.role ?? '',
    el?.selector ?? '',
  ]
    .join(' ')
    .toLowerCase();

  // Check semantic landmark targets explicitly mentioned in editPrompt.
  const landmarkHints: Array<[RegExp, RegExp]> = [
    [/\b(nav|navbar|navigation|menu)\b/u, /\b(nav|navigation)\b/u],
    [/\b(header|topbar|top bar)\b/u, /\b(header|banner)\b/u],
    [/\b(footer)\b/u, /\b(footer|contentinfo)\b/u],
    [/\b(hero|headline|heading|title)\b/u, /\b(h1|h2|heading|hero)\b/u],
    [/\b(button|cta|action)\b/u, /\b(button|cta|link)\b/u],
    [/\b(form|input|email|subscribe)\b/u, /\b(form|input|textbox)\b/u],
    [/\b(sidebar|aside)\b/u, /\b(aside|complementary)\b/u],
  ];

  for (const [promptPattern, elementPattern] of landmarkHints) {
    if (promptPattern.test(promptLower) && elementPattern.test(haystack)) {
      return true;
    }
  }

  // Check direct keyword overlap between editPrompt and element label/selector.
  for (const keyword of keywords) {
    if (haystack.includes(keyword)) {
      return true;
    }
  }

  return false;
}

function isLandmarkShift(
  diff: SpatialElementDiff,
  afterElementsByMarkId: ReadonlyMap<string, MarkedElement>
): boolean {
  const el = diff.afterMarkId
    ? afterElementsByMarkId.get(diff.afterMarkId)
    : undefined;
  const tag = el?.tag ?? '';
  const role = el?.role ?? '';
  return (
    tag === 'header' ||
    tag === 'nav' ||
    tag === 'footer' ||
    role === 'banner' ||
    role === 'navigation' ||
    role === 'contentinfo'
  );
}

/**
 * Deterministic edit-locality evaluator: detects unintended geometric drift
 * outside the scope of `editPrompt` when no VLM judge is active (and provides
 * baseline evidence when a VLM judge is present).
 */
export function evaluateEditLocalityHeuristic(
  diffs: readonly SpatialElementDiff[],
  editPrompt: string,
  afterElements: readonly MarkedElement[]
): EditLocalityReport {
  const afterByMarkId = new Map<string, MarkedElement>();
  for (const el of afterElements) {
    afterByMarkId.set(el.markId, el);
  }

  const violations: EditLocalityViolation[] = [];
  let penalty = 0;

  for (const diff of diffs) {
    if (diff.status === 'unchanged') continue;
    const targeted = isDiffTargetedByEdit(diff, editPrompt, afterByMarkId);
    if (targeted) continue;

    const landmark = isLandmarkShift(diff, afterByMarkId);

    if (diff.status === 'moved') {
      const significantShift =
        diff.shiftMagnitude > 16 ||
        (landmark && (Math.abs(diff.dx) > 8 || Math.abs(diff.dy) > 8));
      if (!significantShift) continue;

      let severity: EvalSeverity = 'moderate';
      if (
        diff.shiftMagnitude >= 80 ||
        (landmark && diff.shiftMagnitude >= 24)
      ) {
        severity = 'critical';
        penalty += 25;
      } else if (diff.shiftMagnitude >= 36 || landmark) {
        severity = 'serious';
        penalty += 15;
      } else {
        penalty += 8;
      }

      violations.push({
        ...(diff.afterMarkId ? { markId: diff.afterMarkId } : {}),
        ...(diff.pirNodeId ? { pirNodeId: diff.pirNodeId } : {}),
        label: diff.label,
        expectedByEdit: false,
        severity,
        reason: `Unintended position shift of (${diff.dx >= 0 ? '+' : ''}${diff.dx}px, ${diff.dy >= 0 ? '+' : ''}${diff.dy}px) outside edit request "${editPrompt}".`,
        dx: diff.dx,
        dy: diff.dy,
      });
    } else if (diff.status === 'removed') {
      const severity: EvalSeverity = landmark ? 'critical' : 'serious';
      penalty += landmark ? 25 : 14;
      violations.push({
        ...(diff.beforeMarkId ? { markId: diff.beforeMarkId } : {}),
        ...(diff.pirNodeId ? { pirNodeId: diff.pirNodeId } : {}),
        label: diff.label,
        expectedByEdit: false,
        severity,
        reason: `Element was removed unexpectedly during edit "${editPrompt}".`,
        dx: 0,
        dy: 0,
      });
    } else if (
      diff.status === 'resized' &&
      (Math.abs(diff.dw) > 24 || Math.abs(diff.dh) > 24)
    ) {
      const severity: EvalSeverity = landmark ? 'serious' : 'moderate';
      penalty += landmark ? 14 : 7;
      violations.push({
        ...(diff.afterMarkId ? { markId: diff.afterMarkId } : {}),
        ...(diff.pirNodeId ? { pirNodeId: diff.pirNodeId } : {}),
        label: diff.label,
        expectedByEdit: false,
        severity,
        reason: `Unintended resize of (${diff.dw >= 0 ? '+' : ''}${diff.dw}px, ${diff.dh >= 0 ? '+' : ''}${diff.dh}px) outside edit request "${editPrompt}".`,
        dx: diff.dx,
        dy: diff.dy,
      });
    }
  }

  return {
    editPrompt,
    editLocalityScore: Math.max(0, Math.min(100, Math.round(100 - penalty))),
    diffs: [...diffs],
    violations,
  };
}
