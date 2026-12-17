import { PassThrough } from 'node:stream';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type {
  EvalOptions,
  EvalRubricPack,
  WebEvalReport,
} from '@prodivix/web-eval';
import {
  createMcpServer,
  encodeMcpMessage,
  startMcpStdioServer,
  type JsonRpcResponse,
  type McpToolCallResult,
} from './server.js';

const makeRubricPack = (dirPath: string): EvalRubricPack => ({
  name: 'ux-quality-pack',
  dirPath,
  rules: [
    {
      id: 'no-meta-copy',
      title: 'No Prompt Leakage',
      kind: 'point',
      sourcePath: path.join(dirPath, 'points', 'no-meta-copy.md'),
      summary: 'Do not surface developer constraints to end users.',
      bullets: ['Avoid tech-stack buzzwords in end-user copy.'],
    },
  ],
  examples: [
    {
      id: 'bad-eyebrow',
      title: 'Tech Stack Eyebrow Anti-Pattern',
      kind: 'example',
      sourcePath: path.join(dirPath, 'examples', 'bad-eyebrow.md'),
      summary: 'Bad eyebrow printing React 19 + Tailwind.',
      bullets: ['Replace with domain-relevant heading or remove.'],
    },
  ],
});

const makeSampleEvalReport = (): WebEvalReport => ({
  version: 1,
  evaluatedAt: '2026-12-17T00:00:00.000Z',
  prompt: 'Minimal task manager',
  overallScore: 81,
  grade: 'B',
  wcag: {
    score: 90,
    level: 'pass',
    axeViolations: [],
    keyboardAudit: {
      tabStepsTested: 5,
      focusVisibleRatio: 1,
      trapped: false,
      skippedHeadingLevels: [],
      undersizedTouchTargets: [],
    },
    semanticFindings: [],
  },
  bloat: {
    score: 72,
    bloatElementRatio: 0.1,
    bloatAreaRatio: 0.05,
    deadControlRatio: 0,
    metaCopyCount: 2,
    metaCopyAreaRatio: 0.08,
    judgedBy: 'heuristic',
    items: [
      {
        markId: 'M2',
        selector: '.eyebrow',
        pirNodeId: 'n3',
        label: 'LOCAL-FIRST · REACT 19 · TAILWIND',
        bbox: { x: 20, y: 20, width: 320, height: 24 },
        areaRatio: 0.04,
        classification: 'meta-copy',
        metaCopyKind: 'tech-stack-leakage',
        reason: 'Surfaces implementation stack to end users.',
        suggestedAction: 'remove',
      },
    ],
  },
  layout: {
    score: 88,
    judgedBy: 'heuristic',
    overflowCheck: [
      { viewport: 'desktop', hasHorizontalOverflow: false, overflowPx: 0 },
    ],
    overlapCount: 0,
    interactionJumps: [],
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
  screenshots: {
    desktopCleanBase64: 'AAA_HUGE_BASE64_SCREENSHOT_PAYLOAD',
    desktopSomBase64: 'BBB_HUGE_SOM_PAYLOAD',
  },
  agenticUx: {
    stepsExecuted: 1,
    score: 90,
    steps: [
      {
        step: 1,
        goal: 'Add a task',
        expectedOutcome: 'Task appears in list',
        action: { kind: 'click', markId: 'M4' },
        executed: true,
        domChanged: true,
        urlChanged: false,
        focusChanged: true,
        consoleErrorsAdded: [],
        significantShifts: [],
        verdict: 'matched',
        explanation: 'Task added cleanly.',
        beforeScreenshotBase64: 'STEP_BEFORE_BASE64',
        afterScreenshotBase64: 'STEP_AFTER_BASE64',
      },
    ],
    violations: [],
  },
  repairIssues: [],
});

const parseToolResultJson = (
  response: JsonRpcResponse | null
): Record<string, unknown> => {
  expect(response).not.toBeNull();
  expect(response?.error).toBeUndefined();
  const result = response?.result as McpToolCallResult;
  expect(result.isError).not.toBe(true);
  const text = result.content[0]?.text ?? '';
  return JSON.parse(text) as Record<string, unknown>;
};

describe('createMcpServer protocol handling', () => {
  it('handles initialize, notifications/initialized, ping, tools/list, and unknown methods', async () => {
    const server = createMcpServer();

    const init = await server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    expect(init).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'prodivix', version: '0.2.0' },
      },
    });

    const notif = await server.handleMessage({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notif).toBeNull();

    const ping = await server.handleMessage({
      jsonrpc: '2.0',
      id: 'p1',
      method: 'ping',
    });
    expect(ping).toEqual({ jsonrpc: '2.0', id: 'p1', result: {} });

    const list = await server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const tools = (list?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      'prodivix_eval_website',
      'prodivix_lift_code_to_pir',
      'prodivix_patch_pir_source',
      'prodivix_load_rubric_pack',
    ]);

    const unknownMethod = await server.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/unknown',
    });
    expect(unknownMethod?.error?.code).toBe(-32601);
  });

  it('handles unknown tool and invalid tools/call params cleanly', async () => {
    const server = createMcpServer();

    const missingName = await server.handleMessage({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {},
    });
    expect(missingName?.error?.code).toBe(-32602);

    const unknownTool = await server.handleMessage({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'prodivix_nonexistent', arguments: {} },
    });
    const result = unknownTool?.result as McpToolCallResult;
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('Unknown tool');
  });
});

