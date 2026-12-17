import type {
  LlmClient,
  LlmContentPart,
  LlmMessage,
  LlmUsage,
} from '@prodivix/ai';
import { formatRubricPackForPrompt } from '../rubricPack.js';
import { evaluateEditLocalityHeuristic } from '../spatialDiff.js';
import type {
  EditLocalityReport,
  EditLocalityViolation,
  EvalRubricPack,
  EvalSeverity,
  InteractionJump,
  LayoutExpectationReport,
  MarkedElement,
  SpatialElementDiff,
  StaticLayoutViolation,
  StaticLayoutViolationKind,
  ViewportProbeSnapshot,
} from '../types.js';
import {
  buildPngImagePart,
  clampScore,
  elementLabel,
  formatMarkedElementsTable,
  formatSpatialDiffsTable,
  isRecord,
  mergeLlmUsage,
  normalizeSeverity,
  readBoolean,
  readString,
} from './shared.js';

function isStaticViolationKind(
  value: unknown
): value is StaticLayoutViolationKind {
  return (
    value === 'hierarchy' ||
    value === 'responsive' ||
    value === 'alignment' ||
    value === 'interaction-jump' ||
    value === 'convention'
  );
}

/**
 * Builds deterministic static layout violations from browser geometry facts:
 * horizontal overflow, peer element overlaps, interaction jumps, visual
 * hierarchy placement, navbar wrapping, and desktop-to-mobile CTA burying.
 */
