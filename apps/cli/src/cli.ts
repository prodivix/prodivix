import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Command } from 'commander';
import { sanitizeSecrets } from '@prodivix/ai';
import { executeEvalCommand } from './commands/eval.js';
import { executeGenerateCommand } from './commands/generate.js';
import { executeLiftCommand } from './commands/lift.js';
import { startMcpStdioServer } from './mcp/server.js';
import type {
  CliDependencies,
  EvalCommandOptions,
  GenerateCommandOptions,
  LiftCommandOptions,
  McpCommandOptions,
} from './types.js';

export { executeEvalCommand, stripReportScreenshots } from './commands/eval.js';
export {
  executeGenerateCommand,
  resolveSafeOutputFilePath,
} from './commands/generate.js';
export { executeLiftCommand } from './commands/lift.js';
export {
  MCP_TOOLS,
  createMcpServer,
  encodeMcpMessage,
  startMcpStdioServer,
  type JsonRpcError,
  type JsonRpcId,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type McpFraming,
  type McpServer,
  type McpServerOptions,
  type McpSkippedPatch,
  type McpToolCallResult,
  type McpToolDefinition,
} from './mcp/server.js';
export {
  PRODIVIX_EVAL_COMMENT_MARKER,
  evaluateEvalGates,
  formatEvalMarkdown,
  formatEvalSummary,
  formatGenerateSummary,
  formatLiftSummary,
  formatPercent,
  type EvalGateOptions,
  type EvalGateResult,
  type FormatEvalMarkdownOptions,
} from './formatters.js';
export {
  isSupportedProvider,
  resolveCliLlmClient,
  resolveEvalTarget,
} from './target.js';
export type {
  CliDependencies,
  CliIo,
  EvalCommandOptions,
  GenerateCommandOptions,
  GenerateCommandResult,
  LiftCommandOptions,
  McpCommandOptions,
  ResolvedCliLlm,
} from './types.js';

/**
 * Constructs the Commander program for Prodivix v2 (`eval`, `lift`, `generate`).
 * Accepts optional injected dependencies so command routing and output can be
 * unit-tested cleanly without spawning real browsers or network calls.
 */
