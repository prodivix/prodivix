import path from 'node:path';
import type { WebsiteGenerationResult } from '@prodivix/ai';
import type { PirDocument } from '@prodivix/code-pir';
import type { WebEvalReport } from '@prodivix/web-eval';

export const PRODIVIX_EVAL_COMMENT_MARKER = '<!-- prodivix-web-eval-report -->';

export interface EvalGateOptions {
  minScore?: number;
  failOnBlank?: boolean;
}

export interface EvalGateResult {
  passed: boolean;
  minScore?: number;
  failOnBlank: boolean;
  reasons: string[];
}

export interface FormatEvalMarkdownOptions {
  llmLabel?: string;
  targetLabel?: string;
  minScore?: number;
  failOnBlank?: boolean;
  maxFindings?: number;
}

export const formatPercent = (ratio: number): string => {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return `${(clamped * 100).toFixed(1)}%`;
};

const resolveMetaCopyMetrics = (
  report: WebEvalReport
): { count: number; areaRatio: number } => {
  const count =
    typeof report.bloat.metaCopyCount === 'number'
      ? report.bloat.metaCopyCount
      : report.bloat.items.filter((item) => item.classification === 'meta-copy')
          .length;
  const areaRatio =
    typeof report.bloat.metaCopyAreaRatio === 'number'
      ? report.bloat.metaCopyAreaRatio
      : report.bloat.items
          .filter((item) => item.classification === 'meta-copy')
          .reduce((sum, item) => sum + item.areaRatio, 0);
  return { count, areaRatio };
};

/**
 * Removes ANSI CSI/OSC terminal escape sequences (such as Playwright dim/color
 * error formatting) without using control-character regex literals.
 */
const stripAnsiEscapeSequences = (value: string): string => {
  let result = '';
  let i = 0;
  while (i < value.length) {
    if (value.charCodeAt(i) === 0x1b) {
      const next = value.charCodeAt(i + 1);
      // CSI sequence: ESC [ ... final byte in 0x40..0x7E
      if (next === 0x5b) {
        i += 2;
        while (i < value.length) {
          const code = value.charCodeAt(i);
          i += 1;
          if (code >= 0x40 && code <= 0x7e) {
            break;
          }
        }
        continue;
      }
      // OSC sequence: ESC ] ... BEL (0x07) or ST (ESC \)
      if (next === 0x5d) {
        i += 2;
        while (i < value.length) {
          const code = value.charCodeAt(i);
          if (code === 0x07) {
            i += 1;
            break;
          }
          if (code === 0x1b && value.charCodeAt(i + 1) === 0x5c) {
            i += 2;
            break;
          }
          i += 1;
        }
        continue;
      }
      i += 2;
      continue;
    }
    result += value[i]!;
    i += 1;
  }
  return result;
};

const normalizeInlineText = (value: string, maxLen = 180): string => {
  const collapsed = stripAnsiEscapeSequences(value)
    .replace(/\s+/gu, ' ')
    .trim();
  if (collapsed.length <= maxLen) {
    return collapsed;
  }
  return `${collapsed.slice(0, Math.max(1, maxLen - 3))}...`;
};

const escapeMarkdownCell = (value: string): string =>
  normalizeInlineText(value, 240).replaceAll('|', '\\|');

const escapeInlineCode = (value: string): string =>
  normalizeInlineText(value, 160).replaceAll('`', "'");

/**
 * Evaluates CLI/CI pass/fail quality gates (`--min-score` and `--fail-on-blank`)
 * against a completed `WebEvalReport`.
 */
export const evaluateEvalGates = (
  report: WebEvalReport,
  options?: EvalGateOptions
): EvalGateResult => {
  const minScore = options?.minScore;
  const failOnBlank = Boolean(options?.failOnBlank);
  const reasons: string[] = [];

  if (failOnBlank && report.runtime.blankRender === true) {
    reasons.push('Blank render detected (0 visible UI elements)');
  }
  if (
    minScore !== undefined &&
    Number.isFinite(minScore) &&
    report.overallScore < minScore
  ) {
    reasons.push(
      `Overall score ${report.overallScore}/100 is below minimum threshold ${minScore}/100`
    );
  }

  return {
    passed: reasons.length === 0,
    ...(minScore !== undefined ? { minScore } : {}),
    failOnBlank,
    reasons,
  };
};