export function buildStaticLayoutViolationsHeuristic(input: {
  viewportSnapshots: readonly ViewportProbeSnapshot[];
  interactionJumps: readonly InteractionJump[];
}): StaticLayoutViolation[] {
  const violations: StaticLayoutViolation[] = [];

  for (const snap of input.viewportSnapshots) {
    if (snap.overflow.hasHorizontalOverflow) {
      violations.push({
        viewport: snap.viewport.name,
        kind: 'responsive',
        severity: snap.overflow.overflowPx >= 32 ? 'serious' : 'moderate',
        summary: `Horizontal overflow of ${snap.overflow.overflowPx}px detected on ${snap.viewport.name} (${snap.viewport.width}x${snap.viewport.height}).`,
        suggestion:
          'Constrain wide containers with max-width: 100%, responsive wrapping, or flexible grid tracks to eliminate horizontal scrolling.',
      });
    }

    for (const overlap of snap.overlaps.slice(0, 6)) {
      violations.push({
        viewport: snap.viewport.name,
        markId: overlap.firstMarkId,
        ...(overlap.firstPirNodeId
          ? { pirNodeId: overlap.firstPirNodeId }
          : {}),
        kind: 'alignment',
        severity: overlap.overlapRatio >= 0.4 ? 'serious' : 'moderate',
        summary: `Elements "${overlap.firstLabel}" (${overlap.firstMarkId}) and "${overlap.secondLabel}" (${overlap.secondMarkId}) overlap visually (${Math.round(overlap.overlapRatio * 100)}% overlap) on ${snap.viewport.name}.`,
        suggestion:
          'Fix positioning, spacing, or flex/grid track sizing so peer controls and headings do not collide.',
      });
    }

    // Visual hierarchy: check primary h1 placement on desktop/primary viewport.
    if (snap.viewport.width >= 1024) {
      const h1 = snap.markedElements.find((el) => el.tag === 'h1');
      if (h1 && h1.bbox.y > snap.viewport.height * 0.85) {
        violations.push({
          viewport: snap.viewport.name,
          markId: h1.markId,
          ...(h1.pirNodeId ? { pirNodeId: h1.pirNodeId } : {}),
          kind: 'hierarchy',
          severity: 'moderate',
          summary: `Primary heading "${elementLabel(h1)}" (${h1.markId}) starts below the desktop fold (y=${h1.bbox.y}px).`,
          suggestion:
            'Keep the primary heading visible above the fold on desktop viewports.',
        });
      }

      const nav = snap.markedElements.find(
        (el) => el.tag === 'nav' || el.role === 'navigation'
      );
      if (nav && nav.bbox.height > 160 && nav.bbox.y < 200) {
        violations.push({
          viewport: snap.viewport.name,
          markId: nav.markId,
          ...(nav.pirNodeId ? { pirNodeId: nav.pirNodeId } : {}),
          kind: 'convention',
          severity: 'moderate',
          summary: `Top navigation bar (${nav.markId}) is unusually tall (${nav.bbox.height}px), likely wrapping or overcrowded.`,
          suggestion:
            'Keep primary header navigation concise and single-row on desktop.',
        });
      }
    }
  }

  // Interaction jump violations.
  const primaryName = input.viewportSnapshots[0]?.viewport.name ?? 'desktop';
  const primaryMarkMap = new Map<string, MarkedElement>();
  for (const el of input.viewportSnapshots[0]?.markedElements ?? []) {
    primaryMarkMap.set(el.markId, el);
  }
  for (const jump of input.interactionJumps) {
    const triggerEl = primaryMarkMap.get(jump.triggerMarkId);
    violations.push({
      viewport: primaryName,
      markId: jump.triggerMarkId,
      ...(triggerEl?.pirNodeId ? { pirNodeId: triggerEl.pirNodeId } : {}),
      kind: 'interaction-jump',
      severity: jump.maxShiftPx >= 32 ? 'serious' : 'moderate',
      summary: `Clicking "${jump.triggerLabel}" (${jump.triggerMarkId}) caused ${jump.affectedCount} peer element(s) to jump up to ${jump.maxShiftPx}px.`,
      suggestion:
        'Reserve stable layout dimensions or use non-shifting overlays so interacting with controls does not jolt surrounding UI.',
    });
  }

  // Responsive continuity: detect if the primary desktop CTA gets buried far down on mobile.
  const desktopSnap = input.viewportSnapshots.find(
    (s) => s.viewport.name === 'desktop' || s.viewport.width >= 1024
  );
  const mobileSnap = input.viewportSnapshots.find(
    (s) => s.viewport.name === 'mobile' || s.viewport.width <= 480
  );
  if (desktopSnap && mobileSnap) {
    const desktopPrimaryCta = desktopSnap.markedElements.find(
      (el) =>
        el.kind === 'interactive' &&
        (el.tag === 'button' || el.role === 'button') &&
        el.bbox.y >= 60 &&
        el.bbox.y < desktopSnap.viewport.height
    );
    if (desktopPrimaryCta) {
      const mobileMatch = mobileSnap.markedElements.find(
        (el) =>
          (desktopPrimaryCta.pirNodeId &&
            el.pirNodeId === desktopPrimaryCta.pirNodeId) ||
          (el.tag === desktopPrimaryCta.tag &&
            el.accessibleName.toLowerCase() ===
              desktopPrimaryCta.accessibleName.toLowerCase() &&
            el.accessibleName.length > 0)
      );
      if (
        mobileMatch &&
        mobileMatch.bbox.y > mobileSnap.viewport.height * 2.5
      ) {
        violations.push({
          viewport: mobileSnap.viewport.name,
          markId: mobileMatch.markId,
          ...(mobileMatch.pirNodeId
            ? { pirNodeId: mobileMatch.pirNodeId }
            : {}),
          kind: 'responsive',
          severity: 'moderate',
          summary: `Primary action "${elementLabel(mobileMatch)}" is above the fold on desktop (y=${desktopPrimaryCta.bbox.y}px) but buried far down on mobile (y=${mobileMatch.bbox.y}px).`,
          suggestion:
            'Adjust mobile column/stacking order so the primary action remains accessible near the top on narrow viewports.',
        });
      }
    }
  }

  return violations;
}

function computeStaticLayoutScore(input: {
  viewportSnapshots: readonly ViewportProbeSnapshot[];
  overlapCount: number;
  interactionJumps: readonly InteractionJump[];
  staticViolations: readonly StaticLayoutViolation[];
}): number {
  let penalty = 0;

  for (const snap of input.viewportSnapshots) {
    if (snap.overflow.hasHorizontalOverflow) {
      penalty += snap.overflow.overflowPx >= 32 ? 18 : 10;
    }
  }

  penalty += Math.min(24, input.overlapCount * 8);
  penalty += Math.min(20, input.interactionJumps.length * 10);

  let nonDuplicateStaticPenalty = 0;
  for (const violation of input.staticViolations) {
    if (
      violation.kind === 'interaction-jump' ||
      (violation.kind === 'responsive' &&
        violation.summary.startsWith('Horizontal overflow')) ||
      (violation.kind === 'alignment' &&
        violation.summary.includes('overlap visually'))
    ) {
      continue;
    }
    switch (violation.severity) {
      case 'critical':
        nonDuplicateStaticPenalty += 18;
        break;
      case 'serious':
        nonDuplicateStaticPenalty += 12;
        break;
      case 'moderate':
        nonDuplicateStaticPenalty += 6;
        break;
      case 'minor':
        nonDuplicateStaticPenalty += 3;
        break;
    }
  }
  penalty += Math.min(35, nonDuplicateStaticPenalty);

  return clampScore(100 - penalty);
}

