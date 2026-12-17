import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  evaluateWebsite as defaultEvaluateWebsite,
  loadRubricPack as defaultLoadRubricPack,
  renderHtmlReport as defaultRenderHtmlReport,
  type EvalOptions,
  type WebEvalReport,
} from '@prodivix/web-eval';
import {
  evaluateEvalGates,
  formatEvalMarkdown,
  formatEvalSummary,
} from '../formatters.js';
import { resolveCliLlmClient, resolveEvalTarget } from '../target.js';
import type { CliDependencies, EvalCommandOptions } from '../types.js';

const parseAgenticSteps = (
  raw: number | string | undefined
): number | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const text = typeof raw === 'number' ? String(raw) : raw.trim();
  if (!/^\d+$/.test(text)) {
    throw new Error(
      `--agentic-steps must be a positive integer (received "${String(raw)}").`
    );
  }
  const parsed = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(
      `--agentic-steps must be a positive integer (received "${String(raw)}").`
    );
  }
  return parsed;
};

const parseMinScore = (
  raw: number | string | undefined
): number | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const text = typeof raw === 'number' ? String(raw) : raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) {
    throw new Error(
      `--min-score must be a number between 0 and 100 (received "${String(raw)}").`
    );
  }
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw new Error(
      `--min-score must be a number between 0 and 100 (received "${String(raw)}").`
    );
  }
  return parsed;
};

/**
 * Returns a copy of `WebEvalReport` with base64 screenshot payloads omitted so
 * CI JSON artifacts stay compact while preserving the `WebEvalReport` schema.
 */
export const stripReportScreenshots = (
  report: WebEvalReport
): WebEvalReport => {
  const sanitizedAgenticUx = report.agenticUx
    ? {
        ...report.agenticUx,
        steps: report.agenticUx.steps.map(
          ({
            beforeScreenshotBase64: _b,
            afterScreenshotBase64: _a,
            ...stepRest
          }) => stepRest
        ),
        violations: report.agenticUx.violations.map(
          ({
            beforeScreenshotBase64: _b,
            afterScreenshotBase64: _a,
            ...violationRest
          }) => violationRest
        ),
      }
    : undefined;

  return {
    ...report,
    screenshots: {},
    ...(sanitizedAgenticUx ? { agenticUx: sanitizedAgenticUx } : {}),
  };
};

/**
 * Executes `prodivix eval <target>`: resolves target(s), optionally loads an
 * external rubric pack and LLM client from env/flags, runs `@prodivix/web-eval`,
 * writes HTML/JSON/Markdown reports when requested, emits terminal summary or
 * JSON, and enforces optional `--min-score` / `--fail-on-blank` exit gates
 * after all report files are flushed to disk.
 */
export const executeEvalCommand = async (
  rawTarget: string,
  options: EvalCommandOptions,
  deps?: CliDependencies
): Promise<WebEvalReport> => {
  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new Error(
      '--prompt must be a non-empty description of the site intent.'
    );
  }

  const maxAgentSteps = parseAgenticSteps(options.agenticSteps);
  const minScore = parseMinScore(options.minScore);
  const failOnBlank = Boolean(options.failOnBlank);

  const cwd = deps?.cwd ?? process.cwd();
  const stdout = deps?.io?.stdout ?? ((text: string) => console.log(text));
  const stderr = deps?.io?.stderr ?? ((text: string) => console.error(text));

  const target = await resolveEvalTarget(rawTarget, cwd);
  const beforeTarget = options.before
    ? await resolveEvalTarget(options.before, cwd)
    : undefined;

  const llm = resolveCliLlmClient(
    {
      heuristicOnly: options.heuristicOnly,
      provider: options.provider,
      model: options.model,
      required: false,
    },
    deps
  );

  const evaluateWebsite = deps?.evaluateWebsite ?? defaultEvaluateWebsite;
  const renderHtmlReport = deps?.renderHtmlReport ?? defaultRenderHtmlReport;
  const loadRubricPack = deps?.loadRubricPack ?? defaultLoadRubricPack;

  const rubricPack = options.rubricDir?.trim()
    ? await loadRubricPack(path.resolve(cwd, options.rubricDir.trim()))
    : undefined;
  const chromiumExecutablePath = options.chromiumPath?.trim()
    ? path.resolve(cwd, options.chromiumPath.trim())
    : undefined;

  const runAgenticProbe = Boolean(options.agentic && llm.client);

  const evalOptions: EvalOptions = {
    prompt,
    target,
    ...(beforeTarget ? { beforeTarget } : {}),
    ...(options.editPrompt?.trim()
      ? { editPrompt: options.editPrompt.trim() }
      : {}),
    ...(llm.client ? { llmClient: llm.client } : {}),
    ...(runAgenticProbe ? { runAgenticProbe: true } : {}),
    ...(maxAgentSteps !== undefined ? { maxAgentSteps } : {}),
    ...(rubricPack ? { rubricPack } : {}),
    ...(chromiumExecutablePath ? { chromiumExecutablePath } : {}),
  };

  const report = await evaluateWebsite(evalOptions);

  let writtenHtmlPath: string | undefined;
  if (options.out?.trim()) {
    writtenHtmlPath = path.resolve(cwd, options.out.trim());
    await mkdir(path.dirname(writtenHtmlPath), { recursive: true });
    const html = renderHtmlReport(report);
    await writeFile(writtenHtmlPath, html, 'utf8');
  }

  let writtenJsonPath: string | undefined;
  if (options.jsonOut?.trim()) {
    writtenJsonPath = path.resolve(cwd, options.jsonOut.trim());
    await mkdir(path.dirname(writtenJsonPath), { recursive: true });
    const jsonPayload = options.includeScreenshots
      ? report
      : stripReportScreenshots(report);
    const jsonText = options.compactJson
      ? JSON.stringify(jsonPayload)
      : JSON.stringify(jsonPayload, null, 2);
    await writeFile(writtenJsonPath, `${jsonText}\n`, 'utf8');
  }

  let writtenMarkdownPath: string | undefined;
  if (options.markdownOut?.trim()) {
    writtenMarkdownPath = path.resolve(cwd, options.markdownOut.trim());
    await mkdir(path.dirname(writtenMarkdownPath), { recursive: true });
    const markdown = formatEvalMarkdown(report, {
      llmLabel: llm.label,
      targetLabel: rawTarget.trim(),
      minScore,
      failOnBlank,
    });
    await writeFile(writtenMarkdownPath, `${markdown}\n`, 'utf8');
  }

  if (options.json) {
    const jsonText = options.compactJson
      ? JSON.stringify(report)
      : JSON.stringify(report, null, 2);
    stdout(jsonText);
  } else {
    stdout(
      formatEvalSummary(report, {
        outPath: writtenHtmlPath,
        jsonOutPath: writtenJsonPath,
        markdownOutPath: writtenMarkdownPath,
        llmLabel: llm.label,
      })
    );
  }

  const gate = evaluateEvalGates(report, {
    minScore,
    failOnBlank,
  });
  if (!gate.passed) {
    stderr(`Eval gate failed: ${gate.reasons.join('; ')}.`);
    process.exitCode = 1;
  }

  return report;
};
