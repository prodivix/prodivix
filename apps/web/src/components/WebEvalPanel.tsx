import type { EvalIssueForRepair } from '@prodivix/ai';
import type {
  BloatItem,
  MetaCopyKind,
  WebEvalReport,
} from '@prodivix/web-eval';
import {
  PdxButton,
  PdxCard,
  PdxEmpty,
  PdxPanel,
  PdxProgress,
  PdxSpinner,
  PdxTag,
} from '@prodivix/ui';
import {
  Activity,
  Camera,
  Crosshair,
  LayoutGrid,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ScreenshotTabKey } from './PreviewStage';

export interface WebEvalPanelProps {
  report: WebEvalReport | null;
  usedLlmJudges: boolean;
  isEvaluating: boolean;
  isRefining: boolean;
  isPatching: boolean;
  hasBaseline: boolean;
  hasLiveLlm: boolean;
  runAgenticProbe: boolean;
  onChangeRunAgenticProbe: (enabled: boolean) => void;
  onRunEval: () => void;
  onPruneNode: (pirNodeId: string, label: string) => void;
  onInspectNode: (pirNodeId: string) => void;
  onAiFixAll: (issues: readonly EvalIssueForRepair[]) => void;
  onOpenScreenshot: (tab: ScreenshotTabKey) => void;
}

const scoreStatus = (
  score: number
): 'Success' | 'Warning' | 'Danger' | 'Default' => {
  if (score >= 85) return 'Success';
  if (score >= 65) return 'Warning';
  return 'Danger';
};