export const createProgram = (deps?: CliDependencies): Command => {
  const program = new Command();

  program
    .name('prodivix')
    .description(
      'Prodivix v2 — Code-first AI website builder, Code->PIR inspector, and hybrid Browser + LLM evaluator'
    )
    .version('0.2.0');

  program
    .command('eval <target>')
    .description(
      'Evaluate a URL, HTML/TSX file, or static directory for WCAG, AI slop/bloat, layout expectation, and runtime health'
    )
    .requiredOption(
      '-p, --prompt <text>',
      'Original user prompt describing the intended website'
    )
    .option(
      '--before <target>',
      'Optional pre-edit URL, file, or directory for Edit Locality spatial diff'
    )
    .option(
      '--edit-prompt <text>',
      'Edit instruction describing intended changes between --before and <target>'
    )
    .option(
      '-o, --out <report.html>',
      'Write a standalone HTML evaluation report'
    )
    .option(
      '--json-out <file>',
      'Write WebEvalReport JSON (omits base64 screenshots unless --include-screenshots is set)'
    )
    .option(
      '--markdown-out <file>',
      'Write a GitHub-Flavored Markdown summary report (sticky PR comment & Step Summary format)'
    )
    .option(
      '--include-screenshots',
      'Include base64 screenshot payloads in --json-out output'
    )
    .option(
      '--compact-json',
      'Emit single-line compact JSON for --json-out and --json'
    )
    .option(
      '--min-score <0..100>',
      'Fail with exit code 1 (after writing reports) if overallScore is below this threshold'
    )
    .option(
      '--fail-on-blank',
      'Fail with exit code 1 (after writing reports) if a blank render is detected'
    )
    .option('--json', 'Output the full WebEvalReport as JSON')
    .option(
      '--heuristic-only',
      'Skip LLM/VLM judges and run deterministic browser + heuristic evaluation only'
    )
    .option(
      '--agentic',
      'Run Expect->Act->Observe->Judge agentic browser UX walkthrough (requires an active LLM client)'
    )
    .option(
      '--agentic-steps <n>',
      'Maximum interaction steps for --agentic walkthrough (positive integer)'
    )
    .option(
      '--rubric-dir <path>',
      'Optional directory containing external Markdown UX rubric files (points/*.md, examples/*.md)'
    )
    .option(
      '--chromium-path <path>',
      'Optional custom Chromium/Chrome executable path for Playwright probes'
    )
    .option(
      '--provider <kind>',
      'LLM provider override (openai | anthropic | gemini | openai-compatible | mock)'
    )
    .option('--model <name>', 'LLM model override')
    .action(async (target: string, opts: EvalCommandOptions) => {
      await executeEvalCommand(target, opts, deps);
    });

  program
    .command('lift <file>')
    .description(
      'Progressively lift a React/TSX or HTML file to PIR and inspect coverage, outline, and suspected no-op handlers'
    )
    .option('--json', 'Output the PirDocument as JSON')
    .option(
      '--instrument <outFile>',
      'Write a data-pir-id instrumented copy of the source file'
    )
    .action(async (file: string, opts: LiftCommandOptions) => {
      await executeLiftCommand(file, opts, deps);
    });

  program
    .command('generate')
    .description(
      'Generate a clean React/TSX or HTML website into an output directory with optional eval and auto-fix loop'
    )
    .requiredOption(
      '-p, --prompt <text>',
      'Prompt describing the website to build'
    )
    .requiredOption(
      '-o, --out <dir>',
      'Directory where generated files are written'
    )
    .option(
      '-f, --format <format>',
      'Output format: react-tsx or html',
      'react-tsx'
    )
    .option('--eval', 'Run hybrid browser evaluation on the generated website')
    .option(
      '--auto-fix',
      'Evaluate the generated website and run eval-guided refinement automatically'
    )
    .option(
      '--provider <kind>',
      'LLM provider override (openai | anthropic | gemini | openai-compatible | mock)'
    )
    .option('--model <name>', 'LLM model override')
    .action(async (opts: GenerateCommandOptions) => {
      await executeGenerateCommand(opts, deps);
    });

  program
    .command('mcp')
    .description(
      'Start a standard stdio MCP JSON-RPC 2.0 server exposing Prodivix website eval, PIR lifting/patching, and rubric loading tools'
    )
    .option(
      '--rubric-dir <path>',
      'Default Markdown UX rubric pack directory used by MCP eval/rubric tools'
    )
    .option(
      '--chromium-path <path>',
      'Default Chromium/Chrome executable path used by MCP Playwright probes'
    )
    .action(async (opts: McpCommandOptions) => {
      await startMcpStdioServer({
        defaultRubricDir: opts.rubricDir,
        defaultChromiumPath: opts.chromiumPath,
        deps,
      });
    });

  return program;
};

const collectSecretsFromEnv = (
  env: Record<string, string | undefined>
): Array<string | undefined> => [
  env.PRODIVIX_LLM_API_KEY,
  env.OPENAI_API_KEY,
  env.ANTHROPIC_API_KEY,
  env.GEMINI_API_KEY,
  env.GOOGLE_API_KEY,
];

/**
 * Parses argv and runs the requested Prodivix CLI command, sanitizing any
 * credential values from error diagnostics before reporting to stderr.
 */
export const runCli = async (
  argv: readonly string[] = process.argv,
  deps?: CliDependencies
): Promise<void> => {
  const program = createProgram(deps);
  const stderr = deps?.io?.stderr ?? ((text: string) => console.error(text));
  const env = deps?.env ?? process.env;

  try {
    await program.parseAsync([...argv]);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const safeMessage = sanitizeSecrets(rawMessage, collectSecretsFromEnv(env));
    stderr(`Error: ${safeMessage}`);
    process.exitCode = 1;
  }
};

export const cli = runCli;

const isDirectEntrypoint = (): boolean => {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(entry);
  } catch {
    return false;
  }
};

if (isDirectEntrypoint()) {
  await runCli(process.argv);
}