function computeEditLocalityScoreFromViolations(
  violations: readonly EditLocalityViolation[]
): number {
  let penalty = 0;
  for (const v of violations) {
    if (v.expectedByEdit) continue;
    switch (v.severity) {
      case 'critical':
        penalty += 25;
        break;
      case 'serious':
        penalty += 15;
        break;
      case 'moderate':
        penalty += 8;
        break;
      case 'minor':
        penalty += 4;
        break;
    }
  }
  return clampScore(100 - penalty);
}

type RawLlmStaticLayoutPayload = {
  staticViolations: Array<{
    viewport?: string;
    markId?: string;
    kind?: string;
    severity?: string;
    ruleRef?: string;
    summary?: string;
    suggestion?: string;
  }>;
};

type RawLlmEditLocalityPayload = {
  violations: Array<{
    markId?: string;
    label?: string;
    expectedByEdit?: boolean;
    severity?: string;
    ruleRef?: string;
    reason?: string;
  }>;
};

function validateStaticPayload(
  value: unknown
): value is RawLlmStaticLayoutPayload {
  return isRecord(value) && Array.isArray(value.staticViolations);
}

function validateEditLocalityPayload(
  value: unknown
): value is RawLlmEditLocalityPayload {
  return isRecord(value) && Array.isArray(value.violations);
}

export type JudgeLayoutInput = {
  prompt: string;
  editPrompt?: string;
  viewportSnapshots: readonly ViewportProbeSnapshot[];
  interactionJumps: readonly InteractionJump[];
  editDiffs?: readonly SpatialElementDiff[];
  desktopSomBase64?: string;
  mobileSomBase64?: string;
  editDiffBase64?: string;
  pirOutline?: string;
  rubricPack?: EvalRubricPack;
  llmClient?: LlmClient;
};

/**
 * Evaluates spatial layout expectations, responsive continuity, interaction
 * stability, and before/after edit locality using browser geometry + optional VLM review.
 */
