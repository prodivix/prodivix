import path from 'node:path';
import type { WebsiteGenerationResult } from '@prodivix/ai';
import type { PirDocument } from '@prodivix/code-pir';
import type { WebEvalReport } from '@prodivix/web-eval';

export const formatPercent = (ratio: number): string => {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return `${(clamped * 100).toFixed(1)}%`;
};

export const formatEvalSummary = (
  report: WebEvalReport,
  options?: { outPath?: string; llmLabel?: string }
): string => {
  const lines: string[] = [];
  const modeLabel = options?.llmLabel ?? report.bloat.judgedBy;

  lines.push(
    `Prodivix Web Eval — Overall ${report.overallScore}/100 (Grade ${report.grade}) [${modeLabel}]`
  );

  // WCAG summary
  const kb = report.wcag.keyboardAudit;
  lines.push(
    `  WCAG:    ${report.wcag.score}/100 (${report.wcag.level}) | axe violations: ${report.wcag.axeViolations.length} | keyboard tabs: ${kb.tabStepsTested} (focus visible: ${formatPercent(kb.focusVisibleRatio)}${kb.trapped ? ', TRAPPED' : ''}) | heading skips: ${kb.skippedHeadingLevels.length} | undersized targets: ${kb.undersizedTouchTargets.length} | semantic findings: ${report.wcag.semanticFindings.length}`
  );

  // Bloat / AI Slop & Meta-Copy summary
  const flaggedBloatCount = report.bloat.items.filter(
    (item) =>
      item.classification === 'unrequested-bloat' ||
      item.classification === 'fake-or-dead'
  ).length;
  const metaCopyCount =
    typeof report.bloat.metaCopyCount === 'number'
      ? report.bloat.metaCopyCount
      : report.bloat.items.filter((item) => item.classification === 'meta-copy')
          .length;
  const metaCopyAreaRatio =
    typeof report.bloat.metaCopyAreaRatio === 'number'
      ? report.bloat.metaCopyAreaRatio
      : report.bloat.items
          .filter((item) => item.classification === 'meta-copy')
          .reduce((sum, item) => sum + item.areaRatio, 0);
  lines.push(
    `  Bloat:   ${report.bloat.score}/100 (${report.bloat.judgedBy}) | bloat elements: ${formatPercent(report.bloat.bloatElementRatio)} | viewport area: ${formatPercent(report.bloat.bloatAreaRatio)} | dead controls: ${formatPercent(report.bloat.deadControlRatio)} | flagged: ${flaggedBloatCount} | meta-copy: ${metaCopyCount} (${formatPercent(metaCopyAreaRatio)} area)`
  );

  // Layout & Edit Locality summary
  const overflowViewports = report.layout.overflowCheck
    .filter((entry) => entry.hasHorizontalOverflow)
    .map((entry) => `${entry.viewport}(+${Math.round(entry.overflowPx)}px)`);
  const overflowSummary =
    overflowViewports.length > 0 ? overflowViewports.join(', ') : 'none';
  const editLocalityPart = report.layout.editLocality
    ? ` | edit locality: ${report.layout.editLocality.editLocalityScore}/100 (${report.layout.editLocality.violations.filter((v) => !v.expectedByEdit).length} unexpected shifts)`
    : '';
  lines.push(
    `  Layout:  ${report.layout.score}/100 (${report.layout.judgedBy}) | overflow: ${overflowSummary} | overlaps: ${report.layout.overlapCount} | interaction jumps: ${report.layout.interactionJumps.length} | static issues: ${report.layout.staticViolations.length}${editLocalityPart}`
  );

  // Runtime health summary
  lines.push(
    `  Runtime: ${report.runtime.score}/100 | console errors: ${report.runtime.consoleErrors.length} | page errors: ${report.runtime.pageErrors.length} | failed requests: ${report.runtime.failedRequests.length} | broken images: ${report.runtime.brokenImages}`
  );

  if (report.agenticUx) {
    const ux = report.agenticUx;
    lines.push(
      `  Agentic: ${ux.score}/100 | steps: ${ux.stepsExecuted} | violations: ${ux.violations.length}`
    );
    for (const violation of ux.violations.slice(0, 3)) {
      const severity = violation.severity ?? 'moderate';
      const kind = violation.violationKind ?? 'other';
      lines.push(
        `    - [step ${violation.step} ${severity}/${kind}] ${violation.explanation}`
      );
    }
  }

  if (report.repairIssues.length > 0) {
    lines.push(`  Top Repair Issues (${report.repairIssues.length} total):`);
    for (const issue of report.repairIssues.slice(0, 5)) {
      const targetHint = issue.pirNodeId
        ? ` [pir:${issue.pirNodeId}]`
        : issue.selector
          ? ` [${issue.selector}]`
          : '';
      lines.push(
        `    - [${issue.severity}/${issue.category}]${targetHint} ${issue.summary}`
      );
    }
  }

  if (options?.outPath) {
    lines.push(`  HTML Report: ${options.outPath}`);
  }

  return lines.join('\n');
};