describe('MCP PIR & rubric tools', () => {
  it('executes prodivix_lift_code_to_pir and prodivix_patch_pir_source end-to-end', async () => {
    const server = createMcpServer();
    const tsxSource = [
      'export default function Hero() {',
      '  return (',
      '    <main className="p-8">',
      '      <h1>Old Title</h1>',
      '      <section>',
      '        <p>Unrequested testimonials</p>',
      '      </section>',
      '      <button onClick={() => {}}>Dead</button>',
      '    </main>',
      '  );',
      '}',
    ].join('\n');

    const liftResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: {
        name: 'prodivix_lift_code_to_pir',
        arguments: {
          source: tsxSource,
          sourcePath: 'Hero.tsx',
        },
      },
    });
    const liftData = parseToolResultJson(liftResp);
    const stats = liftData.stats as {
      totalNodes: number;
      suspectedNoopHandlerCount: number;
    };
    expect(stats.totalNodes).toBeGreaterThanOrEqual(5);
    expect(stats.suspectedNoopHandlerCount).toBe(1);
    expect(typeof liftData.outline).toBe('string');

    const doc = liftData.doc as {
      nodes: Record<
        string,
        { id: string; kind: string; tag?: string; children: string[] }
      >;
    };
    const h1Node = Object.values(doc.nodes).find(
      (node) => node.kind === 'element' && node.tag === 'h1'
    );
    const sectionNode = Object.values(doc.nodes).find(
      (node) => node.kind === 'element' && node.tag === 'section'
    );
    const pNode = Object.values(doc.nodes).find(
      (node) => node.kind === 'element' && node.tag === 'p'
    );
    expect(h1Node).toBeDefined();
    expect(sectionNode).toBeDefined();
    expect(pNode).toBeDefined();

    const patchResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: {
        name: 'prodivix_patch_pir_source',
        arguments: {
          source: tsxSource,
          sourcePath: 'Hero.tsx',
          patches: [
            { kind: 'update-text', nodeId: h1Node!.id, text: 'Clean Title' },
            { kind: 'delete-node', nodeId: sectionNode!.id },
            { kind: 'update-text', nodeId: pNode!.id, text: 'Skipped child' },
            { kind: 'delete-node', nodeId: 'missing-node-id' },
          ],
        },
      },
    });
    const patchData = parseToolResultJson(patchResp);
    expect(patchData.appliedCount).toBe(2);
    expect(String(patchData.source)).toContain('Clean Title');
    expect(String(patchData.source)).not.toContain('Unrequested testimonials');
    expect(patchData.skipped).toEqual([
      { index: 2, nodeId: pNode!.id, reason: 'ancestor-deleted' },
      { index: 3, nodeId: 'missing-node-id', reason: 'node-not-found' },
    ]);
  });

  it('executes prodivix_load_rubric_pack', async () => {
    const loadRubricPack = vi.fn(async (dirPath: string) =>
      makeRubricPack(dirPath)
    );
    const server = createMcpServer({
      deps: { cwd: '/workspace', loadRubricPack },
    });

    const resp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: {
        name: 'prodivix_load_rubric_pack',
        arguments: { dirPath: 'rubrics/ux' },
      },
    });
    const data = parseToolResultJson(resp);
    expect(data.name).toBe('ux-quality-pack');
    expect(data.ruleCount).toBe(1);
    expect(data.exampleCount).toBe(1);
    expect(loadRubricPack).toHaveBeenCalledTimes(1);
  });
});

