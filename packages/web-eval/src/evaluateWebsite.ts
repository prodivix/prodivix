import type { EvalIssueForRepair, LlmUsage } from '@prodivix/ai';
import {
  hydratePirWithDom,
  serializePirForLlm,
  type PirDocument,
} from '@prodivix/code-pir';
import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import { mapAgenticViolationToRepairCategory } from './agenticProbe.js';
import { runBrowserProbes } from './browserProbe.js';
import { judgeBloat } from './judges/bloatJudge.js';
import { judgeLayout } from './judges/layoutJudge.js';
import { clampScore, mergeLlmUsage, severityRank } from './judges/shared.js';
import { judgeWcag } from './judges/wcagJudge.js';
import { startTargetServer, type RunningEvalTarget } from './targetServer.js';
import {
  DEFAULT_VIEWPORTS,
  type AgenticUxReport,
  type BloatReport,
  type EvalGrade,
  type EvalOptions,
  type LayoutExpectationReport,
  type MarkedElement,
  type RuntimeHealthReport,
  type WcagReport,
  type WebEvalReport,
} from './types.js';

function resolveSourceHint(
  pir: PirDocument | undefined,
  pirNodeId: string | undefined
): string | undefined {
  if (!pir || !pirNodeId) return undefined;
  const node = pir.nodes[pirNodeId];
  if (!node) return undefined;
  return `${pir.sourcePath}:L${node.span.startLine}-${node.span.endLine}`;
}

export function computeOverallScoreAndGrade(input: {
  wcag: WcagReport;
  bloat: BloatReport;
  layout: LayoutExpectationReport;
  runtime: RuntimeHealthReport;
}): { overallScore: number; grade: EvalGrade } {
  const weighted =
    input.wcag.score * 0.3 +
    input.bloat.score * 0.3 +
    input.layout.score * 0.3 +
    input.runtime.score * 0.1;
  const overallScore = clampScore(weighted);

  let grade: EvalGrade;
  if (overallScore >= 90) {
    grade = 'A';
  } else if (overallScore >= 80) {
    grade = 'B';
  } else if (overallScore >= 70) {
    grade = 'C';
  } else if (overallScore >= 60) {
    grade = 'D';
  } else {
    grade = 'F';
  }

  // Hard guard: a page with critical runtime errors or failed WCAG cannot earn an A.
  if (
    grade === 'A' &&
    (input.wcag.level === 'fail' || input.runtime.pageErrors.length > 0)
  ) {
    grade = 'B';
  }

  return { overallScore, grade };
}

/**
 * Converts WCAG, bloat, layout, and runtime findings into a prioritized repair
 * queue consumable directly by `@prodivix/ai`'s `refineWebsiteFromEval`.
 */