export const formatEvalSummary = (
  report: WebEvalReport,
  options?: {
    outPath?: string;
    jsonOutPath?: string;
    markdownOutPath?: string;
    llmLabel?: string;
  }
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
  const { count: metaCopyCount, areaRatio: metaCopyAreaRatio } =
    resolveMetaCopyMetrics(report);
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
  const blankPart = report.runtime.blankRender ? ' | BLANK RENDER' : '';
  lines.push(
    `  Runtime: ${report.runtime.score}/100 | console errors: ${report.runtime.consoleErrors.length} | page errors: ${report.runtime.pageErrors.length} | failed requests: ${report.runtime.failedRequests.length} | broken images: ${report.runtime.brokenImages}${blankPart}`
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
  if (options?.jsonOutPath) {
    lines.push(`  JSON Report: ${options.jsonOutPath}`);
  }
  if (options?.markdownOutPath) {
    lines.push(`  Markdown Report: ${options.markdownOutPath}`);
  }

  return lines.join('\n');
};

const collectTopFindings = (
  report: WebEvalReport,
  maxFindings: number
): { bullets: string[]; totalCount: number } => {
  const wcagBullets: string[] = [];
  for (const v of report.wcag.axeViolations) {
    wcagBullets.push(
      `**[WCAG/${v.impact}]** \`${escapeInlineCode(v.id)}\`: ${normalizeInlineText(v.description)} (${v.nodes.length} node(s))`
    );
  }
  const kb = report.wcag.keyboardAudit;
  if (kb.trapped) {
    wcagBullets.push(
      '**[WCAG/critical]** Keyboard focus trap detected during Tab navigation.'
    );
  }
  if (kb.tabStepsTested > 0 && kb.focusVisibleRatio < 0.85) {
    wcagBullets.push(
      `**[WCAG/serious]** Low keyboard focus visibility (${formatPercent(kb.focusVisibleRatio)} across ${kb.tabStepsTested} Tab step(s)).`
    );
  }
  if (kb.skippedHeadingLevels.length > 0) {
    wcagBullets.push(
      `**[WCAG/moderate]** Skipped heading level(s): ${kb.skippedHeadingLevels.map((s) => `\`${escapeInlineCode(s)}\``).join(', ')}.`
    );
  }
  if (kb.undersizedTouchTargets.length > 0) {
    const sample = kb.undersizedTouchTargets[0]!;
    wcagBullets.push(
      `**[WCAG/moderate]** ${kb.undersizedTouchTargets.length} undersized touch target(s) (<24x24px), e.g. \`${escapeInlineCode(sample.selector)}\` (${sample.width}x${sample.height}px).`
    );
  }
  for (const finding of report.wcag.semanticFindings) {
    wcagBullets.push(
      `**[WCAG/${finding.severity}]** \`${escapeInlineCode(finding.criterion)}\`: ${normalizeInlineText(finding.summary)}`
    );
  }

  const metaCopyBullets: string[] = [];
  const deadUiBullets: string[] = [];
  const bloatBullets: string[] = [];
  for (const item of report.bloat.items) {
    const label = normalizeInlineText(item.label, 80);
    const reason = normalizeInlineText(item.reason, 140);
    if (item.classification === 'meta-copy') {
      const kindTag = item.metaCopyKind ? `/${item.metaCopyKind}` : '';
      metaCopyBullets.push(
        `**[Meta-Copy${kindTag}]** \`${escapeInlineCode(item.markId)}\` "${label}" (${formatPercent(item.areaRatio)} area): ${reason}`
      );
    } else if (item.classification === 'fake-or-dead') {
      deadUiBullets.push(
        `**[Dead UI]** \`${escapeInlineCode(item.markId)}\` "${label}": ${reason}`
      );
    } else if (item.classification === 'unrequested-bloat') {
      bloatBullets.push(
        `**[AI Slop]** \`${escapeInlineCode(item.markId)}\` "${label}" (${formatPercent(item.areaRatio)} area): ${reason}`
      );
    }
  }

  const layoutBullets: string[] = [];
  const overflowEntries = report.layout.overflowCheck.filter(
    (entry) => entry.hasHorizontalOverflow
  );
  if (overflowEntries.length > 0) {
    const summary = overflowEntries
      .map((entry) => `${entry.viewport} (+${Math.round(entry.overflowPx)}px)`)
      .join(', ');
    layoutBullets.push(
      `**[Layout/responsive]** Horizontal overflow detected on ${summary}.`
    );
  }
  if (report.layout.overlapCount > 0) {
    layoutBullets.push(
      `**[Layout/overlap]** ${report.layout.overlapCount} overlapping element pair(s) detected.`
    );
  }
  for (const jump of report.layout.interactionJumps) {
    layoutBullets.push(
      `**[Layout/jump]** Clicking "${normalizeInlineText(jump.triggerLabel, 60)}" (\`${escapeInlineCode(jump.triggerMarkId)}\`) shifted ${jump.affectedCount} sibling(s) up to ${Math.round(jump.maxShiftPx)}px.`
    );
  }
  for (const violation of report.layout.staticViolations) {
    layoutBullets.push(
      `**[Layout/${violation.severity}/${violation.kind}]** (${escapeInlineCode(violation.viewport)}) ${normalizeInlineText(violation.summary)}`
    );
  }
  if (report.layout.editLocality) {
    for (const shift of report.layout.editLocality.violations) {
      if (shift.expectedByEdit) {
        continue;
      }
      const dx = `${shift.dx >= 0 ? '+' : ''}${shift.dx}px`;
      const dy = `${shift.dy >= 0 ? '+' : ''}${shift.dy}px`;
      layoutBullets.push(
        `**[Edit Locality/${shift.severity}]** "${normalizeInlineText(shift.label, 60)}" shifted (${dx}, ${dy}): ${normalizeInlineText(shift.reason, 120)}`
      );
    }
  }

  const agenticBullets: string[] = [];
  if (report.agenticUx) {
    for (const violation of report.agenticUx.violations) {
      const severity = violation.severity ?? 'moderate';
      const kind = violation.violationKind ?? 'other';
      agenticBullets.push(
        `**[Agentic/${severity}/${kind}]** Step ${violation.step}: ${normalizeInlineText(violation.explanation)}`
      );
    }
  }

  const runtimeBullets: string[] = [];
  for (const pageErr of report.runtime.pageErrors.slice(0, 3)) {
    runtimeBullets.push(
      `**[Runtime/critical]** Uncaught page error: ${normalizeInlineText(pageErr)}`
    );
  }
  if (report.runtime.brokenImages > 0) {
    runtimeBullets.push(
      `**[Runtime/serious]** ${report.runtime.brokenImages} broken image(s) failed to load.`
    );
  }
  for (const consoleErr of report.runtime.consoleErrors.slice(0, 2)) {
    runtimeBullets.push(
      `**[Runtime/serious]** Console error: ${normalizeInlineText(consoleErr)}`
    );
  }
  for (const failedReq of report.runtime.failedRequests.slice(0, 2)) {
    runtimeBullets.push(
      `**[Runtime/moderate]** Failed request: ${normalizeInlineText(failedReq)}`
    );
  }

  const buckets = [
    wcagBullets,
    metaCopyBullets,
    deadUiBullets,
    bloatBullets,
    layoutBullets,
    agenticBullets,
    runtimeBullets,
  ].filter((bucket) => bucket.length > 0);

  const totalCount = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
  const selected: string[] = [];
  let cursor = 0;

  while (selected.length < maxFindings) {
    let addedInPass = false;
    for (const bucket of buckets) {
      if (cursor < bucket.length && selected.length < maxFindings) {
        selected.push(bucket[cursor]!);
        addedInPass = true;
      }
    }
    if (!addedInPass) {
      break;
    }
    cursor += 1;
  }

  return { bullets: selected, totalCount };
};