export async function judgeLayout(
  input: JudgeLayoutInput
): Promise<{ report: LayoutExpectationReport; usage?: LlmUsage }> {
  const overflowCheck = input.viewportSnapshots.map((s) => s.overflow);
  const overlapCount = input.viewportSnapshots.reduce(
    (sum, s) => sum + s.overlaps.length,
    0
  );
  const primaryElements = input.viewportSnapshots[0]?.markedElements ?? [];

  const staticViolations = buildStaticLayoutViolationsHeuristic({
    viewportSnapshots: input.viewportSnapshots,
    interactionJumps: input.interactionJumps,
  });

  let editLocality: EditLocalityReport | undefined;
  const effectiveEditPrompt =
    input.editPrompt ?? 'Keep untouched sections stable during edits';
  if (input.editDiffs) {
    editLocality = evaluateEditLocalityHeuristic(
      input.editDiffs,
      effectiveEditPrompt,
      primaryElements
    );
  }

  let judgedBy: 'llm' | 'heuristic' = 'heuristic';
  const usages: Array<LlmUsage | undefined> = [];

  if (input.llmClient && primaryElements.length > 0) {
    const markToPir = new Map<string, string>();
    for (const snap of input.viewportSnapshots) {
      for (const el of snap.markedElements) {
        if (el.pirNodeId) {
          markToPir.set(el.markId, el.pirNodeId);
        }
      }
    }

    const rubricSection = input.rubricPack
      ? ['', formatRubricPackForPrompt(input.rubricPack, 2000)]
      : [];

    // 1. Static visual hierarchy / responsive / convention VLM review.
    const staticParts: LlmContentPart[] = [
      {
        type: 'text',
        text: [
          `User prompt:\n"""${input.prompt}"""`,
          '',
          'Inspect the desktop and mobile Set-of-Mark screenshots and element coordinates for layout and positional expectation violations:',
          '- hierarchy: primary heading or main CTA lacks prominence or sits in a confusing spot',
          '- responsive: mobile layout buries primary actions, squashes cards, or breaks visual flow',
          '- alignment: misaligned grids, awkward overlaps, cramped spacing',
          '- convention: standard web mental model broken (navigation misplaced, footer floating mid-page, primary action hidden)',
          '',
          'Auxiliary physical caliper telemetry (use as objective measurement helpers — NOT automatic failure rules; judge visual and semantic intent from the screenshots):',
          `- overflow: ${overflowCheck.map((o) => `${o.viewport}=${o.overflowPx}px`).join(', ')}`,
          `- peer overlaps: ${overlapCount}`,
          `- click interaction shifts: ${input.interactionJumps.length}`,
          ...rubricSection,
          '',
          'Primary viewport elements:',
          formatMarkedElementsTable(primaryElements, 65),
          ...(input.pirOutline
            ? ['', 'PIR outline:', input.pirOutline.slice(0, 2500)]
            : []),
          '',
          'Return STRICT JSON (return empty array if layout looks clean and well-structured):',
          '{ "staticViolations": [{ "viewport": "desktop" | "mobile", "markId": "M1", "kind": "hierarchy" | "responsive" | "alignment" | "interaction-jump" | "convention", "severity": "critical" | "serious" | "moderate" | "minor", "ruleRef": "optional rubric entry id", "summary": "...", "suggestion": "..." }] }',
        ].join('\n'),
      },
    ];

    if (input.desktopSomBase64) {
      staticParts.push(buildPngImagePart(input.desktopSomBase64));
    }
    if (input.mobileSomBase64) {
      staticParts.push(buildPngImagePart(input.mobileSomBase64));
    }

    const staticMessages: LlmMessage[] = [
      {
        role: 'system',
        content:
          'You are a senior UI layout and visual hierarchy reviewer. Identify genuine spatial, responsive, and mental-model layout violations from screenshots and coordinates. Return only valid JSON.',
      },
      { role: 'user', content: staticParts },
    ];

    try {
      const { data, response } =
        await input.llmClient.completeJson<RawLlmStaticLayoutPayload>({
          messages: staticMessages,
          temperature: 0.1,
          validate: validateStaticPayload,
        });
      usages.push(response.usage);
      judgedBy = 'llm';

      for (const raw of data.staticViolations) {
        if (!isRecord(raw)) continue;
        const summary = readString(raw, 'summary');
        if (!summary) continue;
        const markId = readString(raw, 'markId');
        const pirNodeId = markId ? markToPir.get(markId) : undefined;
        const ruleRef = readString(raw, 'ruleRef');
        const kind: StaticLayoutViolationKind = isStaticViolationKind(raw.kind)
          ? raw.kind
          : 'alignment';
        staticViolations.push({
          viewport: readString(raw, 'viewport') ?? 'desktop',
          ...(markId ? { markId } : {}),
          ...(pirNodeId ? { pirNodeId } : {}),
          kind,
          severity: normalizeSeverity(raw.severity, 'moderate'),
          ...(ruleRef ? { ruleRef } : {}),
          summary,
          suggestion:
            readString(raw, 'suggestion') ??
            'Adjust layout positioning and hierarchy to match standard web expectations.',
        });
      }
    } catch {
      // Keep heuristic static violations cleanly.
    }

    // 2. Edit Locality VLM review when before/after spatial diff exists.
    if (input.editDiffs && editLocality) {
      const nonTrivialDiffs = input.editDiffs.filter(
        (d) =>
          d.status !== 'unchanged' &&
          (d.shiftMagnitude > 8 ||
            Math.abs(d.dw) > 12 ||
            Math.abs(d.dh) > 12 ||
            d.status === 'added' ||
            d.status === 'removed')
      );

      if (nonTrivialDiffs.length > 0) {
        const diffByMarkId = new Map<string, SpatialElementDiff>();
        for (const diff of input.editDiffs) {
          if (diff.afterMarkId) diffByMarkId.set(diff.afterMarkId, diff);
          if (diff.beforeMarkId && !diffByMarkId.has(diff.beforeMarkId)) {
            diffByMarkId.set(diff.beforeMarkId, diff);
          }
        }

        const editParts: LlmContentPart[] = [
          {
            type: 'text',
            text: [
              `User edit instruction:\n"""${effectiveEditPrompt}"""`,
              '',
              'Below is auxiliary physical caliper telemetry (BEFORE -> AFTER bounding box shifts). Treat these pixel deltas as measurement helpers for subtle jitter, accidental drift, or teleportation — NOT automatic failure rules (normal reflows from adding requested content or resizing an edited section are expected).',
              'Determine whether each significant shift/addition/removal was EXPECTED by the edit instruction or an UNINTENDED layout regression (edit-locality violation).',
              ...rubricSection,
              '',
              'Auxiliary spatial diff telemetry:',
              formatSpatialDiffsTable(input.editDiffs),
              '',
              'Return STRICT JSON listing every significant diff judged as unexpected (expectedByEdit: false) or notable expected changes:',
              '{ "violations": [{ "markId": "M2", "label": "Primary Nav", "expectedByEdit": false, "severity": "critical" | "serious" | "moderate" | "minor", "ruleRef": "optional rubric entry id", "reason": "Navigation shifted +64px horizontally even though edit only changed hero button text." }] }',
            ].join('\n'),
          },
        ];

        if (input.editDiffBase64) {
          editParts.push(buildPngImagePart(input.editDiffBase64));
        } else if (input.desktopSomBase64) {
          editParts.push(buildPngImagePart(input.desktopSomBase64));
        }

        const editMessages: LlmMessage[] = [
          {
            role: 'system',
            content:
              'You are a layout edit-locality auditor. Verify that edits only affect requested UI elements and flag unexpected positional shifts in untouched regions. Return only valid JSON.',
          },
          { role: 'user', content: editParts },
        ];

        try {
          const { data, response } =
            await input.llmClient.completeJson<RawLlmEditLocalityPayload>({
              messages: editMessages,
              temperature: 0.1,
              validate: validateEditLocalityPayload,
            });
          usages.push(response.usage);
          judgedBy = 'llm';

          const llmViolations: EditLocalityViolation[] = [];
          for (const raw of data.violations) {
            if (!isRecord(raw)) continue;
            const expectedByEdit = readBoolean(raw, 'expectedByEdit') ?? false;
            if (expectedByEdit) continue;
            const markId = readString(raw, 'markId');
            const matchedDiff = markId ? diffByMarkId.get(markId) : undefined;
            const pirNodeId =
              matchedDiff?.pirNodeId ??
              (markId ? markToPir.get(markId) : undefined);
            const severity: EvalSeverity = normalizeSeverity(
              raw.severity,
              'moderate'
            );
            const ruleRef = readString(raw, 'ruleRef');
            llmViolations.push({
              ...(markId ? { markId } : {}),
              ...(pirNodeId ? { pirNodeId } : {}),
              label:
                readString(raw, 'label') ??
                matchedDiff?.label ??
                markId ??
                'Element',
              expectedByEdit: false,
              severity,
              ...(ruleRef ? { ruleRef } : {}),
              reason:
                readString(raw, 'reason') ??
                `Unexpected layout shift outside edit "${effectiveEditPrompt}".`,
              dx: matchedDiff?.dx ?? 0,
              dy: matchedDiff?.dy ?? 0,
            });
          }

          editLocality = {
            editPrompt: effectiveEditPrompt,
            editLocalityScore:
              computeEditLocalityScoreFromViolations(llmViolations),
            diffs: [...input.editDiffs],
            violations: llmViolations,
          };
        } catch {
          // Keep heuristic editLocality on LLM error.
        }
      }
    }
  }

  const staticScore = computeStaticLayoutScore({
    viewportSnapshots: input.viewportSnapshots,
    overlapCount,
    interactionJumps: input.interactionJumps,
    staticViolations,
  });

  const finalScore = editLocality
    ? clampScore(staticScore * 0.5 + editLocality.editLocalityScore * 0.5)
    : staticScore;

  const usage = mergeLlmUsage(usages);

  return {
    report: {
      score: finalScore,
      judgedBy,
      overflowCheck,
      overlapCount,
      interactionJumps: [...input.interactionJumps],
      ...(editLocality ? { editLocality } : {}),
      staticViolations,
    },
    ...(usage ? { usage } : {}),
  };
}