describe('MCP prodivix_eval_website tool', () => {
  it('omits base64 screenshots by default, inherits defaults, and opts in when requested', async () => {
    const evaluateWebsite = vi.fn(async (_opts: EvalOptions) =>
      makeSampleEvalReport()
    );
    const loadRubricPack = vi.fn(async (dirPath: string) =>
      makeRubricPack(dirPath)
    );

    const server = createMcpServer({
      defaultRubricDir: 'default-rubric',
      defaultChromiumPath: 'bin/chromium',
      deps: {
        cwd: '/repo',
        env: {},
        resolveLlmConfigFromEnv: () => null,
        evaluateWebsite,
        loadRubricPack,
      },
    });

    const compactResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 30,
      method: 'tools/call',
      params: {
        name: 'prodivix_eval_website',
        arguments: {
          prompt: 'Minimal task manager',
          target: { kind: 'html', html: '<main><h1>Tasks</h1></main>' },
          heuristicOnly: true,
        },
      },
    });

    expect(evaluateWebsite).toHaveBeenCalledTimes(1);
    const evalCall = evaluateWebsite.mock.calls[0]?.[0];
    expect(evalCall?.includeScreenshots).toBe(false);
    expect(evalCall?.rubricPack?.name).toBe('ux-quality-pack');
    expect(evalCall?.chromiumExecutablePath).toBe(
      path.resolve('/repo', 'bin/chromium')
    );

    const compactData = parseToolResultJson(compactResp);
    expect(compactData.screenshotsOmitted).toBe(true);
    expect(compactData.screenshots).toBeUndefined();
    const rawCompactText = JSON.stringify(compactData);
    expect(rawCompactText).not.toContain('AAA_HUGE_BASE64_SCREENSHOT_PAYLOAD');
    expect(rawCompactText).not.toContain('STEP_BEFORE_BASE64');

    const withScreenshotsResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 31,
      method: 'tools/call',
      params: {
        name: 'prodivix_eval_website',
        arguments: {
          prompt: 'Minimal task manager',
          target: 'https://example.com',
          includeScreenshots: true,
        },
      },
    });
    const fullData = parseToolResultJson(withScreenshotsResp);
    expect(
      (fullData.screenshots as { desktopCleanBase64?: string })
        ?.desktopCleanBase64
    ).toBe('AAA_HUGE_BASE64_SCREENSHOT_PAYLOAD');
  });

  it('sanitizes leaked API keys from tool call error messages', async () => {
    const secret = 'sk-mcp-ultra-secret-4242';
    const server = createMcpServer({
      deps: {
        env: { OPENAI_API_KEY: secret },
        resolveLlmConfigFromEnv: () => null,
        evaluateWebsite: async () => {
          throw new Error(`Provider rejected bearer ${secret}`);
        },
      },
    });

    const resp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 32,
      method: 'tools/call',
      params: {
        name: 'prodivix_eval_website',
        arguments: {
          prompt: 'Test site',
          target: 'https://example.com',
          heuristicOnly: true,
        },
      },
    });
    const result = resp?.result as McpToolCallResult;
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).not.toContain(secret);
    expect(result.content[0]?.text).toContain('Provider rejected bearer');
  });
});

describe('startMcpStdioServer framing', () => {
  it('supports both Content-Length framed and newline-delimited JSON-RPC messages', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: string[] = [];
    output.on('data', (chunk: Buffer) => {
      chunks.push(chunk.toString('utf8'));
    });

    const done = startMcpStdioServer({ input, output });

    // 1. Send Content-Length framed initialize request
    const initPayload = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    input.write(
      `Content-Length: ${Buffer.byteLength(initPayload, 'utf8')}\r\n\r\n${initPayload}`
    );

    // 2. Send notification (must produce no response)
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`
    );

    // 3. Send newline-delimited ping request
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`
    );
    input.end();

    await done;

    const rawOut = chunks.join('');
    const expectedInit = encodeMcpMessage(
      {
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'prodivix', version: '0.2.0' },
        },
      },
      'content-length'
    );
    const expectedPing = encodeMcpMessage(
      { jsonrpc: '2.0', id: 2, result: {} },
      'ndjson'
    );
    expect(rawOut).toBe(`${expectedInit}${expectedPing}`);
  });
});
