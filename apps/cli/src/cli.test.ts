import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  LlmClient,
  LlmConfig,
  WebsiteGenerationResult,
} from '@prodivix/ai';
import type { PirDocument } from '@prodivix/code-pir';
import type {
  EvalOptions,
  EvalRubricPack,
  WebEvalReport,
} from '@prodivix/web-eval';
import {
  createProgram,
  resolveCliLlmClient,
  resolveEvalTarget,
  resolveSafeOutputFilePath,
  runCli,
} from './cli.js';
import type { CliDependencies } from './types.js';

const tempDirs: string[] = [];

const makeTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prodivix-cli-test-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(async () => {
  process.exitCode = 0;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

const createMockLlm = (config: LlmConfig): LlmClient => ({
  config,
  complete: async () => {
    throw new Error('Unexpected complete() call in CLI unit test');
  },
  completeJson: async () => {
    throw new Error('Unexpected completeJson() call in CLI unit test');
  },
});

const makeSamplePirDoc = (sourcePath: string): PirDocument => ({
  version: 1,
  sourcePath,
  framework: 'react-tsx',
  componentName: 'PricingPage',
  rootIds: ['n1'],
  nodes: {
    n1: {
      id: 'n1',
      kind: 'element',
      parentId: null,
      children: ['n2'],
      span: {
        start: 0,
        end: 120,
        startLine: 1,
        startColumn: 1,
        endLine: 6,
        endColumn: 10,
      },
      role: 'main',
      tag: 'main',
      props: {},
      dynamicProps: [],
      events: [],
    },
    n2: {
      id: 'n2',
      kind: 'element',
      parentId: 'n1',
      children: [],
      span: {
        start: 20,
        end: 80,
        startLine: 3,
        startColumn: 5,
        endLine: 3,
        endColumn: 65,
      },
      role: 'button',
      tag: 'button',
      text: 'Dead Action',
      props: {},
      dynamicProps: [],
      events: [
        {
          name: 'onClick',
          isSuspectedNoop: true,
          preview: '() => {}',
        },
      ],
    },
  },
  stats: {
    totalNodes: 2,
    elementCount: 2,
    componentCount: 0,
    codeIslandCount: 0,
    liftCoverageRatio: 1,
    interactiveCount: 1,
    suspectedNoopHandlerCount: 1,
  },
  warnings: [],
});

const makeSampleReport = (
  overrides?: Partial<WebEvalReport>
): WebEvalReport => ({
  version: 1,
  evaluatedAt: '2026-12-17T00:00:00.000Z',
  prompt: 'Minimal SaaS pricing page',
  overallScore: 78,
  grade: 'C',
  wcag: {
    score: 84,
    level: 'warn',
    axeViolations: [
      {
        id: 'color-contrast',
        impact: 'serious',
        description: 'Elements must meet minimum color contrast ratio',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
        nodes: [{ target: ['.badge'], html: '<span class="badge">NEW</span>' }],
      },
    ],
    keyboardAudit: {
      tabStepsTested: 8,
      focusVisibleRatio: 0.75,
      trapped: false,
      skippedHeadingLevels: ['h1 -> h3'],
      undersizedTouchTargets: [
        { markId: 'M4', selector: '.tiny-btn', width: 18, height: 18 },
      ],
    },
    semanticFindings: [],
  },
  bloat: {
    score: 64,
    bloatElementRatio: 0.25,
    bloatAreaRatio: 0.18,
    deadControlRatio: 0.333,
    metaCopyCount: 2,
    metaCopyAreaRatio: 0.06,
    judgedBy: 'heuristic',
    items: [
      {
        markId: 'M2',
        selector: '.testimonials',
        pirNodeId: 'n9',
        label: 'Trusted by 10,000+ Teams',
        bbox: { x: 0, y: 400, width: 1200, height: 240 },
        areaRatio: 0.18,
        classification: 'unrequested-bloat',
        reason: 'Prompt did not ask for testimonials.',
        suggestedAction: 'remove',
      },
    ],
  },
  layout: {
    score: 82,
    judgedBy: 'heuristic',
    overflowCheck: [
      { viewport: 'desktop', hasHorizontalOverflow: false, overflowPx: 0 },
      { viewport: 'mobile', hasHorizontalOverflow: true, overflowPx: 24 },
    ],
    overlapCount: 0,
    interactionJumps: [],
    editLocality: {
      editPrompt: 'Update hero headline only',
      editLocalityScore: 88,
      diffs: [],
      violations: [
        {
          markId: 'M1',
          pirNodeId: 'n3',
          label: 'Header Nav',
          expectedByEdit: false,
          severity: 'moderate',
          reason: 'Header shifted unexpectedly by 28px',
          dx: 0,
          dy: 28,
        },
      ],
    },
    staticViolations: [],
  },
  runtime: {
    score: 100,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    brokenImages: 0,
  },
  markedElements: [],
  screenshots: {},
  repairIssues: [
    {
      category: 'bloat',
      severity: 'serious',
      summary: 'Remove unrequested testimonials block',
      pirNodeId: 'n9',
    },
  ],
  ...overrides,
});

describe('resolveEvalTarget', () => {
  it('resolves http and https URLs', async () => {
    expect(await resolveEvalTarget('https://example.com/pricing')).toEqual({
      kind: 'url',
      url: 'https://example.com/pricing',
    });
    expect(await resolveEvalTarget('http://127.0.0.1:5173')).toEqual({
      kind: 'url',
      url: 'http://127.0.0.1:5173',
    });
  });

  it('resolves HTML files, TSX/JSX files, and directories', async () => {
    const dir = await makeTempDir();
    const htmlPath = path.join(dir, 'index.html');
    const tsxPath = path.join(dir, 'App.tsx');
    const jsxPath = path.join(dir, 'Card.jsx');
    const siteDir = path.join(dir, 'dist-site');

    await writeFile(htmlPath, '<!doctype html><main>Hello</main>', 'utf8');
    await writeFile(
      tsxPath,
      'export default function App() { return <main />; }',
      'utf8'
    );
    await writeFile(
      jsxPath,
      'export default function Card() { return <section />; }',
      'utf8'
    );
    await mkdir(siteDir, { recursive: true });

    expect(await resolveEvalTarget('index.html', dir)).toEqual({
      kind: 'html',
      html: '<!doctype html><main>Hello</main>',
      sourcePath: htmlPath,
    });
    expect(await resolveEvalTarget('App.tsx', dir)).toEqual({
      kind: 'tsx',
      source: 'export default function App() { return <main />; }',
      sourcePath: tsxPath,
    });
    expect(await resolveEvalTarget('Card.jsx', dir)).toEqual({
      kind: 'tsx',
      source: 'export default function Card() { return <section />; }',
      sourcePath: jsxPath,
    });
    expect(await resolveEvalTarget('dist-site', dir)).toEqual({
      kind: 'directory',
      dirPath: siteDir,
    });
  });

  it('rejects unsupported extensions and missing paths', async () => {
    const dir = await makeTempDir();
    const mdPath = path.join(dir, 'notes.md');
    await writeFile(mdPath, '# notes', 'utf8');

    await expect(resolveEvalTarget('notes.md', dir)).rejects.toThrow(
      /Unsupported target file extension/
    );
    await expect(resolveEvalTarget('missing.html', dir)).rejects.toThrow(
      /does not exist/
    );
    await expect(resolveEvalTarget('   ', dir)).rejects.toThrow(/non-empty/);
  });
});

describe('resolveCliLlmClient', () => {
  it('skips LLM creation when --heuristic-only is set even with env key', () => {
    const createClient = vi.fn(createMockLlm);
    const resolved = resolveCliLlmClient(
      { heuristicOnly: true },
      {
        env: { OPENAI_API_KEY: 'sk-test-key' },
        createLlmClient: createClient,
      }
    );
    expect(resolved.client).toBeUndefined();
    expect(resolved.label).toBe('heuristic-only');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('applies --provider and --model overrides and rejects unsupported providers', () => {
    const resolveConfig = vi.fn(
      (env?: Record<string, string | undefined>): LlmConfig | null => ({
        provider:
          (env?.PRODIVIX_LLM_PROVIDER as LlmConfig['provider']) ?? 'openai',
        model: env?.PRODIVIX_LLM_MODEL ?? 'gpt-4.1',
        apiKey: env?.ANTHROPIC_API_KEY,
      })
    );
    const createClient = vi.fn(createMockLlm);

    const resolved = resolveCliLlmClient(
      { provider: 'anthropic', model: 'claude-sonnet-4-5' },
      {
        env: { ANTHROPIC_API_KEY: 'sk-ant-test' },
        resolveLlmConfigFromEnv: resolveConfig,
        createLlmClient: createClient,
      }
    );
    expect(resolved.provider).toBe('anthropic');
    expect(resolved.model).toBe('claude-sonnet-4-5');
    expect(resolved.client).toBeDefined();

    expect(() =>
      resolveCliLlmClient({ provider: 'unknown-provider' }, { env: {} })
    ).toThrow(/Unsupported provider/);
  });

  it('throws when required is true and no provider is configured', () => {
    expect(() =>
      resolveCliLlmClient(
        { required: true },
        {
          env: {},
          resolveLlmConfigFromEnv: () => null,
        }
      )
    ).toThrow(/No LLM provider configured/);
  });
});

describe('prodivix eval command', () => {
  it('evaluates target + --before edit locality, writes HTML report, and prints summary', async () => {
    const dir = await makeTempDir();
    await writeFile(
      path.join(dir, 'before.html'),
      '<main>Before</main>',
      'utf8'
    );
    await writeFile(path.join(dir, 'after.html'), '<main>After</main>', 'utf8');

    const report = makeSampleReport();
    const evaluateWebsite = vi.fn(async (_opts: EvalOptions) => report);
    const renderHtmlReport = vi.fn(
      () => '<html><body>Eval Report</body></html>'
    );
    const stdoutLines: string[] = [];

    const deps: CliDependencies = {
      cwd: dir,
      env: { OPENAI_API_KEY: 'sk-should-be-ignored-in-heuristic-mode' },
      io: {
        stdout: (line) => stdoutLines.push(line),
        stderr: () => {},
      },
      evaluateWebsite,
      renderHtmlReport,
    };

    const program = createProgram(deps).exitOverride();
    await program.parseAsync([
      'node',
      'prodivix',
      'eval',
      'after.html',
      '--prompt',
      'Minimal SaaS pricing page',
      '--before',
      'before.html',
      '--edit-prompt',
      'Update hero headline only',
      '--out',
      'reports/eval.html',
      '--heuristic-only',
    ]);

    expect(evaluateWebsite).toHaveBeenCalledTimes(1);
    const callArg = evaluateWebsite.mock.calls[0]?.[0];
    expect(callArg?.prompt).toBe('Minimal SaaS pricing page');
    expect(callArg?.target.kind).toBe('html');
    expect(callArg?.beforeTarget?.kind).toBe('html');
    expect(callArg?.editPrompt).toBe('Update hero headline only');
    expect(callArg?.llmClient).toBeUndefined();

    const writtenHtml = await readFile(
      path.join(dir, 'reports/eval.html'),
      'utf8'
    );
    expect(writtenHtml).toBe('<html><body>Eval Report</body></html>');

    const output = stdoutLines.join('\n');
    expect(output).toContain('Overall 78/100 (Grade C)');
    expect(output).toContain('WCAG:    84/100');
    expect(output).toContain('bloat elements: 25.0%');
    expect(output).toContain('viewport area: 18.0%');
    expect(output).toContain('dead controls: 33.3%');
    expect(output).toContain('meta-copy: 2 (6.0% area)');
    expect(output).toContain('edit locality: 88/100 (1 unexpected shifts)');
  });

  it('wires --rubric-dir and --chromium-path into evaluateWebsite', async () => {
    const dir = await makeTempDir();
    const rubricPack: EvalRubricPack = {
      name: 'custom-ux-rubric',
      dirPath: path.join(dir, 'rubrics'),
      rules: [],
      examples: [],
    };
    const loadRubricPack = vi.fn(async () => rubricPack);
    const evaluateWebsite = vi.fn(async (_opts: EvalOptions) =>
      makeSampleReport()
    );

    const program = createProgram({
      cwd: dir,
      env: {},
      io: { stdout: () => {}, stderr: () => {} },
      resolveLlmConfigFromEnv: () => null,
      loadRubricPack,
      evaluateWebsite,
    }).exitOverride();

    await program.parseAsync([
      'node',
      'prodivix',
      'eval',
      'https://example.com',
      '--prompt',
      'Docs site',
      '--rubric-dir',
      'rubrics',
      '--chromium-path',
      'browsers/chrome',
    ]);

    expect(loadRubricPack).toHaveBeenCalledWith(path.join(dir, 'rubrics'));
    const callArg = evaluateWebsite.mock.calls[0]?.[0];
    expect(callArg?.rubricPack).toEqual(rubricPack);
    expect(callArg?.chromiumExecutablePath).toBe(
      path.join(dir, 'browsers', 'chrome')
    );
  });

  it('emits valid JSON when --json is passed', async () => {
    const report = makeSampleReport({ overallScore: 95, grade: 'A' });
    const stdoutLines: string[] = [];

    const program = createProgram({
      env: {},
      io: { stdout: (line) => stdoutLines.push(line), stderr: () => {} },
      resolveLlmConfigFromEnv: () => null,
      evaluateWebsite: async () => report,
    }).exitOverride();

    await program.parseAsync([
      'node',
      'prodivix',
      'eval',
      'https://example.com',
      '--prompt',
      'Docs homepage',
      '--json',
    ]);

    const parsed = JSON.parse(stdoutLines.join('\n')) as WebEvalReport;
    expect(parsed.overallScore).toBe(95);
    expect(parsed.grade).toBe('A');
  });

  it('wires --agentic and --agentic-steps and formats Agentic walkthrough summary', async () => {
    const report = makeSampleReport({
      agenticUx: {
        stepsExecuted: 3,
        score: 70,
        steps: [],
        violations: [
          {
            step: 2,
            goal: 'Close sidebar panel',
            expectedOutcome: 'Sidebar collapses without moving main input',
            action: { kind: 'click', markId: 'M3' },
            executed: true,
            domChanged: true,
            urlChanged: false,
            focusChanged: false,
            consoleErrorsAdded: [],
            significantShifts: [],
            verdict: 'violation',
            violationKind: 'unexpected-element-jump',
            severity: 'serious',
            explanation: 'Mascot badge teleported onto prompt input box',
          },
        ],
      },
    });

    const evaluateWebsite = vi.fn(async (_opts: EvalOptions) => report);
    const stdoutLines: string[] = [];

    const program = createProgram({
      env: { OPENAI_API_KEY: 'sk-agentic-test' },
      io: { stdout: (line) => stdoutLines.push(line), stderr: () => {} },
      resolveLlmConfigFromEnv: () => ({
        provider: 'openai',
        model: 'gpt-4.1',
        apiKey: 'sk-agentic-test',
      }),
      createLlmClient: createMockLlm,
      evaluateWebsite,
    }).exitOverride();

    await program.parseAsync([
      'node',
      'prodivix',
      'eval',
      'https://example.com',
      '--prompt',
      'Workspace app',
      '--agentic',
      '--agentic-steps',
      '4',
    ]);

    expect(evaluateWebsite).toHaveBeenCalledTimes(1);
    const callArg = evaluateWebsite.mock.calls[0]?.[0];
    expect(callArg?.runAgenticProbe).toBe(true);
    expect(callArg?.maxAgentSteps).toBe(4);
    expect(callArg?.llmClient).toBeDefined();

    const output = stdoutLines.join('\n');
    expect(output).toContain('Agentic: 70/100 | steps: 3 | violations: 1');
    expect(output).toContain(
      '[step 2 serious/unexpected-element-jump] Mascot badge teleported onto prompt input box'
    );
  });

  it('rejects non-positive or non-integer --agentic-steps', async () => {
    const program = createProgram({
      env: {},
      io: { stdout: () => {}, stderr: () => {} },
      evaluateWebsite: vi.fn(async () => makeSampleReport()),
    }).exitOverride();

    await expect(
      program.parseAsync([
        'node',
        'prodivix',
        'eval',
        'https://example.com',
        '--prompt',
        'Test',
        '--agentic',
        '--agentic-steps',
        '0',
      ])
    ).rejects.toThrow(/--agentic-steps must be a positive integer/);
  });
});

describe('prodivix lift command', () => {
  it('lifts source file, reports coverage + no-op handlers, and writes --instrument output', async () => {
    const dir = await makeTempDir();
    const tsxPath = path.join(dir, 'Pricing.tsx');
    await writeFile(
      tsxPath,
      'export default function Pricing() { return <button onClick={() => {}}>Buy</button>; }',
      'utf8'
    );

    const sampleDoc = makeSamplePirDoc(tsxPath);
    const stdoutLines: string[] = [];

    const program = createProgram({
      cwd: dir,
      io: { stdout: (line) => stdoutLines.push(line), stderr: () => {} },
      liftCodeToPir: vi.fn(() => sampleDoc),
      serializePirForLlm: vi.fn(
        () => '[n1] <main>\n  [n2] <button> "Dead Action" [NOOP]'
      ),
      instrumentSourceWithPirIds: vi.fn(
        () =>
          'export default function Pricing() { return <button data-pir-id="n2" onClick={() => {}}>Buy</button>; }'
      ),
    }).exitOverride();

    await program.parseAsync([
      'node',
      'prodivix',
      'lift',
      'Pricing.tsx',
      '--instrument',
      'out/Pricing.instrumented.tsx',
    ]);

    const instrumented = await readFile(
      path.join(dir, 'out/Pricing.instrumented.tsx'),
      'utf8'
    );
    expect(instrumented).toContain('data-pir-id="n2"');

    const output = stdoutLines.join('\n');
    expect(output).toContain('Coverage: 100.0%');
    expect(output).toContain('suspected no-op handlers: 1');
    expect(output).toContain('[n2] <button> onClick (L3): () => {}');
    expect(output).toContain('[n1] <main>');
  });

  it('outputs raw PirDocument JSON when --json is passed', async () => {
    const dir = await makeTempDir();
    const htmlPath = path.join(dir, 'page.html');
    await writeFile(htmlPath, '<main><h1>Hi</h1></main>', 'utf8');

    const sampleDoc = makeSamplePirDoc(htmlPath);
    const stdoutLines: string[] = [];

    const program = createProgram({
      cwd: dir,
      io: { stdout: (line) => stdoutLines.push(line), stderr: () => {} },
      liftCodeToPir: () => sampleDoc,
      serializePirForLlm: () => '[n1] <main>',
    }).exitOverride();

    await program.parseAsync([
      'node',
      'prodivix',
      'lift',
      'page.html',
      '--json',
    ]);

    const parsed = JSON.parse(stdoutLines.join('\n')) as PirDocument;
    expect(parsed.stats.totalNodes).toBe(2);
    expect(parsed.componentName).toBe('PricingPage');
  });
});

describe('prodivix generate command', () => {
  it('generates files, evaluates, auto-fixes via refineWebsiteFromEval, and re-evaluates', async () => {
    const dir = await makeTempDir();
    const initialGen: WebsiteGenerationResult = {
      entryFile: 'index.html',
      summary: 'Initial pricing page',
      files: [{ path: 'index.html', content: '<main>Initial</main>' }],
      usage: { inputTokens: 100, outputTokens: 200, totalTokens: 300 },
      latencyMs: 50,
    };
    const refinedGen: WebsiteGenerationResult = {
      entryFile: 'index.html',
      summary: 'Refined pricing page without bloat',
      files: [{ path: 'index.html', content: '<main>Refined Clean</main>' }],
      usage: { inputTokens: 120, outputTokens: 180, totalTokens: 300 },
      latencyMs: 45,
    };

    const beforeReport = makeSampleReport({ overallScore: 72, grade: 'C' });
    const afterReport = makeSampleReport({
      overallScore: 94,
      grade: 'A',
      repairIssues: [],
    });

    const generateWebsite = vi.fn(async () => initialGen);
    const refineWebsiteFromEval = vi.fn(async () => refinedGen);
    const evaluateWebsite = vi
      .fn<NonNullable<CliDependencies['evaluateWebsite']>>()
      .mockResolvedValueOnce(beforeReport)
      .mockResolvedValueOnce(afterReport);
    const stdoutLines: string[] = [];

    const program = createProgram({
      cwd: dir,
      env: { OPENAI_API_KEY: 'sk-live-secret' },
      io: { stdout: (line) => stdoutLines.push(line), stderr: () => {} },
      resolveLlmConfigFromEnv: () => ({
        provider: 'openai',
        model: 'gpt-4.1',
        apiKey: 'sk-live-secret',
      }),
      createLlmClient: createMockLlm,
      generateWebsite,
      refineWebsiteFromEval,
      evaluateWebsite,
      liftCodeToPir: (src, opts) => makeSamplePirDoc(opts?.sourcePath ?? src),
      serializePirForLlm: () => '[n1] <main>',
    }).exitOverride();

    await program.parseAsync([
      'node',
      'prodivix',
      'generate',
      '--prompt',
      'Minimal SaaS pricing page',
      '--out',
      'generated-site',
      '--format',
      'html',
      '--eval',
      '--auto-fix',
    ]);

    expect(generateWebsite).toHaveBeenCalledTimes(1);
    expect(refineWebsiteFromEval).toHaveBeenCalledTimes(1);
    expect(evaluateWebsite).toHaveBeenCalledTimes(2);
    expect(evaluateWebsite.mock.calls[1]?.[0]?.beforeTarget).toBeDefined();

    const finalContent = await readFile(
      path.join(dir, 'generated-site/index.html'),
      'utf8'
    );
    expect(finalContent).toBe('<main>Refined Clean</main>');

    const output = stdoutLines.join('\n');
    expect(output).toContain(
      'Auto-Fix Evaluation Delta: 72 (C) -> 94 (A) [+22]'
    );
    expect(output).not.toContain('sk-live-secret');
  });

  it('guards against path traversal in generated file paths', () => {
    const outDir = path.resolve(os.tmpdir(), 'prodivix-safe-out');
    expect(() => resolveSafeOutputFilePath(outDir, '../escape.tsx')).toThrow(
      /escapes output directory/
    );
    expect(() => resolveSafeOutputFilePath(outDir, '/etc/passwd')).toThrow(
      /must be relative/
    );
    expect(resolveSafeOutputFilePath(outDir, 'src/App.tsx')).toBe(
      path.join(outDir, 'src', 'App.tsx')
    );
  });
});

describe('runCli error sanitization', () => {
  it('redacts API keys from error messages written to stderr', async () => {
    const stderrLines: string[] = [];
    const secret = 'sk-super-secret-value-999';

    await runCli(
      ['node', 'prodivix', 'eval', 'https://example.com', '-p', 'Test'],
      {
        env: { OPENAI_API_KEY: secret },
        io: {
          stdout: () => {},
          stderr: (line) => stderrLines.push(line),
        },
        resolveLlmConfigFromEnv: () => ({
          provider: 'openai',
          model: 'gpt-4.1',
          apiKey: secret,
        }),
        createLlmClient: createMockLlm,
        evaluateWebsite: async () => {
          throw new Error(`Upstream failed with token ${secret}`);
        },
      }
    );

    expect(process.exitCode).toBe(1);
    const errOut = stderrLines.join('\n');
    expect(errOut).not.toContain(secret);
    expect(errOut).toContain('Upstream failed with token');
  });
});