/**
 * Formats a `WebEvalReport` as crisp GitHub-Flavored Markdown starting with
 * the sticky PR comment marker (`<!-- prodivix-web-eval-report -->`), suitable
 * for `--markdown-out`, `$GITHUB_STEP_SUMMARY`, and sticky PR comments.
 */
export const formatEvalMarkdown = (
  report: WebEvalReport,
  options?: FormatEvalMarkdownOptions
): string => {
  const modeLabel = options?.llmLabel ?? report.bloat.judgedBy;
  const maxFindings = options?.maxFindings ?? 10;
  const { count: metaCopyCount, areaRatio: metaCopyAreaRatio } =
    resolveMetaCopyMetrics(report);

  const lines: string[] = [
    PRODIVIX_EVAL_COMMENT_MARKER,
    `## Prodivix Web Eval — Grade ${report.grade} (${report.overallScore}/100)`,
    '',
  ];

  const metaParts: string[] = [];
  if (options?.targetLabel?.trim()) {
    metaParts.push(`**Target:** \`${escapeInlineCode(options.targetLabel)}\``);
  }
  metaParts.push(`**Mode:** \`${escapeInlineCode(modeLabel)}\``);
  metaParts.push(`**Evaluated:** \`${escapeInlineCode(report.evaluatedAt)}\``);
  lines.push(metaParts.join(' · '));
  lines.push('');

  if (report.runtime.blankRender === true) {
    const visibleText = report.runtime.visibleTextLength ?? 0;
    const renderedCount = report.runtime.renderedElementCount ?? 0;
    lines.push('> [!CAUTION]');
    lines.push(
      `> **Blank Render Detected:** Page rendered with ${renderedCount} visible UI element(s) and ${visibleText} visible text character(s) (${report.runtime.failedRequests.length} failed request(s), ${report.runtime.pageErrors.length} page error(s)). Check asset base paths, mount errors, or missing root content.`
    );
    lines.push('');
  }

  const kb = report.wcag.keyboardAudit;
  const trappedNote = kb.trapped ? ', **TRAPPED**' : '';
  const wcagDetails = `Level \`${report.wcag.level}\` · ${report.wcag.axeViolations.length} axe violation(s) · focus visible ${formatPercent(kb.focusVisibleRatio)}${trappedNote} · ${kb.skippedHeadingLevels.length} heading skip(s) · ${kb.undersizedTouchTargets.length} undersized target(s)`;

  const bloatDetails = `Bloat: ${formatPercent(report.bloat.bloatElementRatio)} elem / ${formatPercent(report.bloat.bloatAreaRatio)} area · Dead controls: ${formatPercent(report.bloat.deadControlRatio)} · Meta-copy: ${metaCopyCount} (${formatPercent(metaCopyAreaRatio)} area)`;

  const overflowViewports = report.layout.overflowCheck
    .filter((entry) => entry.hasHorizontalOverflow)
    .map((entry) => `${entry.viewport}(+${Math.round(entry.overflowPx)}px)`);
  const overflowSummary =
    overflowViewports.length > 0 ? overflowViewports.join(', ') : 'none';
  const editLocalityPart = report.layout.editLocality
    ? ` · Edit locality: ${report.layout.editLocality.editLocalityScore}/100 (${report.layout.editLocality.violations.filter((v) => !v.expectedByEdit).length} unexpected)`
    : '';
  const layoutDetails = `Overflow: ${overflowSummary} · Overlaps: ${report.layout.overlapCount} · Jumps: ${report.layout.interactionJumps.length} · Static issues: ${report.layout.staticViolations.length}${editLocalityPart}`;

  const blankTag = report.runtime.blankRender ? ' · **BLANK RENDER**' : '';
  const runtimeDetails = `Console errors: ${report.runtime.consoleErrors.length} · Page errors: ${report.runtime.pageErrors.length} · Failed requests: ${report.runtime.failedRequests.length} · Broken images: ${report.runtime.brokenImages}${blankTag}`;

  lines.push('| Dimension | Score | Key Metrics |');
  lines.push('| --- | ---: | --- |');
  lines.push(
    `| **Overall** | **${report.overallScore}/100** | Grade **${report.grade}** · ${report.repairIssues.length} repair issue(s) |`
  );
  lines.push(
    `| **WCAG 2.1/2.2** | ${report.wcag.score}/100 | ${escapeMarkdownCell(wcagDetails)} |`
  );
  lines.push(
    `| **Anti-Bloat / AI Slop** | ${report.bloat.score}/100 | ${escapeMarkdownCell(bloatDetails)} |`
  );
  lines.push(
    `| **Layout & Expectation** | ${report.layout.score}/100 | ${escapeMarkdownCell(layoutDetails)} |`
  );
  lines.push(
    `| **Runtime Health** | ${report.runtime.score}/100 | ${escapeMarkdownCell(runtimeDetails)} |`
  );
  if (report.agenticUx) {
    const agenticDetails = `${report.agenticUx.stepsExecuted} step(s) executed · ${report.agenticUx.violations.length} violation(s)`;
    lines.push(
      `| **Agentic UX** | ${report.agenticUx.score}/100 | ${escapeMarkdownCell(agenticDetails)} |`
    );
  }
  lines.push('');

  const { bullets, totalCount } = collectTopFindings(report, maxFindings);
  lines.push('### Top Findings');
  lines.push('');
  if (bullets.length === 0) {
    lines.push(
      '- No WCAG, Meta-Copy, Dead UI, Layout, Runtime, or Agentic issues detected.'
    );
  } else {
    for (const bullet of bullets) {
      lines.push(`- ${bullet}`);
    }
    if (totalCount > bullets.length) {
      lines.push('');
      lines.push(
        `_…and ${totalCount - bullets.length} additional finding(s). Inspect the HTML/JSON report artifact for the complete breakdown._`
      );
    }
  }
  lines.push('');

  const gate = evaluateEvalGates(report, {
    minScore: options?.minScore,
    failOnBlank: options?.failOnBlank,
  });

  lines.push('---');
  if (!gate.passed) {
    lines.push(`**Gate Result: FAIL** — ${gate.reasons.join('; ')}.`);
  } else {
    const activeCriteria: string[] = [];
    if (gate.minScore !== undefined && gate.minScore > 0) {
      activeCriteria.push(`min-score >= ${gate.minScore}`);
    }
    if (gate.failOnBlank) {
      activeCriteria.push('fail-on-blank');
    }
    if (activeCriteria.length > 0) {
      lines.push(
        `**Gate Result: PASS** — Overall ${report.overallScore}/100 (Grade ${report.grade}) meets thresholds (${activeCriteria.join(', ')}).`
      );
    } else {
      lines.push(
        `**Gate Result: PASS** — Overall ${report.overallScore}/100 (Grade ${report.grade}); no fail threshold configured.`
      );
    }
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
