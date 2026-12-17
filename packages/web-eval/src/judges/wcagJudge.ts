import type {
  LlmClient,
  LlmContentPart,
  LlmMessage,
  LlmUsage,
} from '@prodivix/ai';
import type {
  AxeViolation,
  KeyboardAuditReport,
  MarkedElement,
  WcagReport,
  WcagSemanticFinding,
} from '../types.js';
import {
  buildPngImagePart,
  clampScore,
  formatMarkedElementsTable,
  isRecord,
  normalizeSeverity,
  readString,
} from './shared.js';

function scoreWcagReport(input: {
  axeViolations: readonly AxeViolation[];
  keyboardAudit: KeyboardAuditReport;
  semanticFindings: readonly WcagSemanticFinding[];
}): { score: number; level: 'pass' | 'warn' | 'fail' } {
  let penalty = 0;

  for (const violation of input.axeViolations) {
    const extraNodes = Math.max(0, violation.nodes.length - 1);
    switch (violation.impact) {
      case 'critical':
        penalty += 18 + Math.min(12, extraNodes * 3);
        break;
      case 'serious':
        penalty += 12 + Math.min(8, extraNodes * 2);
        break;
      case 'moderate':
        penalty += 6 + Math.min(6, extraNodes * 1.5);
        break;
      case 'minor':
        penalty += 3 + Math.min(3, extraNodes);
        break;
    }
  }

  if (input.keyboardAudit.trapped) {
    penalty += 25;
  }
  if (
    input.keyboardAudit.tabStepsTested > 0 &&
    input.keyboardAudit.focusVisibleRatio < 0.9
  ) {
    penalty += Math.round((1 - input.keyboardAudit.focusVisibleRatio) * 20);
  }
  penalty += Math.min(15, input.keyboardAudit.skippedHeadingLevels.length * 5);
  penalty += Math.min(
    15,
    input.keyboardAudit.undersizedTouchTargets.length * 3
  );

  let semanticPenalty = 0;
  for (const finding of input.semanticFindings) {
    switch (finding.severity) {
      case 'critical':
        semanticPenalty += 12;
        break;
      case 'serious':
        semanticPenalty += 8;
        break;
      case 'moderate':
        semanticPenalty += 4;
        break;
      case 'minor':
        semanticPenalty += 2;
        break;
    }
  }
  penalty += Math.min(30, semanticPenalty);

  const score = clampScore(100 - penalty);
  const hasCriticalAxe = input.axeViolations.some(
    (v) => v.impact === 'critical'
  );
  const hasSeriousAxe = input.axeViolations.some((v) => v.impact === 'serious');

  let level: 'pass' | 'warn' | 'fail' = 'pass';
  if (score < 60 || input.keyboardAudit.trapped || hasCriticalAxe) {
    level = 'fail';
  } else if (score < 85 || hasSeriousAxe) {
    level = 'warn';
  }

  return { score, level };
}

type RawLlmWcagPayload = {
  semanticFindings: Array<{
    severity?: string;
    markId?: string;
    criterion?: string;
    summary?: string;
    suggestion?: string;
  }>;
};

function validateLlmWcagPayload(value: unknown): value is RawLlmWcagPayload {
  return isRecord(value) && Array.isArray(value.semanticFindings);
}

export type JudgeWcagInput = {
  axeViolations: readonly AxeViolation[];
  keyboardAudit: KeyboardAuditReport;
  deterministicSemanticFindings: readonly WcagSemanticFinding[];
  markedElements: readonly MarkedElement[];
  desktopCleanBase64?: string;
  desktopSomBase64?: string;
  llmClient?: LlmClient;
};

/**
 * Produces the unified WCAG 2.1/2.2 report combining deterministic axe-core,
 * real keyboard focus traversal, and optional VLM semantic accessibility review.
 */
