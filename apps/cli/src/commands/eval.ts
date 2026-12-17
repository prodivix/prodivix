import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  evaluateWebsite as defaultEvaluateWebsite,
  loadRubricPack as defaultLoadRubricPack,
  renderHtmlReport as defaultRenderHtmlReport,
  type EvalOptions,
  type WebEvalReport,
} from '@prodivix/web-eval';
import { formatEvalSummary } from '../formatters.js';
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

/**
 * Executes `prodivix eval <target>`: resolves target(s), optionally loads an
 * external rubric pack and LLM client from env/flags, runs `@prodivix/web-eval`,
 * writes standalone HTML when `--out` is set, and emits terminal summary or JSON.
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

  const cwd = deps?.cwd ?? process.cwd();
  const stdout = deps?.io?.stdout ?? ((text: string) => console.log(text));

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

  if (options.json) {
    stdout(JSON.stringify(report, null, 2));
  } else {
    stdout(
      formatEvalSummary(report, {
        outPath: writtenHtmlPath,
        llmLabel: llm.label,
      })
    );
  }

  return report;
};