export function buildRepairIssues(input: {
  wcag: WcagReport;
  bloat: BloatReport;
  layout: LayoutExpectationReport;
  runtime: RuntimeHealthReport;
  markedElements: readonly MarkedElement[];
  pir?: PirDocument;
  agenticUx?: AgenticUxReport;
}): EvalIssueForRepair[] {
  const issues: EvalIssueForRepair[] = [];
  const markSelectorMap = new Map<string, string>();
  const markPirMap = new Map<string, string>();
  for (const el of input.markedElements) {
    markSelectorMap.set(el.markId, el.selector);
    if (el.pirNodeId) {
      markPirMap.set(el.markId, el.pirNodeId);
    }
  }

  // 1. Runtime health issues.
  if (input.runtime.blankRender) {
    const failureNote =
      input.runtime.failedRequests.length > 0
        ? ` (${input.runtime.failedRequests.length} failed request(s))`
        : '';
    issues.push({
      category: 'runtime',
      severity: 'critical',
      summary: `Page rendered blank/unmounted with 0 visible UI elements and ${input.runtime.visibleTextLength ?? 0} visible text character(s)${failureNote}.`,
      suggestedAction:
        'Fix broken bundle/asset base paths, uncaught mount errors, or missing root content so the app renders visible UI.',
    });
  }
  for (const pageError of input.runtime.pageErrors.slice(0, 5)) {
    issues.push({
      category: 'runtime',
      severity: 'critical',
      summary: `Uncaught page exception: ${pageError}`,
      suggestedAction:
        'Fix the runtime JavaScript/React error so the page renders cleanly.',
    });
  }
  for (const consoleErr of input.runtime.consoleErrors.slice(0, 5)) {
    issues.push({
      category: 'runtime',
      severity: 'serious',
      summary: `Browser console error: ${consoleErr}`,
      suggestedAction:
        'Resolve the underlying error logged to the browser console.',
    });
  }
  if (input.runtime.brokenImages > 0) {
    issues.push({
      category: 'runtime',
      severity: 'serious',
      summary: `${input.runtime.brokenImages} broken image(s) failed to load (naturalWidth === 0).`,
      suggestedAction:
        'Use valid inline SVGs, local assets, or working image URLs.',
    });
  }
  for (const failedReq of input.runtime.failedRequests.slice(0, 5)) {
    issues.push({
      category: 'runtime',
      severity: 'moderate',
      summary: `Failed network request: ${failedReq}`,
      suggestedAction: 'Fix or remove broken external/local asset references.',
    });
  }

  // 2. WCAG axe-core violations.
  for (const violation of input.wcag.axeViolations) {
    const firstNode = violation.nodes[0];
    const selector =
      (firstNode?.markId ? markSelectorMap.get(firstNode.markId) : undefined) ??
      firstNode?.target[0];
    const pirNodeId = firstNode?.pirNodeId;
    const sourceHint = resolveSourceHint(input.pir, pirNodeId);

    issues.push({
      category: 'wcag',
      severity: violation.impact,
      summary: `[axe:${violation.id}] ${violation.description} (${violation.nodes.length} node(s))`,
      ...(selector ? { selector } : {}),
      ...(pirNodeId ? { pirNodeId } : {}),
      ...(sourceHint ? { sourceHint } : {}),
      suggestedAction: `Fix WCAG rule "${violation.id}" (${violation.helpUrl}).`,
    });
  }

  // 3. WCAG keyboard & structure issues.
  if (input.wcag.keyboardAudit.trapped) {
    issues.push({
      category: 'wcag',
      severity: 'critical',
      summary: 'Keyboard focus trap detected during Tab navigation.',
      suggestedAction:
        'Ensure users can move keyboard focus past every interactive widget using Tab/Escape.',
    });
  }
  if (
    input.wcag.keyboardAudit.tabStepsTested > 0 &&
    input.wcag.keyboardAudit.focusVisibleRatio < 0.85
  ) {
    issues.push({
      category: 'wcag',
      severity: 'serious',
      summary: `Only ${Math.round(input.wcag.keyboardAudit.focusVisibleRatio * 100)}% of keyboard-focused controls showed a visible focus indicator.`,
      suggestedAction:
        'Remove outline:none overrides or add clear :focus-visible rings on all interactive elements.',
    });
  }
  for (const skip of input.wcag.keyboardAudit.skippedHeadingLevels) {
    issues.push({
      category: 'wcag',
      severity: 'moderate',
      summary: `Skipped heading level in document outline: ${skip}.`,
      suggestedAction:
        'Keep heading hierarchy sequential without skipping levels.',
    });
  }
  if (input.wcag.keyboardAudit.undersizedTouchTargets.length > 0) {
    const sample = input.wcag.keyboardAudit.undersizedTouchTargets[0]!;
    issues.push({
      category: 'wcag',
      severity: 'moderate',
      summary: `${input.wcag.keyboardAudit.undersizedTouchTargets.length} interactive target(s) are smaller than WCAG 2.2 minimum 24x24px (e.g. ${sample.selector} at ${sample.width}x${sample.height}px).`,
      selector: sample.selector,
      suggestedAction:
        'Increase control padding/min-height/min-width to at least 24x24 CSS px.',
    });
  }

  // 4. WCAG semantic findings.
  for (const finding of input.wcag.semanticFindings) {
    const selector = finding.markId
      ? markSelectorMap.get(finding.markId)
      : undefined;
    const sourceHint = resolveSourceHint(input.pir, finding.pirNodeId);
    issues.push({
      category: 'wcag',
      severity: finding.severity,
      summary: `[${finding.criterion}] ${finding.summary}`,
      ...(selector ? { selector } : {}),
      ...(finding.pirNodeId ? { pirNodeId: finding.pirNodeId } : {}),
      ...(sourceHint ? { sourceHint } : {}),
      suggestedAction: finding.suggestion,
    });
  }

  // 5. Bloat, meta-copy, & fake/dead UI issues.
  for (const item of input.bloat.items) {
    if (
      item.classification !== 'unrequested-bloat' &&
      item.classification !== 'fake-or-dead' &&
      item.classification !== 'meta-copy'
    ) {
      continue;
    }
    const sourceHint = resolveSourceHint(input.pir, item.pirNodeId);
    const isDead = item.classification === 'fake-or-dead';
    const isMetaCopy = item.classification === 'meta-copy';
    const ruleTag = item.ruleRef ? ` [${item.ruleRef}]` : '';
    const metaTag = item.metaCopyKind ? `:${item.metaCopyKind}` : '';

    issues.push({
      category: 'bloat',
      severity: isDead ? 'serious' : 'moderate',
      summary: isDead
        ? `Dead/fake UI control "${item.label}" (${item.markId})${ruleTag}: ${item.reason}`
        : isMetaCopy
          ? `Meta-copy (${item.markId}${metaTag}, ${(item.areaRatio * 100).toFixed(1)}% area)${ruleTag} "${item.label}": ${item.reason}`
          : `Unrequested bloat "${item.label}" (${item.markId}, ${(item.areaRatio * 100).toFixed(1)}% area)${ruleTag}: ${item.reason}`,
      selector: item.selector,
      ...(item.pirNodeId ? { pirNodeId: item.pirNodeId } : {}),
      ...(sourceHint ? { sourceHint } : {}),
      suggestedAction: isMetaCopy
        ? `Remove or rewrite meta-copy "${item.label}" so UI copy speaks to end users instead of leaking build constraints or restating headings.`
        : item.suggestedAction === 'remove'
          ? `Remove unrequested element "${item.label}" from the page.`
          : item.suggestedAction === 'implement'
            ? `Wire real working behavior for "${item.label}" or remove the control.`
            : `Simplify "${item.label}" to match the prompt.`,
    });
  }

  // 6. Edit-locality violations.
  if (input.layout.editLocality) {
    for (const violation of input.layout.editLocality.violations) {
      if (violation.expectedByEdit) continue;
      const selector = violation.markId
        ? markSelectorMap.get(violation.markId)
        : undefined;
      const sourceHint = resolveSourceHint(input.pir, violation.pirNodeId);
      issues.push({
        category: 'layout',
        severity: violation.severity,
        summary: `Edit-locality regression on "${violation.label}": ${violation.reason}`,
        ...(selector ? { selector } : {}),
        ...(violation.pirNodeId ? { pirNodeId: violation.pirNodeId } : {}),
        ...(sourceHint ? { sourceHint } : {}),
        suggestedAction: `Restore "${violation.label}" to its pre-edit position (undo Δx=${violation.dx}px, Δy=${violation.dy}px).`,
      });
    }
  }

  // 7. Static layout & responsive violations.
  for (const violation of input.layout.staticViolations) {
    const selector = violation.markId
      ? markSelectorMap.get(violation.markId)
      : undefined;
    const sourceHint = resolveSourceHint(input.pir, violation.pirNodeId);
    issues.push({
      category: 'layout',
      severity: violation.severity,
      summary: `[${violation.viewport}:${violation.kind}] ${violation.summary}`,
      ...(selector ? { selector } : {}),
      ...(violation.pirNodeId ? { pirNodeId: violation.pirNodeId } : {}),
      ...(sourceHint ? { sourceHint } : {}),
      suggestedAction: violation.suggestion,
    });
  }

  // 8. Agentic Browser UX walkthrough violations.
  if (input.agenticUx) {
    for (const violation of input.agenticUx.violations) {
      const targetMarkId =
        violation.action.markId ??
        violation.significantShifts[0]?.afterMarkId ??
        violation.significantShifts[0]?.beforeMarkId;
      const selector = targetMarkId
        ? markSelectorMap.get(targetMarkId)
        : undefined;
      const pirNodeId =
        (targetMarkId ? markPirMap.get(targetMarkId) : undefined) ??
        violation.significantShifts[0]?.pirNodeId;
      const sourceHint = resolveSourceHint(input.pir, pirNodeId);
      const category = mapAgenticViolationToRepairCategory(
        violation.violationKind,
        violation.consoleErrorsAdded
      );
      const kindLabel = violation.violationKind ?? violation.verdict;

      issues.push({
        category,
        severity: violation.severity ?? 'serious',
        summary: `[agentic-ux:${kindLabel}] Step ${violation.step} ("${violation.goal}"): ${violation.explanation}`,
        ...(selector ? { selector } : {}),
        ...(pirNodeId ? { pirNodeId } : {}),
        ...(sourceHint ? { sourceHint } : {}),
        suggestedAction: `Fix the interaction for "${violation.goal}" so it satisfies "${violation.expectedOutcome}".`,
      });
    }
  }

  // Deterministic priority sort: severity -> category -> summary.
  issues.sort((left, right) => {
    const rankDiff = severityRank(left.severity) - severityRank(right.severity);
    if (rankDiff !== 0) return rankDiff;
    const catDiff = compareUnicodeCodePoints(left.category, right.category);
    if (catDiff !== 0) return catDiff;
    return compareUnicodeCodePoints(left.summary, right.summary);
  });

  return issues.slice(0, 50);
}