const formatPercent = (ratio: number): string =>
  `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;

const isFlaggedBloat = (item: BloatItem): boolean =>
  item.classification === 'unrequested-bloat' ||
  item.classification === 'fake-or-dead';

const isMetaCopyItem = (item: BloatItem): boolean =>
  item.classification === 'meta-copy';

const META_COPY_LABELS: Record<MetaCopyKind, string> = {
  'prompt-leakage': 'Prompt Leak',
  'tech-stack-leakage': 'Tech Leak',
  'tautological-subtitle': 'Tautology',
  'self-narration': 'Self-Narration',
};

export function WebEvalPanel({
  report,
  usedLlmJudges,
  isEvaluating,
  isRefining,
  isPatching,
  hasBaseline,
  hasLiveLlm,
  runAgenticProbe,
  onChangeRunAgenticProbe,
  onRunEval,
  onPruneNode,
  onInspectNode,
  onAiFixAll,
  onOpenScreenshot,
}: WebEvalPanelProps) {
  if (isEvaluating) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <PdxSpinner size="Large" ariaLabel="Evaluating page" />
        <h2 className="m-0 text-xs font-semibold text-(--text-primary)">
          Evaluating page...
        </h2>
        <p className="m-0 max-w-60 text-[11px] text-(--text-secondary)">
          Checking accessibility, bloat, meta-copy, and layout.
        </p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4">
        <PdxEmpty
          icon={<ShieldAlert size={24} />}
          title="Ready to audit"
          description={
            hasBaseline
              ? 'Compare against the selected baseline for layout shifts, accessibility, bloat, and meta-copy.'
              : 'Audit accessibility, unrequested elements, meta-copy leakage, and layout stability.'
          }
          action={
            <div className="flex flex-col items-center gap-2">
              <PdxButton
                variant="Primary"
                size="Small"
                icon={<Play size={12} />}
                onClick={onRunEval}
              >
                Run Evaluation
              </PdxButton>
              <button
                type="button"
                role="switch"
                aria-checked={runAgenticProbe && hasLiveLlm}
                disabled={!hasLiveLlm}
                onClick={() => onChangeRunAgenticProbe(!runAgenticProbe)}
                className={`inline-flex min-h-6 items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium ${
                  !hasLiveLlm
                    ? 'cursor-not-allowed border-(--border-subtle) bg-(--bg-canvas) text-(--text-muted)'
                    : runAgenticProbe
                      ? 'cursor-pointer border-(--border-strong) bg-(--accent-color) text-(--text-inverse)'
                      : 'cursor-pointer border-(--border-default) bg-(--bg-canvas) text-(--text-primary)'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full border ${
                    runAgenticProbe && hasLiveLlm
                      ? 'border-current bg-current'
                      : 'border-current bg-transparent'
                  }`}
                />
                <span>
                  Agentic UX Walkthrough
                  {!hasLiveLlm ? ' (requires API key)' : ''}
                </span>
              </button>
            </div>
          }
        />
      </div>
    );
  }

  const flaggedBloatItems = report.bloat.items.filter(isFlaggedBloat);
  const metaCopyItems = report.bloat.items.filter(isMetaCopyItem);
  const metaCopyCount = report.bloat.metaCopyCount ?? metaCopyItems.length;
  const metaCopyAreaRatio =
    report.bloat.metaCopyAreaRatio ??
    metaCopyItems.reduce((sum, item) => sum + item.areaRatio, 0);
  const overflowCount = report.layout.overflowCheck.filter(
    (item) => item.hasHorizontalOverflow
  ).length;
  const editLocality = report.layout.editLocality;

  return (
    <div className="studio-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
      <h2 className="sr-only">Evaluation Results</h2>

      <PdxCard variant="Bordered" padding="Small">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              aria-label={`Overall grade ${report.grade}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border-2 border-(--border-strong) bg-(--bg-raised) text-xl font-bold text-(--text-primary)"
            >
              {report.grade}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold text-(--text-primary)">
                  {Math.round(report.overallScore)} / 100
                </span>
                <PdxTag
                  size="Small"
                  color={usedLlmJudges ? 'Success' : 'Default'}
                  text={usedLlmJudges ? 'AI Judge' : 'Heuristic'}
                />
              </div>
              <div className="text-[11px] text-(--text-secondary)">
                {report.repairIssues.length} repair issue(s)
              </div>
            </div>
          </div>

          <PdxButton
            variant="Primary"
            size="Small"
            loading={isRefining}
            loadingText="Fixing..."
            disabled={report.repairIssues.length === 0}
            icon={<Sparkles size={12} />}
            onClick={() => onAiFixAll(report.repairIssues)}
          >
            AI Fix All Issues
          </PdxButton>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {report.screenshots.desktopSomBase64 && (
            <button
              type="button"
              onClick={() => onOpenScreenshot('desktopSom')}
              className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border border-(--border-default) bg-(--bg-panel) px-2 py-0.5 text-[11px] font-medium text-(--text-primary) hover:bg-(--bg-raised)"
            >
              <Camera size={11} aria-hidden="true" />
              View Set-of-Mark [M#]
            </button>
          )}
          {report.screenshots.editDiffBase64 && (
            <button
              type="button"
              onClick={() => onOpenScreenshot('editDiff')}
              className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border border-(--border-default) bg-(--bg-panel) px-2 py-0.5 text-[11px] font-medium text-(--text-primary) hover:bg-(--bg-raised)"
            >
              <LayoutGrid size={11} aria-hidden="true" />
              View Spatial Edit Diff
            </button>
          )}
        </div>
      </PdxCard>

      <div className="grid grid-cols-2 gap-2">
        <PdxCard variant="Bordered" padding="Small">
          <PdxProgress
            size="Small"
            label="WCAG 2.1/2.2"
            value={Math.round(report.wcag.score)}
            status={scoreStatus(report.wcag.score)}
          />
          <div className="mt-1.5 text-[11px] text-(--text-secondary)">
            {report.wcag.axeViolations.length} axe ·{' '}
            {formatPercent(report.wcag.keyboardAudit.focusVisibleRatio)} focus ·{' '}
            {report.wcag.keyboardAudit.undersizedTouchTargets.length} small
            targets
          </div>
        </PdxCard>

        <PdxCard variant="Bordered" padding="Small">
          <PdxProgress
            size="Small"
            label="Anti-Bloat"
            value={Math.round(report.bloat.score)}
            status={scoreStatus(report.bloat.score)}
          />
          <div className="mt-1.5 text-[11px] text-(--text-secondary)">
            {formatPercent(report.bloat.bloatElementRatio)} elems ·{' '}
            {formatPercent(report.bloat.bloatAreaRatio)} area ·{' '}
            {formatPercent(report.bloat.deadControlRatio)} dead ·{' '}
            {metaCopyCount} meta-copy ({formatPercent(metaCopyAreaRatio)})
          </div>
        </PdxCard>

        <PdxCard variant="Bordered" padding="Small">
          <PdxProgress
            size="Small"
            label="Layout"
            value={Math.round(report.layout.score)}
            status={scoreStatus(report.layout.score)}
          />
          <div className="mt-1.5 text-[11px] text-(--text-secondary)">
            {overflowCount} overflow · {report.layout.interactionJumps.length}{' '}
            jumps
            {editLocality
              ? ` · Locality ${Math.round(editLocality.editLocalityScore)}`
              : ''}
          </div>
        </PdxCard>

        <PdxCard variant="Bordered" padding="Small">
          <PdxProgress
            size="Small"
            label="Runtime"
            value={Math.round(report.runtime.score)}
            status={scoreStatus(report.runtime.score)}
          />
          <div className="mt-1.5 flex items-center gap-1 text-[11px] text-(--text-secondary)">
            <Activity size={11} aria-hidden="true" />
            <span>
              {report.runtime.consoleErrors.length +
                report.runtime.pageErrors.length}{' '}
              errors · {report.runtime.brokenImages} broken img
            </span>
          </div>
        </PdxCard>
      </div>

      <PdxPanel
        title={`Meta-Copy & Prompt Leakage (${metaCopyItems.length})`}
        variant="Bordered"
        padding="Small"
        collapsible
        defaultCollapsed={metaCopyItems.length === 0}
      >
        {metaCopyItems.length === 0 ? (
          <div className="py-1 text-xs text-(--text-secondary)">
            No prompt leakage, tech-stack copy, or tautological subtitles found.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {metaCopyItems.map((item) => (
              <div
                key={`meta-${item.markId}-${item.selector}`}
                className="flex flex-col gap-1.5 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="studio-mono rounded bg-(--bg-raised) px-1 text-[10px] font-semibold text-(--text-primary)">
                        {item.markId}
                      </span>
                      <span className="truncate text-xs font-medium text-(--text-primary)">
                        {item.label}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <PdxTag
                      size="Small"
                      color="Warning"
                      text={
                        item.metaCopyKind
                          ? META_COPY_LABELS[item.metaCopyKind]
                          : 'Meta-Copy'
                      }
                    />
                    <span className="studio-mono text-[10px] text-(--text-muted)">
                      {formatPercent(item.areaRatio)} area
                    </span>
                  </div>
                </div>

                <p className="m-0 text-[11px] text-(--text-secondary)">
                  {item.reason}
                </p>

                <div className="flex items-center gap-1.5">
                  {(() => {
                    const pirId = item.pirNodeId;
                    if (!pirId) return null;
                    return (
                      <>
                        <PdxButton
                          variant="Secondary"
                          tone="Danger"
                          size="Small"
                          disabled={isPatching}
                          icon={<Trash2 size={11} />}
                          onClick={() => onPruneNode(pirId, item.label)}
                        >
                          Prune
                        </PdxButton>
                        <button
                          type="button"
                          onClick={() => onInspectNode(pirId)}
                          className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border border-(--border-default) bg-(--bg-panel) px-2 py-0.5 text-[11px] text-(--text-secondary) hover:text-(--text-primary)"
                        >
                          <Crosshair size={11} aria-hidden="true" />
                          Inspect {pirId}
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </PdxPanel>

      <PdxPanel
        title={`Unrequested / Dead UI Elements (${flaggedBloatItems.length})`}
        variant="Bordered"
        padding="Small"
        collapsible
        defaultCollapsed={false}
      >
        {flaggedBloatItems.length === 0 ? (
          <div className="py-1 text-xs text-(--text-secondary)">
            No unrequested bloat or dead controls flagged.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {flaggedBloatItems.map((item) => (
              <div
                key={`${item.markId}-${item.selector}`}
                className="flex flex-col gap-1.5 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="studio-mono rounded bg-(--bg-raised) px-1 text-[10px] font-semibold text-(--text-primary)">
                        {item.markId}
                      </span>
                      <span className="truncate text-xs font-medium text-(--text-primary)">
                        {item.label}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <PdxTag
                      size="Small"
                      color={
                        item.classification === 'fake-or-dead'
                          ? 'Danger'
                          : 'Warning'
                      }
                      text={
                        item.classification === 'fake-or-dead'
                          ? 'Dead UI'
                          : 'AI Slop'
                      }
                    />
                    <span className="studio-mono text-[10px] text-(--text-muted)">
                      {formatPercent(item.areaRatio)} area
                    </span>
                  </div>
                </div>

                <p className="m-0 text-[11px] text-(--text-secondary)">
                  {item.reason}
                </p>

                <div className="flex items-center gap-1.5">
                  {(() => {
                    const pirId = item.pirNodeId;
                    if (!pirId) return null;
                    return (
                      <>
                        <PdxButton
                          variant="Secondary"
                          tone="Danger"
                          size="Small"
                          disabled={isPatching}
                          icon={<Trash2 size={11} />}
                          onClick={() => onPruneNode(pirId, item.label)}
                        >
                          Prune Element
                        </PdxButton>
                        <button
                          type="button"
                          onClick={() => onInspectNode(pirId)}
                          className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border border-(--border-default) bg-(--bg-panel) px-2 py-0.5 text-[11px] text-(--text-secondary) hover:text-(--text-primary)"
                        >
                          <Crosshair size={11} aria-hidden="true" />
                          Inspect {pirId}
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </PdxPanel>

      <PdxPanel
        title={`Accessibility (${report.wcag.axeViolations.length + report.wcag.semanticFindings.length})`}
        variant="Bordered"
        padding="Small"
        collapsible
        defaultCollapsed={
          report.wcag.axeViolations.length +
            report.wcag.semanticFindings.length ===
          0
        }
      >
        {report.wcag.axeViolations.length === 0 &&
        report.wcag.semanticFindings.length === 0 ? (
          <div className="py-1 text-xs text-(--text-secondary)">
            No accessibility violations found.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {report.wcag.axeViolations.map((violation) => (
              <div
                key={violation.id}
                className="flex flex-col gap-1 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="studio-mono text-[11px] font-semibold text-(--text-primary)">
                    {violation.id}
                  </span>
                  <PdxTag
                    size="Small"
                    color={
                      violation.impact === 'critical' ||
                      violation.impact === 'serious'
                        ? 'Danger'
                        : 'Warning'
                    }
                    text={violation.impact}
                  />
                </div>
                <p className="m-0 text-[11px] text-(--text-secondary)">
                  {violation.description} ({violation.nodes.length} node(s))
                </p>
              </div>
            ))}
            {report.wcag.semanticFindings.map((finding, index) => (
              <div
                key={`${finding.criterion}-${index}`}
                className="flex flex-col gap-1 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-(--text-primary)">
                    {finding.criterion}
                  </span>
                  <PdxTag
                    size="Small"
                    color="Warning"
                    text={finding.severity}
                  />
                </div>
                <p className="m-0 text-[11px] text-(--text-secondary)">
                  {finding.summary}
                </p>
              </div>
            ))}
          </div>
        )}
      </PdxPanel>

      <PdxPanel
        title={`Layout & Edit Locality (${(editLocality?.violations.length ?? 0) + report.layout.staticViolations.length + report.layout.interactionJumps.length})`}
        variant="Bordered"
        padding="Small"
        collapsible
        defaultCollapsed={false}
      >
        <div className="flex flex-col gap-2">
          {editLocality && (
            <div className="rounded border border-(--border-subtle) bg-(--bg-panel) p-2 text-[11px]">
              <div className="flex items-center justify-between gap-2 font-medium text-(--text-primary)">
                <span>Edit Locality Score</span>
                <span className="studio-mono">
                  {Math.round(editLocality.editLocalityScore)} / 100
                </span>
              </div>
              <div className="mt-0.5 text-(--text-secondary)">
                Edit: “{editLocality.editPrompt}”
              </div>
            </div>
          )}

          {editLocality?.violations.map((v, idx) => (
            <div
              key={`${v.label}-${idx}`}
              className="flex flex-col gap-1 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-(--text-primary)">
                  {v.label}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="studio-mono text-[10px] text-(--text-muted)">
                    dx:{Math.round(v.dx)} dy:{Math.round(v.dy)}px
                  </span>
                  <PdxTag
                    size="Small"
                    color={v.expectedByEdit ? 'Default' : 'Danger'}
                    text={v.expectedByEdit ? 'Expected' : 'Shift Regression'}
                  />
                </div>
              </div>
              <p className="m-0 text-[11px] text-(--text-secondary)">
                {v.reason}
              </p>
            </div>
          ))}

          {report.layout.staticViolations.map((v, idx) => (
            <div
              key={`${v.kind}-${idx}`}
              className="flex flex-col gap-1 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-(--text-primary)">
                  {v.viewport} · {v.kind}
                </span>
                <PdxTag size="Small" color="Warning" text={v.severity} />
              </div>
              <p className="m-0 text-[11px] text-(--text-secondary)">
                {v.summary}
              </p>
            </div>
          ))}

          {report.layout.interactionJumps.map((jump, idx) => (
            <div
              key={`${jump.triggerMarkId}-${idx}`}
              className="rounded border border-(--border-subtle) bg-(--bg-canvas) p-2 text-[11px] text-(--text-secondary)"
            >
              Clicking <strong>{jump.triggerLabel}</strong> shifted{' '}
              {jump.affectedCount} sibling node(s) by up to{' '}
              <span className="studio-mono">
                {Math.round(jump.maxShiftPx)}px
              </span>
              .
            </div>
          ))}

          {!editLocality &&
            report.layout.staticViolations.length === 0 &&
            report.layout.interactionJumps.length === 0 && (
              <div className="py-1 text-xs text-(--text-secondary)">
                No layout regressions detected.
              </div>
            )}
        </div>
      </PdxPanel>

      {report.agenticUx && (
        <PdxPanel
          title={`Agentic UX Walkthrough (${report.agenticUx.stepsExecuted} steps · ${Math.round(report.agenticUx.score)}/100)`}
          variant="Bordered"
          padding="Small"
          collapsible
          defaultCollapsed={false}
        >
          <div className="flex flex-col gap-2">
            {report.agenticUx.steps.map((step) => (
              <div
                key={step.step}
                className="flex flex-col gap-1 rounded border border-(--border-subtle) bg-(--bg-canvas) p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-(--text-primary)">
                    #{step.step} {step.goal}
                  </span>
                  <PdxTag
                    size="Small"
                    color={
                      step.verdict === 'matched'
                        ? 'Success'
                        : step.verdict === 'violation'
                          ? 'Danger'
                          : 'Warning'
                    }
                    text={step.verdict}
                  />
                </div>
                <div className="text-[11px] text-(--text-muted)">
                  Expected: {step.expectedOutcome}
                </div>
                <p className="m-0 text-[11px] text-(--text-secondary)">
                  {step.explanation}
                </p>
              </div>
            ))}
          </div>
        </PdxPanel>
      )}
    </div>
  );
}