export async function judgeWcag(
  input: JudgeWcagInput
): Promise<{ report: WcagReport; usage?: LlmUsage }> {
  const mergedSemantic: WcagSemanticFinding[] = [
    ...input.deterministicSemanticFindings,
  ];
  let usage: LlmUsage | undefined;

  if (input.llmClient && input.markedElements.length > 0) {
    const markToPir = new Map<string, string>();
    for (const el of input.markedElements) {
      if (el.pirNodeId) {
        markToPir.set(el.markId, el.pirNodeId);
      }
    }

    const userParts: LlmContentPart[] = [
      {
        type: 'text',
        text: [
          'Review the webpage screenshot(s) and marked element table for WCAG 2.1/2.2 AA semantic accessibility issues that automated rules often miss:',
          '1. Unhelpful/generic alt text or informative visuals missing descriptions (WCAG 1.1.1)',
          '2. Vague link/button text ("Click here", "Learn more") unclear out of context (WCAG 2.4.4)',
          '3. Visual-vs-DOM reading order mismatch (WCAG 1.3.2)',
          '4. Text contrast over background gradients, photos, or translucent overlays (WCAG 1.4.3)',
          '5. Color-only state indicators without text/icon cue (WCAG 1.4.1)',
          '',
          `Existing automated axe violations (${input.axeViolations.length}): ${input.axeViolations.map((v) => v.id).join(', ') || 'none'}`,
          `Keyboard audit: ${input.keyboardAudit.tabStepsTested} tab steps, focusVisibleRatio=${input.keyboardAudit.focusVisibleRatio}, trapped=${input.keyboardAudit.trapped}, skippedHeadings=${input.keyboardAudit.skippedHeadingLevels.join('; ') || 'none'}`,
          '',
          'Marked elements:',
          formatMarkedElementsTable(input.markedElements, 60),
          '',
          'Return STRICT JSON (only report real visual/semantic issues; return empty array if clean):',
          '{ "semanticFindings": [{ "severity": "critical" | "serious" | "moderate" | "minor", "markId": "M1", "criterion": "WCAG 1.4.3 Contrast (Minimum)", "summary": "...", "suggestion": "..." }] }',
        ].join('\n'),
      },
    ];

    if (input.desktopCleanBase64) {
      userParts.push(buildPngImagePart(input.desktopCleanBase64));
    }
    if (input.desktopSomBase64) {
      userParts.push(buildPngImagePart(input.desktopSomBase64));
    }

    const messages: LlmMessage[] = [
      {
        role: 'system',
        content:
          'You are a WCAG 2.2 AA accessibility specialist auditing rendered websites from screenshots and element metadata. Return only valid JSON without fabricating issues.',
      },
      { role: 'user', content: userParts },
    ];

    try {
      const { data, response } =
        await input.llmClient.completeJson<RawLlmWcagPayload>({
          messages,
          temperature: 0.1,
          validate: validateLlmWcagPayload,
        });
      usage = response.usage;

      const existingKeys = new Set(
        mergedSemantic.map(
          (f) => `${f.markId ?? ''}:${f.criterion.toLowerCase()}`
        )
      );

      for (const raw of data.semanticFindings) {
        if (!isRecord(raw)) continue;
        const summary = readString(raw, 'summary');
        const criterion = readString(raw, 'criterion') ?? 'WCAG 2.1 AA';
        if (!summary) continue;
        const markId = readString(raw, 'markId');
        const dedupeKey = `${markId ?? ''}:${criterion.toLowerCase()}`;
        if (existingKeys.has(dedupeKey)) continue;
        existingKeys.add(dedupeKey);
        const pirNodeId = markId ? markToPir.get(markId) : undefined;
        mergedSemantic.push({
          severity: normalizeSeverity(raw.severity, 'moderate'),
          ...(markId ? { markId } : {}),
          ...(pirNodeId ? { pirNodeId } : {}),
          criterion,
          summary,
          suggestion:
            readString(raw, 'suggestion') ??
            'Resolve this accessibility issue to satisfy WCAG 2.2 AA.',
        });
      }
    } catch {
      // Fall back gracefully to deterministic axe + keyboard + semantic findings.
    }
  }

  const { score, level } = scoreWcagReport({
    axeViolations: input.axeViolations,
    keyboardAudit: input.keyboardAudit,
    semanticFindings: mergedSemantic,
  });

  return {
    report: {
      score,
      level,
      axeViolations: [...input.axeViolations],
      keyboardAudit: input.keyboardAudit,
      semanticFindings: mergedSemantic,
    },
    ...(usage ? { usage } : {}),
  };
}