export const formatLiftSummary = (
  doc: PirDocument,
  outline: string,
  options?: { instrumentedPath?: string }
): string => {
  const lines: string[] = [];
  const componentSuffix = doc.componentName ? ` (${doc.componentName})` : '';
  lines.push(
    `Prodivix PIR Lift — ${doc.sourcePath} [${doc.framework}]${componentSuffix}`
  );
  lines.push(
    `  Coverage: ${formatPercent(doc.stats.liftCoverageRatio)} | nodes: ${doc.stats.totalNodes} (elements: ${doc.stats.elementCount}, components: ${doc.stats.componentCount}, code-islands: ${doc.stats.codeIslandCount})`
  );
  lines.push(
    `  Interactive: ${doc.stats.interactiveCount} | suspected no-op handlers: ${doc.stats.suspectedNoopHandlerCount}`
  );

  const noopEntries: string[] = [];
  for (const node of Object.values(doc.nodes)) {
    if (node.kind === 'code-island') {
      continue;
    }
    const label =
      node.kind === 'element' ? `<${node.tag}>` : `<${node.componentName}>`;
    for (const evt of node.events) {
      if (evt.isSuspectedNoop) {
        noopEntries.push(
          `    - [${node.id}] ${label} ${evt.name} (L${node.span.startLine}): ${evt.preview}`
        );
      }
    }
  }

  if (noopEntries.length > 0) {
    lines.push('  Suspected No-Op Handlers:');
    lines.push(...noopEntries);
  }

  if (doc.warnings.length > 0) {
    lines.push('  Warnings:');
    for (const warning of doc.warnings) {
      lines.push(`    - ${warning}`);
    }
  }

  if (options?.instrumentedPath) {
    lines.push(`  Instrumented Source: ${options.instrumentedPath}`);
  }

  lines.push('');
  lines.push(outline);
  return lines.join('\n');
};

export const formatGenerateSummary = (params: {
  generation: WebsiteGenerationResult;
  outDir: string;
  writtenFiles: string[];
  llmLabel: string;
  initialEval?: WebEvalReport;
  refinedGeneration?: WebsiteGenerationResult;
  refinedEval?: WebEvalReport;
}): string => {
  const lines: string[] = [];
  const finalGen = params.refinedGeneration ?? params.generation;

  lines.push(`Prodivix Generate [${params.llmLabel}]`);
  lines.push(`  Output:  ${params.outDir}`);
  lines.push(`  Entry:   ${finalGen.entryFile}`);
  lines.push(`  Summary: ${finalGen.summary}`);
  lines.push(`  Files (${params.writtenFiles.length}):`);
  for (const filePath of params.writtenFiles) {
    lines.push(`    - ${path.relative(params.outDir, filePath)}`);
  }

  if (params.initialEval && params.refinedEval) {
    const scoreDelta =
      params.refinedEval.overallScore - params.initialEval.overallScore;
    const sign = scoreDelta >= 0 ? '+' : '';
    lines.push('');
    lines.push(
      `  Auto-Fix Evaluation Delta: ${params.initialEval.overallScore} (${params.initialEval.grade}) -> ${params.refinedEval.overallScore} (${params.refinedEval.grade}) [${sign}${scoreDelta}]`
    );
    lines.push('  Before Auto-Fix:');
    lines.push(formatEvalSummary(params.initialEval));
    lines.push('  After Auto-Fix:');
    lines.push(formatEvalSummary(params.refinedEval));
  } else if (params.initialEval) {
    lines.push('');
    lines.push(formatEvalSummary(params.initialEval));
  }

  return lines.join('\n');
};