/**
 * Evaluates a website across WCAG accessibility, unrequested AI bloat / dead UI,
 * layout & positional expectations (including optional before/after edit locality),
 * and runtime health using Playwright browser probes + optional multimodal VLM judges.
 */
export async function evaluateWebsite(
  options: EvalOptions
): Promise<WebEvalReport> {
  const viewports =
    options.viewports && options.viewports.length > 0
      ? options.viewports
      : [...DEFAULT_VIEWPORTS];
  const runDeadUi = options.runDeadUiProbe ?? true;
  const runKeyboard = options.runKeyboardProbe ?? true;
  const includeScreenshots = options.includeScreenshots ?? true;
  const maxInteractiveProbes = options.maxInteractiveProbes ?? 20;

  let runningTarget: RunningEvalTarget | undefined;
  let runningBefore: RunningEvalTarget | undefined;

  try {
    runningTarget = await startTargetServer(options.target);
    if (options.beforeTarget) {
      runningBefore = await startTargetServer(options.beforeTarget);
    }

    const probeResult = await runBrowserProbes({
      targetUrl: runningTarget.url,
      ...(runningBefore ? { beforeUrl: runningBefore.url } : {}),
      ...(runningTarget.pir ? { pir: runningTarget.pir } : {}),
      viewports,
      runDeadUiProbe: runDeadUi,
      runKeyboardProbe: runKeyboard,
      includeScreenshots,
      maxInteractiveProbes,
      prompt: options.prompt,
      ...(options.llmClient ? { llmClient: options.llmClient } : {}),
      ...(options.runAgenticProbe !== undefined
        ? { runAgenticProbe: options.runAgenticProbe }
        : {}),
      ...(options.maxAgentSteps !== undefined
        ? { maxAgentSteps: options.maxAgentSteps }
        : {}),
      ...(options.captureAgenticStepScreenshots !== undefined
        ? {
            captureAgenticStepScreenshots:
              options.captureAgenticStepScreenshots,
          }
        : {}),
      ...(options.chromiumExecutablePath
        ? { chromiumExecutablePath: options.chromiumExecutablePath }
        : {}),
    });

    const hydratedPir = runningTarget.pir
      ? hydratePirWithDom(
          runningTarget.pir,
          probeResult.primaryViewport.domSnapshots
        )
      : undefined;

    const pirOutline = hydratedPir
      ? serializePirForLlm(hydratedPir, { maxNodes: 80 })
      : undefined;

    let wcagReport: WcagReport;
    let bloatReport: BloatReport;
    let layoutReport: LayoutExpectationReport;
    let judgeUsages: Array<LlmUsage | undefined> = [];

    if (probeResult.runtime.blankRender) {
      // When the page rendered blank/unmounted (0 visible UI elements), rendered
      // accessibility, bloat, and layout evaluations cannot pass — set all three
      // sub-scores consistently to 0 rather than band-aid clamping overallScore.
      wcagReport = {
        score: 0,
        level: 'fail',
        axeViolations: probeResult.wcagAxeViolations,
        keyboardAudit: probeResult.keyboardAudit,
        semanticFindings: [
          {
            severity: 'critical',
            criterion: 'Rendered Content Prerequisite',
            summary:
              'WCAG evaluation could not verify any UI because the page rendered blank/unmounted (0 visible elements).',
            suggestion:
              'Fix bundle asset paths or runtime mounting errors so visible content renders.',
          },
        ],
      };
      bloatReport = {
        score: 0,
        bloatElementRatio: 0,
        bloatAreaRatio: 0,
        deadControlRatio: 0,
        metaCopyCount: 0,
        metaCopyAreaRatio: 0,
        judgedBy: 'heuristic',
        items: [],
      };
      layoutReport = {
        score: 0,
        judgedBy: 'heuristic',
        overflowCheck: probeResult.viewportSnapshots.map((s) => s.overflow),
        overlapCount: 0,
        interactionJumps: [],
        staticViolations: [
          {
            viewport: probeResult.primaryViewport.viewport.name,
            kind: 'hierarchy',
            severity: 'critical',
            summary:
              'Layout evaluation could not run because the page rendered blank/unmounted with 0 visible UI elements.',
            suggestion:
              'Ensure the root application mounts cleanly before evaluating layout.',
          },
        ],
      };
    } else {
      const [wcagResult, bloatResult, layoutResult] = await Promise.all([
        judgeWcag({
          axeViolations: probeResult.wcagAxeViolations,
          keyboardAudit: probeResult.keyboardAudit,
          deterministicSemanticFindings:
            probeResult.deterministicSemanticFindings,
          markedElements: probeResult.primaryViewport.markedElements,
          ...(probeResult.screenshots.desktopCleanBase64
            ? { desktopCleanBase64: probeResult.screenshots.desktopCleanBase64 }
            : {}),
          ...(probeResult.screenshots.desktopSomBase64
            ? { desktopSomBase64: probeResult.screenshots.desktopSomBase64 }
            : {}),
          ...(options.llmClient ? { llmClient: options.llmClient } : {}),
        }),
        judgeBloat({
          prompt: options.prompt,
          markedElements: probeResult.primaryViewport.markedElements,
          ...(probeResult.screenshots.desktopSomBase64
            ? { desktopSomBase64: probeResult.screenshots.desktopSomBase64 }
            : {}),
          ...(probeResult.screenshots.mobileSomBase64
            ? { mobileSomBase64: probeResult.screenshots.mobileSomBase64 }
            : {}),
          ...(pirOutline ? { pirOutline } : {}),
          ...(options.rubricPack ? { rubricPack: options.rubricPack } : {}),
          ...(options.llmClient ? { llmClient: options.llmClient } : {}),
        }),
        judgeLayout({
          prompt: options.prompt,
          ...(options.editPrompt ? { editPrompt: options.editPrompt } : {}),
          viewportSnapshots: probeResult.viewportSnapshots,
          interactionJumps: probeResult.interactionJumps,
          ...(probeResult.editDiffs
            ? { editDiffs: probeResult.editDiffs }
            : {}),
          ...(probeResult.screenshots.desktopSomBase64
            ? { desktopSomBase64: probeResult.screenshots.desktopSomBase64 }
            : {}),
          ...(probeResult.screenshots.mobileSomBase64
            ? { mobileSomBase64: probeResult.screenshots.mobileSomBase64 }
            : {}),
          ...(probeResult.screenshots.editDiffBase64
            ? { editDiffBase64: probeResult.screenshots.editDiffBase64 }
            : {}),
          ...(pirOutline ? { pirOutline } : {}),
          ...(options.rubricPack ? { rubricPack: options.rubricPack } : {}),
          ...(options.llmClient ? { llmClient: options.llmClient } : {}),
        }),
      ]);
      wcagReport = wcagResult.report;
      bloatReport = bloatResult.report;
      layoutReport = layoutResult.report;
      judgeUsages = [wcagResult.usage, bloatResult.usage, layoutResult.usage];
    }

    const { overallScore, grade } = computeOverallScoreAndGrade({
      wcag: wcagReport,
      bloat: bloatReport,
      layout: layoutReport,
      runtime: probeResult.runtime,
    });

    const repairIssues = buildRepairIssues({
      wcag: wcagReport,
      bloat: bloatReport,
      layout: layoutReport,
      runtime: probeResult.runtime,
      markedElements: probeResult.primaryViewport.markedElements,
      ...(hydratedPir ? { pir: hydratedPir } : {}),
      ...(probeResult.agenticUx ? { agenticUx: probeResult.agenticUx } : {}),
    });

    const llmUsage = mergeLlmUsage([...judgeUsages, probeResult.agenticUsage]);

    return {
      version: 1,
      evaluatedAt: new Date().toISOString(),
      prompt: options.prompt,
      ...(options.editPrompt ? { editPrompt: options.editPrompt } : {}),
      overallScore,
      grade,
      wcag: wcagReport,
      bloat: bloatReport,
      layout: layoutReport,
      runtime: probeResult.runtime,
      ...(hydratedPir ? { pir: hydratedPir } : {}),
      markedElements: probeResult.primaryViewport.markedElements,
      screenshots: probeResult.screenshots,
      repairIssues,
      ...(llmUsage ? { llmUsage } : {}),
      ...(probeResult.agenticUx ? { agenticUx: probeResult.agenticUx } : {}),
    };
  } finally {
    await Promise.all([
      runningTarget?.close().catch(() => undefined),
      runningBefore?.close().catch(() => undefined),
    ]);
  }
}
