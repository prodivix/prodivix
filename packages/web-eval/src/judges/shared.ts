import type { LlmContentPart, LlmUsage } from '@prodivix/ai';
import { isPlainObject } from '@prodivix/shared/safety';
import type {
  EvalSeverity,
  MarkedElement,
  SpatialElementDiff,
} from '../types.js';

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function normalizeSeverity(
  value: unknown,
  fallback: EvalSeverity = 'moderate'
): EvalSeverity {
  if (
    value === 'critical' ||
    value === 'serious' ||
    value === 'moderate' ||
    value === 'minor'
  ) {
    return value;
  }
  return fallback;
}

export function severityRank(severity: EvalSeverity): number {
  switch (severity) {
    case 'critical':
      return 0;
    case 'serious':
      return 1;
    case 'moderate':
      return 2;
    case 'minor':
      return 3;
  }
}

export function elementLabel(el: MarkedElement): string {
  const raw = el.accessibleName || el.text || el.role || el.tag;
  const compact = raw.replace(/\s+/gu, ' ').trim();
  if (!compact) return `<${el.tag}>`;
  return compact.length > 72 ? `${compact.slice(0, 69)}...` : compact;
}

export function buildPngImagePart(base64: string): LlmContentPart {
  return {
    type: 'image',
    mimeType: 'image/png',
    base64,
  };
}

export function mergeLlmUsage(
  usages: ReadonlyArray<LlmUsage | undefined>
): LlmUsage | undefined {
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let hasAny = false;

  for (const usage of usages) {
    if (!usage) continue;
    hasAny = true;
    inputTokens += usage.inputTokens;
    outputTokens += usage.outputTokens;
    totalTokens += usage.totalTokens;
  }

  return hasAny ? { inputTokens, outputTokens, totalTokens } : undefined;
}

export function formatMarkedElementsTable(
  elements: readonly MarkedElement[],
  maxItems = 80
): string {
  const lines: string[] = [];
  const slice = elements.slice(0, maxItems);
  for (const el of slice) {
    const label = elementLabel(el).replaceAll('|', '/');
    const areaPct = `${(el.areaRatio * 100).toFixed(1)}%`;
    const box = `(${el.bbox.x},${el.bbox.y} ${el.bbox.width}x${el.bbox.height})`;
    const pirTag = el.pirNodeId ? ` pir=${el.pirNodeId}` : '';
    const hrefTag =
      el.href !== undefined ? ` href="${el.href.slice(0, 40)}"` : '';
    const copyTag = el.copyRole
      ? ` copyRole=${el.copyRole}${el.associatedHeading ? ` heading="${el.associatedHeading.slice(0, 40).replaceAll('|', '/')}"` : ''}`
      : '';

    const stateParts: string[] = [];
    if (el.ariaState) {
      if (el.ariaState.expanded !== undefined) {
        stateParts.push(`expanded=${el.ariaState.expanded}`);
      }
      if (el.ariaState.selected !== undefined) {
        stateParts.push(`selected=${el.ariaState.selected}`);
      }
      if (el.ariaState.checked !== undefined) {
        stateParts.push(`checked=${el.ariaState.checked}`);
      }
      if (el.ariaState.pressed !== undefined) {
        stateParts.push(`pressed=${el.ariaState.pressed}`);
      }
      if (el.ariaState.disabled) {
        stateParts.push('disabled');
      }
      if (el.ariaState.valuePreview !== undefined) {
        stateParts.push(
          `value="${el.ariaState.valuePreview.replaceAll('|', '/')}"`
        );
      }
    }
    const stateTag =
      stateParts.length > 0 ? ` state[${stateParts.join(', ')}]` : '';

    let probeTag = '';
    if (el.interactiveProbe?.tested) {
      probeTag = el.interactiveProbe.effectObserved
        ? ' [WORKS]'
        : ` [DEAD: ${el.interactiveProbe.detail.slice(0, 60)}]`;
    }
    lines.push(
      `${el.markId} | <${el.tag}> kind=${el.kind} role=${el.role}${copyTag}${pirTag}${hrefTag}${stateTag} | ${box} area=${areaPct} | "${label}"${probeTag}`
    );
  }
  if (elements.length > slice.length) {
    lines.push(
      `... (${elements.length - slice.length} additional elements omitted)`
    );
  }
  return lines.join('\n');
}

export function formatSpatialDiffsTable(
  diffs: readonly SpatialElementDiff[],
  maxItems = 60
): string {
  const changed = diffs.filter((d) => d.status !== 'unchanged');
  const unchangedCount = diffs.length - changed.length;
  const lines: string[] = [];
  for (const diff of changed.slice(0, maxItems)) {
    const id = diff.afterMarkId ?? diff.beforeMarkId ?? diff.key;
    const pir = diff.pirNodeId ? ` pir=${diff.pirNodeId}` : '';
    const label = diff.label.replaceAll('|', '/');
    lines.push(
      `${id}${pir} | "${label}" | status=${diff.status} | dx=${diff.dx} dy=${diff.dy} dw=${diff.dw} dh=${diff.dh} | shift=${diff.shiftMagnitude}px`
    );
  }
  if (unchangedCount > 0) {
    lines.push(
      `(${unchangedCount} matched element(s) remained unchanged within ±2px)`
    );
  }
  return lines.join('\n');
}

export function readString(
  obj: Record<string, unknown>,
  key: string
): string | undefined {
  const val = obj[key];
  return typeof val === 'string' && val.trim().length > 0
    ? val.trim()
    : undefined;
}

export function readBoolean(
  obj: Record<string, unknown>,
  key: string
): boolean | undefined {
  const val = obj[key];
  return typeof val === 'boolean' ? val : undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value);
}
