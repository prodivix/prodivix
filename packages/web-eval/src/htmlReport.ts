import type { EvalSeverity, WebEvalReport } from './types.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function pct(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

function scoreTone(score: number): string {
  if (score >= 85) return 'tone-good';
  if (score >= 65) return 'tone-warn';
  return 'tone-bad';
}

function severityTone(severity: EvalSeverity): string {
  if (severity === 'critical' || severity === 'serious') return 'tone-bad';
  if (severity === 'moderate') return 'tone-warn';
  return 'tone-neutral';
}

function renderScreenshotCard(
  title: string,
  base64: string | undefined
): string {
  if (!base64) return '';
  return `<figure class="shot-card">
    <figcaption>${escapeHtml(title)}</figcaption>
    <img src="data:image/png;base64,${escapeHtml(base64)}" alt="${escapeHtml(title)}" />
  </figure>`;
}

/**
 * Renders a self-contained, zero-dependency monochrome HTML evaluation report
 * with dark/light theme support, score cards, screenshots, bloat table,
 * WCAG breakdown, layout/edit-locality diff, and prioritized repair queue.
 */
export function renderHtmlReport(report: WebEvalReport): string {
  const shotCards = [
    renderScreenshotCard(
      'Desktop — Clean',
      report.screenshots.desktopCleanBase64
    ),
    renderScreenshotCard(
      'Desktop — Set-of-Mark (SoM)',
      report.screenshots.desktopSomBase64
    ),
    renderScreenshotCard(
      'Mobile — Clean',
      report.screenshots.mobileCleanBase64
    ),
    renderScreenshotCard(
      'Mobile — Set-of-Mark (SoM)',
      report.screenshots.mobileSomBase64
    ),
    renderScreenshotCard(
      'Edit Locality Spatial Diff',
      report.screenshots.editDiffBase64
    ),
  ]
    .filter(Boolean)
    .join('\n');

  const bloatRows = report.bloat.items
    .map((item) => {
      const clsTone =
        item.classification === 'unrequested-bloat' ||
        item.classification === 'fake-or-dead'
          ? 'tone-bad'
          : item.classification === 'meta-copy'
            ? 'tone-warn'
            : item.classification === 'necessary-support'
              ? 'tone-neutral'
              : 'tone-good';
      const metaBadge = item.metaCopyKind
        ? ` <span class="pill tone-warn">${escapeHtml(item.metaCopyKind)}</span>`
        : '';
      const ruleBadge = item.ruleRef
        ? ` <code>${escapeHtml(item.ruleRef)}</code>`
        : '';
      return `<tr>
        <td><code>${escapeHtml(item.markId)}</code></td>
        <td>${escapeHtml(item.label)}</td>
        <td><span class="pill ${clsTone}">${escapeHtml(item.classification)}</span>${metaBadge}</td>
        <td>${pct(item.areaRatio)}</td>
        <td>${escapeHtml(item.reason)}${ruleBadge}</td>
        <td><code>${escapeHtml(item.suggestedAction)}</code></td>
      </tr>`;
    })
    .join('\n');

  const axeRows = report.wcag.axeViolations
    .map(
      (v) => `<tr>
        <td><span class="pill ${severityTone(v.impact)}">${escapeHtml(v.impact)}</span></td>
        <td><code>${escapeHtml(v.id)}</code></td>
        <td>${escapeHtml(v.description)}</td>
        <td>${v.nodes.length}</td>
        <td>${escapeHtml(
          v.nodes
            .map((n) => n.markId ?? n.target[0] ?? '')
            .filter(Boolean)
            .slice(0, 3)
            .join(', ')
        )}</td>
      </tr>`
    )
    .join('\n');

  const semanticRows = report.wcag.semanticFindings
    .map(
      (f) => `<tr>
        <td><span class="pill ${severityTone(f.severity)}">${escapeHtml(f.severity)}</span></td>
        <td><code>${escapeHtml(f.markId ?? 'page')}</code></td>
        <td>${escapeHtml(f.criterion)}</td>
        <td>${escapeHtml(f.summary)}</td>
        <td>${escapeHtml(f.suggestion)}</td>
      </tr>`
    )
    .join('\n');

  const staticLayoutRows = report.layout.staticViolations
    .map(
      (v) => `<tr>
        <td><span class="pill ${severityTone(v.severity)}">${escapeHtml(v.severity)}</span></td>
        <td><code>${escapeHtml(v.viewport)}</code></td>
        <td><code>${escapeHtml(v.kind)}</code></td>
        <td>${escapeHtml(v.summary)}</td>
        <td>${escapeHtml(v.suggestion)}</td>
      </tr>`
    )
    .join('\n');

  const editLocalitySection = report.layout.editLocality
    ? `<section class="panel">
      <div class="panel-head">
        <h2>Edit Locality &amp; Spatial Diff</h2>
        <span class="pill ${scoreTone(report.layout.editLocality.editLocalityScore)}">Score ${report.layout.editLocality.editLocalityScore}/100</span>
      </div>
      <p class="meta-line"><strong>Edit instruction:</strong> ${escapeHtml(report.layout.editLocality.editPrompt)}</p>
      ${
        report.layout.editLocality.violations.length > 0
          ? `<h3>Unintended Shifts (${report.layout.editLocality.violations.length})</h3>
            <table>
              <thead><tr><th>Severity</th><th>Mark</th><th>Element</th><th>Δx / Δy</th><th>Reason</th></tr></thead>
              <tbody>
                ${report.layout.editLocality.violations
                  .map(
                    (v) => `<tr>
                      <td><span class="pill ${severityTone(v.severity)}">${escapeHtml(v.severity)}</span></td>
                      <td><code>${escapeHtml(v.markId ?? '-')}</code></td>
                      <td>${escapeHtml(v.label)}</td>
                      <td><code>${v.dx >= 0 ? '+' : ''}${v.dx}px, ${v.dy >= 0 ? '+' : ''}${v.dy}px</code></td>
                      <td>${escapeHtml(v.reason)}</td>
                    </tr>`
                  )
                  .join('\n')}
              </tbody>
            </table>`
          : '<p class="muted">No unintended positional shifts detected outside the edit scope.</p>'
      }
      <h3>All Changed Elements (${report.layout.editLocality.diffs.filter((d) => d.status !== 'unchanged').length})</h3>
      <table>
        <thead><tr><th>Element</th><th>Status</th><th>Δx</th><th>Δy</th><th>Δw</th><th>Δh</th><th>Shift</th></tr></thead>
        <tbody>
          ${report.layout.editLocality.diffs
            .filter((d) => d.status !== 'unchanged')
            .slice(0, 40)
            .map(
              (d) => `<tr>
                <td>${escapeHtml(d.label)} <code>${escapeHtml(d.afterMarkId ?? d.beforeMarkId ?? '')}</code></td>
                <td><code>${escapeHtml(d.status)}</code></td>
                <td>${d.dx}</td>
                <td>${d.dy}</td>
                <td>${d.dw}</td>
                <td>${d.dh}</td>
                <td>${d.shiftMagnitude}px</td>
              </tr>`
            )
            .join('\n')}
        </tbody>
      </table>
    </section>`
    : '';

  const agenticSection = report.agenticUx
    ? `<section class="panel">
      <div class="panel-head">
        <h2>Agentic Browser UX Walkthrough (Expect &rarr; Act &rarr; Observe &rarr; Judge)</h2>
        <span class="pill ${scoreTone(report.agenticUx.score)}">${report.agenticUx.score}/100 · ${report.agenticUx.violations.length} violation(s) / ${report.agenticUx.stepsExecuted} step(s)</span>
      </div>
      ${
        report.agenticUx.steps.length > 0
          ? `<table>
              <thead><tr><th>Step</th><th>Goal &amp; Pre-Action Expectation</th><th>Action</th><th>Physical Telemetry</th><th>Verdict</th><th>Explanation</th></tr></thead>
              <tbody>
                ${report.agenticUx.steps
                  .map((step) => {
                    const verdictTone =
                      step.verdict === 'matched' ? 'tone-good' : 'tone-bad';
                    const actionSummary = `${step.action.kind}${step.action.markId ? `(${step.action.markId})` : ''}${step.action.text ? ` "${step.action.text.slice(0, 32)}"` : ''}${step.action.key ? ` [${step.action.key}]` : ''}${step.action.viewport ? ` ${step.action.viewport.width}x${step.action.viewport.height}` : ''}`;
                    const telemetry = [
                      `DOM:${step.domChanged ? 'changed' : 'same'}`,
                      `URL:${step.urlChanged ? 'changed' : 'same'}`,
                      `Focus:${step.focusChanged ? 'changed' : 'same'}`,
                      `Shifts:${step.significantShifts.length}`,
                      ...(step.consoleErrorsAdded.length > 0
                        ? [`Errors:${step.consoleErrorsAdded.length}`]
                        : []),
                    ].join(' · ');
                    const badgeLabel =
                      step.verdict === 'matched'
                        ? 'matched'
                        : `${step.verdict}${step.violationKind ? ` · ${step.violationKind}` : ''}`;
                    return `<tr>
                      <td><code>#${step.step}</code></td>
                      <td><strong>${escapeHtml(step.goal)}</strong><br /><span class="muted">Expected: ${escapeHtml(step.expectedOutcome)}</span></td>
                      <td><code>${escapeHtml(actionSummary)}</code></td>
                      <td><code>${escapeHtml(telemetry)}</code></td>
                      <td><span class="pill ${verdictTone}">${escapeHtml(badgeLabel)}</span></td>
                      <td>${escapeHtml(step.explanation)}</td>
                    </tr>`;
                  })
                  .join('\n')}
              </tbody>
            </table>`
          : '<p class="muted">No interactive steps executed during agentic walkthrough.</p>'
      }
    </section>`
    : '';

  const repairRows = report.repairIssues
    .map(
      (issue) => `<tr>
        <td><span class="pill ${severityTone(issue.severity)}">${escapeHtml(issue.severity)}</span></td>
        <td><code>${escapeHtml(issue.category)}</code></td>
        <td>${escapeHtml(issue.summary)}</td>
        <td><code>${escapeHtml(issue.sourceHint ?? issue.pirNodeId ?? issue.selector ?? '-')}</code></td>
        <td>${escapeHtml(issue.suggestedAction ?? '')}</td>
      </tr>`
    )
    .join('\n');

  const overflowSummary = report.layout.overflowCheck
    .map(
      (o) =>
        `${escapeHtml(o.viewport)}: ${o.hasHorizontalOverflow ? `+${o.overflowPx}px overflow` : '0px'}`
    )
    .join(' · ');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Prodivix Web Eval Report — Grade ${escapeHtml(report.grade)} (${report.overallScore}/100)</title>
  <style>
    :root {
      --bg: #fafafa;
      --surface: #ffffff;
      --surface-subtle: #f4f4f5;
      --border: #e4e4e7;
      --text: #09090b;
      --muted: #52525b;
      --good-bg: #ecfdf5; --good-fg: #065f46; --good-bd: #a7f3d0;
      --warn-bg: #fffbeb; --warn-fg: #92400e; --warn-bd: #fde68a;
      --bad-bg: #fef2f2; --bad-fg: #991b1b; --bad-bd: #fecaca;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #09090b;
        --surface: #111113;
        --surface-subtle: #18181b;
        --border: #27272a;
        --text: #fafafa;
        --muted: #a1a1aa;
        --good-bg: #052e16; --good-fg: #6ee7b7; --good-bd: #065f46;
        --warn-bg: #451a03; --warn-fg: #fcd34d; --warn-bd: #92400e;
        --bad-bg: #450a0a; --bad-fg: #fca5a5; --bad-bd: #991b1b;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
    .container { max-width: 1280px; margin: 0 auto; padding: 28px 20px 64px; }
    header.hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 20px; padding: 24px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; margin-bottom: 20px; }
    .brand { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); font-weight: 600; }
    h1 { margin: 6px 0 10px; font-size: 24px; letter-spacing: -0.02em; }
    h2 { margin: 0; font-size: 17px; letter-spacing: -0.01em; }
    h3 { margin: 18px 0 8px; font-size: 14px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .meta-line { margin: 4px 0; font-size: 14px; color: var(--muted); }
    .meta-line strong { color: var(--text); }
    .grade-box { display: flex; align-items: center; gap: 16px; padding: 14px 20px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface-subtle); }
    .grade-letter { font-size: 40px; font-weight: 800; line-height: 1; }
    .grade-score { font-size: 14px; color: var(--muted); }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .card { padding: 18px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
    .card-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 600; }
    .card-value { font-size: 28px; font-weight: 700; margin: 6px 0; }
    .card-sub { font-size: 13px; color: var(--muted); }
    .panel { padding: 20px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; margin-bottom: 20px; overflow-x: auto; }
    .panel-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
    .shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
    .shot-card { margin: 0; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    .shot-card figcaption { padding: 10px 12px; font-size: 13px; font-weight: 600; border-bottom: 1px solid var(--border); }
    .shot-card img { display: block; width: 100%; height: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
    th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); background: var(--surface-subtle); }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; padding: 1px 5px; border-radius: 4px; background: var(--surface-subtle); }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid var(--border); white-space: nowrap; }
    .tone-good { background: var(--good-bg); color: var(--good-fg); border-color: var(--good-bd); }
    .tone-warn { background: var(--warn-bg); color: var(--warn-fg); border-color: var(--warn-bd); }
    .tone-bad { background: var(--bad-bg); color: var(--bad-fg); border-color: var(--bad-bd); }
    .tone-neutral { background: var(--surface-subtle); color: var(--muted); }
    .muted { color: var(--muted); font-size: 13px; }
  </style>
</head>
<body>
  <main class="container">
    <header class="hero">
      <div>
        <div class="brand">Prodivix v2 · Hybrid Browser + LLM Website Evaluator</div>
        <h1>Evaluation Report</h1>
        <p class="meta-line"><strong>Prompt:</strong> ${escapeHtml(report.prompt)}</p>
        ${report.editPrompt ? `<p class="meta-line"><strong>Edit Prompt:</strong> ${escapeHtml(report.editPrompt)}</p>` : ''}
        <p class="meta-line"><strong>Evaluated:</strong> ${escapeHtml(report.evaluatedAt)}${report.llmUsage ? ` · <strong>LLM Tokens:</strong> ${report.llmUsage.totalTokens}` : ' · <strong>Mode:</strong> Deterministic / Offline'}</p>
      </div>
      <div class="grade-box">
        <div class="grade-letter">${escapeHtml(report.grade)}</div>
        <div>
          <div class="pill ${scoreTone(report.overallScore)}">${report.overallScore} / 100</div>
          <div class="grade-score">Overall Quality</div>
        </div>
      </div>
    </header>

    <section class="cards">
      <article class="card">
        <div class="card-label">WCAG Accessibility</div>
        <div class="card-value">${report.wcag.score}/100</div>
        <div class="card-sub">Level: <strong>${escapeHtml(report.wcag.level)}</strong> · ${report.wcag.axeViolations.length} axe rule(s) · Focus visible ${pct(report.wcag.keyboardAudit.focusVisibleRatio)}</div>
      </article>
      <article class="card">
        <div class="card-label">Anti-Bloat / Signal</div>
        <div class="card-value">${report.bloat.score}/100</div>
        <div class="card-sub">Bloat: ${pct(report.bloat.bloatElementRatio)} elems (${pct(report.bloat.bloatAreaRatio)} area) · Dead UI: ${pct(report.bloat.deadControlRatio)} · Meta-copy: ${report.bloat.metaCopyCount} (${pct(report.bloat.metaCopyAreaRatio)}) (${escapeHtml(report.bloat.judgedBy)})</div>
      </article>
      <article class="card">
        <div class="card-label">Layout &amp; Positioning</div>
        <div class="card-value">${report.layout.score}/100</div>
        <div class="card-sub">Overlaps: ${report.layout.overlapCount} · Jumps: ${report.layout.interactionJumps.length}${report.layout.editLocality ? ` · Edit Locality: ${report.layout.editLocality.editLocalityScore}/100` : ''} (${escapeHtml(report.layout.judgedBy)})</div>
      </article>
      <article class="card">
        <div class="card-label">Runtime Health</div>
        <div class="card-value">${report.runtime.score}/100${report.runtime.blankRender ? ' <span class="pill tone-bad">BLANK RENDER</span>' : ''}</div>
        <div class="card-sub">Page errors: ${report.runtime.pageErrors.length} · Console: ${report.runtime.consoleErrors.length} · Failed reqs: ${report.runtime.failedRequests.length} · Broken imgs: ${report.runtime.brokenImages}</div>
      </article>
    </section>

    ${
      shotCards
        ? `<section class="panel">
      <div class="panel-head"><h2>Visual Captures &amp; Set-of-Mark Overlays</h2></div>
      <div class="shots">${shotCards}</div>
    </section>`
        : ''
    }

    <section class="panel">
      <div class="panel-head">
        <h2>Unrequested Elements &amp; Dead UI Audit (${report.bloat.items.length} marked)</h2>
        <span class="pill ${scoreTone(report.bloat.score)}">${report.bloat.score}/100</span>
      </div>
      ${
        bloatRows
          ? `<table>
        <thead><tr><th>Mark</th><th>Element</th><th>Class</th><th>Area</th><th>Reason</th><th>Action</th></tr></thead>
        <tbody>${bloatRows}</tbody>
      </table>`
          : '<p class="muted">No marked elements extracted.</p>'
      }
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>WCAG 2.2 Accessibility Audit</h2>
        <span class="pill ${scoreTone(report.wcag.score)}">${escapeHtml(report.wcag.level)} · ${report.wcag.score}/100</span>
      </div>
      <p class="meta-line"><strong>Keyboard:</strong> ${report.wcag.keyboardAudit.tabStepsTested} Tab step(s) · Focus visible ${pct(report.wcag.keyboardAudit.focusVisibleRatio)} · Trapped: ${report.wcag.keyboardAudit.trapped ? 'YES' : 'no'} · Undersized touch targets (&lt;24px): ${report.wcag.keyboardAudit.undersizedTouchTargets.length} · Skipped headings: ${escapeHtml(report.wcag.keyboardAudit.skippedHeadingLevels.join(', ') || 'none')}</p>
      ${
        axeRows
          ? `<h3>Automated axe-core Violations</h3>
            <table>
              <thead><tr><th>Impact</th><th>Rule</th><th>Description</th><th>Nodes</th><th>Sample Targets</th></tr></thead>
              <tbody>${axeRows}</tbody>
            </table>`
          : '<p class="muted">Zero automated axe-core WCAG violations.</p>'
      }
      ${
        semanticRows
          ? `<h3>Semantic Accessibility Findings</h3>
            <table>
              <thead><tr><th>Severity</th><th>Mark</th><th>Criterion</th><th>Summary</th><th>Suggestion</th></tr></thead>
              <tbody>${semanticRows}</tbody>
            </table>`
          : ''
      }
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>Layout &amp; Positional Expectations</h2>
        <span class="pill ${scoreTone(report.layout.score)}">${report.layout.score}/100</span>
      </div>
      <p class="meta-line"><strong>Viewport Overflow:</strong> ${overflowSummary}</p>
      ${
        staticLayoutRows
          ? `<table>
              <thead><tr><th>Severity</th><th>Viewport</th><th>Kind</th><th>Summary</th><th>Suggestion</th></tr></thead>
              <tbody>${staticLayoutRows}</tbody>
            </table>`
          : '<p class="muted">No static layout or responsive violations detected.</p>'
      }
    </section>

    ${editLocalitySection}

    ${agenticSection}

    <section class="panel">
      <div class="panel-head">
        <h2>Prioritized Repair Queue (${report.repairIssues.length})</h2>
      </div>
      ${
        repairRows
          ? `<table>
              <thead><tr><th>Severity</th><th>Category</th><th>Summary</th><th>Source / Selector</th><th>Suggested Action</th></tr></thead>
              <tbody>${repairRows}</tbody>
            </table>`
          : '<p class="muted">No repair issues generated — site passed all checks cleanly.</p>'
      }
    </section>
  </main>
</body>
</html>`;
}
