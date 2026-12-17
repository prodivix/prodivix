import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { sanitizeSecrets } from '@prodivix/ai';
import {
  applyPirPatchesToSource as defaultApplyPirPatchesToSource,
  liftCodeToPir as defaultLiftCodeToPir,
  serializePirForLlm as defaultSerializePirForLlm,
  type PirDocument,
  type PirSourcePatch,
} from '@prodivix/code-pir';
import {
  evaluateWebsite as defaultEvaluateWebsite,
  loadRubricPack as defaultLoadRubricPack,
  type EvalOptions,
  type EvalTarget,
  type WebEvalReport,
} from '@prodivix/web-eval';
import { resolveCliLlmClient, resolveEvalTarget } from '../target.js';
import type { CliDependencies } from '../types.js';

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: JsonRpcError;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export type McpFraming = 'content-length' | 'ndjson';

export interface McpServerOptions {
  defaultRubricDir?: string;
  defaultChromiumPath?: string;
  deps?: CliDependencies;
}

export interface McpServer {
  readonly tools: readonly McpToolDefinition[];
  handleMessage(message: unknown): Promise<JsonRpcResponse | null>;
}

export interface McpSkippedPatch {
  index: number;
  nodeId: string;
  reason: 'node-not-found' | 'ancestor-deleted' | 'duplicate-delete';
}

const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const MAX_FRAME_BYTES = 32 * 1024 * 1024;

const JSON_RPC_PARSE_ERROR = -32700;
const JSON_RPC_INVALID_REQUEST = -32600;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INVALID_PARAMS = -32602;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const collectSecretsFromEnv = (
  env: Record<string, string | undefined>
): Array<string | undefined> => [
  env.PRODIVIX_LLM_API_KEY,
  env.OPENAI_API_KEY,
  env.ANTHROPIC_API_KEY,
  env.GEMINI_API_KEY,
  env.GOOGLE_API_KEY,
];

const readOptionalString = (
  args: Record<string, unknown>,
  key: string
): string | undefined => {
  const value = args[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new Error(`Parameter "${key}" must be a string.`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const readRequiredString = (
  args: Record<string, unknown>,
  key: string
): string => {
  const value = readOptionalString(args, key);
  if (value === undefined) {
    throw new Error(`Parameter "${key}" must be a non-empty string.`);
  }
  return value;
};

const readOptionalBoolean = (
  args: Record<string, unknown>,
  key: string
): boolean | undefined => {
  const value = args[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new Error(`Parameter "${key}" must be a boolean.`);
  }
  return value;
};

const readOptionalPositiveInt = (
  args: Record<string, unknown>,
  key: string
): number | undefined => {
  const value = args[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Parameter "${key}" must be a positive integer.`);
  }
  return value;
};

const resolveMcpEvalTarget = async (
  raw: unknown,
  fieldName: string,
  cwd: string
): Promise<EvalTarget> => {
  if (typeof raw === 'string') {
    return resolveEvalTarget(raw, cwd);
  }
  if (!isRecord(raw) || typeof raw.kind !== 'string') {
    throw new Error(
      `Parameter "${fieldName}" must be a URL/path string or a structured EvalTarget object.`
    );
  }

  switch (raw.kind) {
    case 'url':
      return {
        kind: 'url',
        url: readRequiredString(raw, 'url'),
      };
    case 'html': {
      const html = raw.html;
      if (typeof html !== 'string') {
        throw new Error(`"${fieldName}.html" must be a string.`);
      }
      const sourcePath = readOptionalString(raw, 'sourcePath');
      return {
        kind: 'html',
        html,
        ...(sourcePath ? { sourcePath } : {}),
      };
    }
    case 'tsx': {
      const source = raw.source;
      if (typeof source !== 'string') {
        throw new Error(`"${fieldName}.source" must be a string.`);
      }
      const sourcePath = readOptionalString(raw, 'sourcePath');
      const title = readOptionalString(raw, 'title');
      return {
        kind: 'tsx',
        source,
        ...(sourcePath ? { sourcePath } : {}),
        ...(title ? { title } : {}),
      };
    }
    case 'directory':
      return {
        kind: 'directory',
        dirPath: path.resolve(cwd, readRequiredString(raw, 'dirPath')),
      };
    default:
      throw new Error(
        `Unsupported "${fieldName}.kind": "${raw.kind}". Expected url, html, tsx, or directory.`
      );
  }
};

const parseFrameworkOption = (
  raw: unknown
): 'react-tsx' | 'html' | 'auto' | undefined => {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (raw === 'react-tsx' || raw === 'html' || raw === 'auto') {
    return raw;
  }
  throw new Error(
    `Parameter "framework" must be "react-tsx", "html", or "auto".`
  );
};

const parsePatchesInput = (raw: unknown): PirSourcePatch[] => {
  if (!Array.isArray(raw)) {
    throw new Error(
      'Parameter "patches" must be an array of PIR patch objects.'
    );
  }
  const patches: PirSourcePatch[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item: unknown = raw[i];
    if (!isRecord(item) || typeof item.kind !== 'string') {
      throw new Error(`Patch at index ${i} must be an object with a "kind".`);
    }
    const nodeId = readRequiredString(item, 'nodeId');
    switch (item.kind) {
      case 'delete-node':
        patches.push({ kind: 'delete-node', nodeId });
        break;
      case 'update-text': {
        if (typeof item.text !== 'string') {
          throw new Error(`Patch at index ${i} requires string "text".`);
        }
        patches.push({ kind: 'update-text', nodeId, text: item.text });
        break;
      }
      case 'update-className': {
        if (typeof item.className !== 'string') {
          throw new Error(`Patch at index ${i} requires string "className".`);
        }
        patches.push({
          kind: 'update-className',
          nodeId,
          className: item.className,
        });
        break;
      }
      case 'update-prop': {
        const name = readRequiredString(item, 'name');
        const val = item.value;
        if (
          typeof val !== 'string' &&
          typeof val !== 'boolean' &&
          val !== null
        ) {
          throw new Error(
            `Patch at index ${i} requires "value" to be string, boolean, or null.`
          );
        }
        patches.push({ kind: 'update-prop', nodeId, name, value: val });
        break;
      }
      default:
        throw new Error(
          `Patch at index ${i} has unsupported kind "${item.kind}".`
        );
    }
  }
  return patches;
};

const collectDescendants = (
  doc: PirDocument,
  rootId: string,
  out: Set<string>
): void => {
  const root = hasOwn(doc.nodes, rootId) ? doc.nodes[rootId] : undefined;
  if (!root) {
    return;
  }
  const stack = [...root.children];
  while (stack.length > 0) {
    const currentId = stack.pop();
    if (!currentId || out.has(currentId)) {
      continue;
    }
    out.add(currentId);
    const current = hasOwn(doc.nodes, currentId)
      ? doc.nodes[currentId]
      : undefined;
    if (current) {
      for (const childId of current.children) {
        stack.push(childId);
      }
    }
  }
};

const stripBase64Screenshots = (
  report: WebEvalReport
): Record<string, unknown> => {
  const { screenshots: _omittedScreenshots, agenticUx, ...rest } = report;
  const sanitizedAgenticUx = agenticUx
    ? {
        ...agenticUx,
        steps: agenticUx.steps.map(
          ({
            beforeScreenshotBase64: _b,
            afterScreenshotBase64: _a,
            ...stepRest
          }) => stepRest
        ),
        violations: agenticUx.violations.map(
          ({
            beforeScreenshotBase64: _b,
            afterScreenshotBase64: _a,
            ...violationRest
          }) => violationRest
        ),
      }
    : undefined;

  return {
    ...rest,
    ...(sanitizedAgenticUx ? { agenticUx: sanitizedAgenticUx } : {}),
    screenshotsOmitted: true,
  };
};

export const MCP_TOOLS: readonly McpToolDefinition[] = Object.freeze([
  {
    name: 'prodivix_eval_website',
    description:
      'Evaluate a website (URL, HTML/TSX file, directory, or inline EvalTarget) in Chromium across WCAG 2.1/2.2, Unrequested Element / AI Slop & Meta-Copy leakage, Layout Expectation & Edit Locality, Runtime Health, and optional Agentic UX Walkthrough.',
    inputSchema: {
      type: 'object',
      required: ['prompt', 'target'],
      properties: {
        prompt: {
          type: 'string',
          description: 'Original user prompt describing the intended website.',
        },
        target: {
          description:
            'Target URL, file/directory path string, or structured EvalTarget ({ kind: "url" | "html" | "tsx" | "directory", ... }).',
        },
        beforeTarget: {
          description:
            'Optional pre-edit URL, file/directory path, or EvalTarget for Edit Locality spatial diff.',
        },
        editPrompt: {
          type: 'string',
          description:
            'Optional edit instruction describing intended changes between beforeTarget and target.',
        },
        heuristicOnly: {
          type: 'boolean',
          description:
            'When true, skips LLM/VLM judges and runs deterministic browser + heuristic evaluation only.',
        },
        runAgenticProbe: {
          type: 'boolean',
          description:
            'When true and an LLM client is available, runs Expect->Act->Observe->Judge agentic walkthrough.',
        },
        maxAgentSteps: {
          type: 'integer',
          minimum: 1,
          description: 'Maximum interaction steps for runAgenticProbe.',
        },
        rubricDir: {
          type: 'string',
          description:
            'Optional path to an external Markdown UX rubric pack directory.',
        },
        chromiumPath: {
          type: 'string',
          description: 'Optional custom Chromium/Chrome executable path.',
        },
        includeScreenshots: {
          type: 'boolean',
          description:
            'Include base64 PNG screenshots in the response (default false to keep host agent context compact).',
        },
        provider: {
          type: 'string',
          description:
            'Optional LLM provider override (openai | anthropic | gemini | openai-compatible | mock).',
        },
        model: {
          type: 'string',
          description: 'Optional LLM model override.',
        },
      },
    },
  },
  {
    name: 'prodivix_lift_code_to_pir',
    description:
      'Progressively lift React/TSX or HTML source code into a lossless PirDocument with exact source spans, Tailwind tokens, semantic roles, suspected no-op handlers, and a compact LLM outline.',
    inputSchema: {
      type: 'object',
      required: ['source'],
      properties: {
        source: {
          type: 'string',
          description: 'React/TSX or HTML source text.',
        },
        sourcePath: {
          type: 'string',
          description:
            'Optional virtual file path (e.g. App.tsx or index.html).',
        },
        framework: {
          type: 'string',
          enum: ['react-tsx', 'html', 'auto'],
          description: 'Framework hint (default auto).',
        },
        maxNodes: {
          type: 'integer',
          minimum: 1,
          description:
            'Optional max nodes to include in the serialized outline.',
        },
      },
    },
  },
  {
    name: 'prodivix_patch_pir_source',
    description:
      'Lift source code to PIR and apply surgical span-based patches (update-text, update-className, update-prop, delete-node) while preserving surrounding imports, hooks, comments, and formatting.',
    inputSchema: {
      type: 'object',
      required: ['source', 'patches'],
      properties: {
        source: {
          type: 'string',
          description: 'React/TSX or HTML source text.',
        },
        sourcePath: {
          type: 'string',
          description: 'Optional virtual file path.',
        },
        framework: {
          type: 'string',
          enum: ['react-tsx', 'html', 'auto'],
          description: 'Framework hint (default auto).',
        },
        patches: {
          type: 'array',
          description: 'Array of PirSourcePatch operations.',
          items: {
            type: 'object',
            required: ['kind', 'nodeId'],
            properties: {
              kind: {
                type: 'string',
                enum: [
                  'update-text',
                  'update-className',
                  'update-prop',
                  'delete-node',
                ],
              },
              nodeId: { type: 'string' },
              text: { type: 'string' },
              className: { type: 'string' },
              name: { type: 'string' },
              value: {},
            },
          },
        },
      },
    },
  },
  {
    name: 'prodivix_load_rubric_pack',
    description:
      'Load an external Markdown UX evaluation rubric pack (points/*.md and examples/*.md) into structured rules and anti-pattern examples.',
    inputSchema: {
      type: 'object',
      required: ['dirPath'],
      properties: {
        dirPath: {
          type: 'string',
          description: 'Directory path containing rubric Markdown files.',
        },
      },
    },
  },
]);

/**
 * Creates a transport-neutral Prodivix MCP JSON-RPC 2.0 server exposing
 * website evaluation, PIR lifting, surgical PIR patching, and rubric loading.
 */
export const createMcpServer = (options?: McpServerOptions): McpServer => {
  const deps = options?.deps;
  const cwd = deps?.cwd ?? process.cwd();
  const env = deps?.env ?? process.env;

  const evaluateWebsite = deps?.evaluateWebsite ?? defaultEvaluateWebsite;
  const loadRubricPack = deps?.loadRubricPack ?? defaultLoadRubricPack;
  const liftCodeToPir = deps?.liftCodeToPir ?? defaultLiftCodeToPir;
  const applyPirPatchesToSource =
    deps?.applyPirPatchesToSource ?? defaultApplyPirPatchesToSource;
  const serializePirForLlm =
    deps?.serializePirForLlm ?? defaultSerializePirForLlm;

  const runTool = async (
    name: string,
    args: Record<string, unknown>
  ): Promise<unknown> => {
    switch (name) {
      case 'prodivix_eval_website': {
        const prompt = readRequiredString(args, 'prompt');
        if (args.target === undefined || args.target === null) {
          throw new Error('Parameter "target" is required.');
        }
        const target = await resolveMcpEvalTarget(args.target, 'target', cwd);
        const beforeTarget =
          args.beforeTarget !== undefined && args.beforeTarget !== null
            ? await resolveMcpEvalTarget(args.beforeTarget, 'beforeTarget', cwd)
            : undefined;
        const editPrompt = readOptionalString(args, 'editPrompt');
        const heuristicOnly = readOptionalBoolean(args, 'heuristicOnly');
        const runAgentic = readOptionalBoolean(args, 'runAgenticProbe');
        const maxAgentSteps = readOptionalPositiveInt(args, 'maxAgentSteps');
        const includeScreenshots =
          readOptionalBoolean(args, 'includeScreenshots') ?? false;
        const provider = readOptionalString(args, 'provider');
        const model = readOptionalString(args, 'model');

        const rubricDir =
          readOptionalString(args, 'rubricDir') ?? options?.defaultRubricDir;
        const chromiumPath =
          readOptionalString(args, 'chromiumPath') ??
          options?.defaultChromiumPath;

        const rubricPack = rubricDir
          ? await loadRubricPack(path.resolve(cwd, rubricDir))
          : undefined;
        const chromiumExecutablePath = chromiumPath
          ? path.resolve(cwd, chromiumPath)
          : undefined;

        const llm = resolveCliLlmClient(
          {
            heuristicOnly,
            provider,
            model,
            required: false,
          },
          deps
        );

        const evalOptions: EvalOptions = {
          prompt,
          target,
          includeScreenshots,
          ...(beforeTarget ? { beforeTarget } : {}),
          ...(editPrompt ? { editPrompt } : {}),
          ...(llm.client ? { llmClient: llm.client } : {}),
          ...(runAgentic && llm.client ? { runAgenticProbe: true } : {}),
          ...(maxAgentSteps !== undefined ? { maxAgentSteps } : {}),
          ...(rubricPack ? { rubricPack } : {}),
          ...(chromiumExecutablePath ? { chromiumExecutablePath } : {}),
        };

        const report = await evaluateWebsite(evalOptions);
        return includeScreenshots ? report : stripBase64Screenshots(report);
      }

      case 'prodivix_lift_code_to_pir': {
        const source = args.source;
        if (typeof source !== 'string') {
          throw new Error('Parameter "source" must be a string.');
        }
        const sourcePath = readOptionalString(args, 'sourcePath');
        const framework = parseFrameworkOption(args.framework);
        const maxNodes = readOptionalPositiveInt(args, 'maxNodes');

        const doc = liftCodeToPir(source, {
          ...(sourcePath ? { sourcePath } : {}),
          ...(framework ? { framework } : {}),
        });
        const outline = serializePirForLlm(
          doc,
          maxNodes !== undefined ? { maxNodes } : undefined
        );
        return {
          stats: doc.stats,
          warnings: doc.warnings,
          outline,
          doc,
        };
      }

      case 'prodivix_patch_pir_source': {
        const source = args.source;
        if (typeof source !== 'string') {
          throw new Error('Parameter "source" must be a string.');
        }
        const sourcePath = readOptionalString(args, 'sourcePath');
        const framework = parseFrameworkOption(args.framework);
        const patches = parsePatchesInput(args.patches);

        const doc = liftCodeToPir(source, {
          ...(sourcePath ? { sourcePath } : {}),
          ...(framework ? { framework } : {}),
        });

        const deletedIds = new Set<string>();
        const deletedDescendants = new Set<string>();
        for (const patch of patches) {
          if (patch.kind === 'delete-node' && hasOwn(doc.nodes, patch.nodeId)) {
            deletedIds.add(patch.nodeId);
          }
        }
        for (const id of deletedIds) {
          collectDescendants(doc, id, deletedDescendants);
        }

        const applicable: PirSourcePatch[] = [];
        const skipped: McpSkippedPatch[] = [];
        const emittedDeletes = new Set<string>();

        for (let i = 0; i < patches.length; i += 1) {
          const patch = patches[i]!;
          if (!hasOwn(doc.nodes, patch.nodeId)) {
            skipped.push({
              index: i,
              nodeId: patch.nodeId,
              reason: 'node-not-found',
            });
            continue;
          }
          if (deletedDescendants.has(patch.nodeId)) {
            skipped.push({
              index: i,
              nodeId: patch.nodeId,
              reason: 'ancestor-deleted',
            });
            continue;
          }
          if (patch.kind === 'delete-node') {
            if (emittedDeletes.has(patch.nodeId)) {
              skipped.push({
                index: i,
                nodeId: patch.nodeId,
                reason: 'duplicate-delete',
              });
              continue;
            }
            emittedDeletes.add(patch.nodeId);
          }
          applicable.push(patch);
        }

        const patchedSource =
          applicable.length > 0
            ? applyPirPatchesToSource(source, doc, applicable)
            : source;

        return {
          source: patchedSource,
          appliedCount: applicable.length,
          skipped,
        };
      }

      case 'prodivix_load_rubric_pack': {
        const rawDirPath =
          readOptionalString(args, 'dirPath') ?? options?.defaultRubricDir;
        if (!rawDirPath) {
          throw new Error('Parameter "dirPath" must be a non-empty string.');
        }
        const pack = await loadRubricPack(path.resolve(cwd, rawDirPath));
        return {
          name: pack.name,
          ruleCount: pack.rules.length,
          exampleCount: pack.examples.length,
          rules: pack.rules,
          examples: pack.examples,
        };
      }

      default:
        return undefined;
    }
  };

  const handleMessage = async (
    message: unknown
  ): Promise<JsonRpcResponse | null> => {
    if (!isRecord(message) || message.jsonrpc !== '2.0') {
      return {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: JSON_RPC_INVALID_REQUEST,
          message: 'Invalid JSON-RPC 2.0 request object.',
        },
      };
    }

    const hasId = hasOwn(message, 'id') && message.id !== undefined;
    const id: JsonRpcId =
      typeof message.id === 'string' ||
      typeof message.id === 'number' ||
      message.id === null
        ? message.id
        : null;

    if (typeof message.method !== 'string' || message.method.length === 0) {
      if (!hasId) {
        return null;
      }
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: JSON_RPC_INVALID_REQUEST,
          message: 'JSON-RPC request must include a non-empty string method.',
        },
      };
    }

    const method = message.method;
    const params = isRecord(message.params) ? message.params : {};

    if (
      method === 'notifications/initialized' ||
      method.startsWith('notifications/')
    ) {
      return null;
    }

    if (method === 'initialize') {
      const requestedVersion =
        typeof params.protocolVersion === 'string' &&
        params.protocolVersion.trim().length > 0
          ? params.protocolVersion.trim()
          : DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'prodivix',
            version: '0.2.0',
          },
        },
      };
    }

    if (method === 'ping') {
      return {
        jsonrpc: '2.0',
        id,
        result: {},
      };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };
    }

    if (method === 'tools/call') {
      const toolName =
        typeof params.name === 'string' ? params.name.trim() : '';
      if (!toolName) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: JSON_RPC_INVALID_PARAMS,
            message: 'tools/call requires a non-empty string "name".',
          },
        };
      }
      if (params.arguments !== undefined && !isRecord(params.arguments)) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: JSON_RPC_INVALID_PARAMS,
            message: 'tools/call "arguments" must be an object when provided.',
          },
        };
      }

      const knownTool = MCP_TOOLS.some((tool) => tool.name === toolName);
      if (!knownTool) {
        const result: McpToolCallResult = {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Unknown tool: "${toolName}".`,
            },
          ],
        };
        return {
          jsonrpc: '2.0',
          id,
          result,
        };
      }

      try {
        const toolArgs = isRecord(params.arguments) ? params.arguments : {};
        const output = await runTool(toolName, toolArgs);
        const result: McpToolCallResult = {
          content: [
            {
              type: 'text',
              text: JSON.stringify(output, null, 2),
            },
          ],
        };
        return {
          jsonrpc: '2.0',
          id,
          result,
        };
      } catch (error) {
        const rawMessage =
          error instanceof Error ? error.message : String(error);
        const safeMessage = sanitizeSecrets(
          rawMessage,
          collectSecretsFromEnv(env)
        );
        const result: McpToolCallResult = {
          isError: true,
          content: [
            {
              type: 'text',
              text: safeMessage,
            },
          ],
        };
        return {
          jsonrpc: '2.0',
          id,
          result,
        };
      }
    }

    if (!hasId) {
      return null;
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: JSON_RPC_METHOD_NOT_FOUND,
        message: `Method not found: "${method}".`,
      },
    };
  };

  return {
    tools: MCP_TOOLS,
    handleMessage,
  };
};

export const encodeMcpMessage = (
  response: JsonRpcResponse,
  framing: McpFraming
): string => {
  const body = JSON.stringify(response);
  if (framing === 'ndjson') {
    return `${body}\n`;
  }
  const byteLength = Buffer.byteLength(body, 'utf8');
  return `Content-Length: ${byteLength}\r\n\r\n${body}`;
};

interface ExtractedFrame {
  framing: McpFraming;
  payload: string;
  rest: Buffer;
}

const findHeaderDelimiter = (
  buf: Buffer
): { index: number; length: number } | null => {
  const crlfIndex = buf.indexOf('\r\n\r\n');
  const lfIndex = buf.indexOf('\n\n');
  if (crlfIndex !== -1 && (lfIndex === -1 || crlfIndex <= lfIndex)) {
    return { index: crlfIndex, length: 4 };
  }
  if (lfIndex !== -1) {
    return { index: lfIndex, length: 2 };
  }
  return null;
};

const extractNextFrame = (
  buffer: Buffer,
  isEof: boolean
): ExtractedFrame | { error: string; rest: Buffer } | null => {
  let offset = 0;
  while (
    offset < buffer.length &&
    (buffer[offset] === 0x20 ||
      buffer[offset] === 0x09 ||
      buffer[offset] === 0x0d ||
      buffer[offset] === 0x0a)
  ) {
    offset += 1;
  }
  const trimmed = offset > 0 ? buffer.subarray(offset) : buffer;
  if (trimmed.length === 0) {
    return null;
  }

  const firstByte = trimmed[0];
  if (firstByte === 0x7b || firstByte === 0x5b) {
    // Newline-delimited JSON-RPC frame (`{` or `[`)
    const newlineIdx = trimmed.indexOf(0x0a);
    if (newlineIdx === -1) {
      if (!isEof) {
        return null;
      }
      return {
        framing: 'ndjson',
        payload: trimmed.toString('utf8').trim(),
        rest: Buffer.alloc(0),
      };
    }
    return {
      framing: 'ndjson',
      payload: trimmed.subarray(0, newlineIdx).toString('utf8').trim(),
      rest: trimmed.subarray(newlineIdx + 1),
    };
  }

  // Content-Length framed JSON-RPC message
  const delimiter = findHeaderDelimiter(trimmed);
  if (!delimiter) {
    if (isEof) {
      return {
        error: 'Incomplete MCP header block before EOF.',
        rest: Buffer.alloc(0),
      };
    }
    return null;
  }

  const headerText = trimmed.subarray(0, delimiter.index).toString('ascii');
  const match = /(?:^|\r?\n)content-length:\s*(\d+)\s*(?:\r?\n|$)/i.exec(
    headerText
  );
  if (!match) {
    return {
      error: 'Missing or invalid Content-Length header in MCP frame.',
      rest: trimmed.subarray(delimiter.index + delimiter.length),
    };
  }

  const contentLength = Number.parseInt(match[1]!, 10);
  if (
    !Number.isSafeInteger(contentLength) ||
    contentLength < 0 ||
    contentLength > MAX_FRAME_BYTES
  ) {
    return {
      error: `Invalid Content-Length value: ${match[1]}.`,
      rest: trimmed.subarray(delimiter.index + delimiter.length),
    };
  }

  const bodyStart = delimiter.index + delimiter.length;
  const bodyEnd = bodyStart + contentLength;
  if (trimmed.length < bodyEnd) {
    if (isEof) {
      return {
        error: 'Truncated MCP Content-Length payload before EOF.',
        rest: Buffer.alloc(0),
      };
    }
    return null;
  }

  return {
    framing: 'content-length',
    payload: trimmed.subarray(bodyStart, bodyEnd).toString('utf8'),
    rest: trimmed.subarray(bodyEnd),
  };
};

/**
 * Runs the Prodivix MCP JSON-RPC 2.0 server over stdio (or injected streams),
 * supporting both Content-Length framed and newline-delimited JSON-RPC messages.
 */
export const startMcpStdioServer = (
  options?: McpServerOptions & {
    input?: Readable;
    output?: Writable;
  }
): Promise<void> => {
  const server = createMcpServer(options);
  const input: Readable = options?.input ?? process.stdin;
  const output: Writable = options?.output ?? process.stdout;

  return new Promise<void>((resolve, reject) => {
    let buffer: Buffer = Buffer.alloc(0);
    let queue: Promise<void> = Promise.resolve();

    const enqueuePayload = (payload: string, framing: McpFraming): void => {
      queue = queue.then(async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(payload);
        } catch {
          output.write(
            encodeMcpMessage(
              {
                jsonrpc: '2.0',
                id: null,
                error: {
                  code: JSON_RPC_PARSE_ERROR,
                  message: 'Invalid JSON payload.',
                },
              },
              framing
            )
          );
          return;
        }

        const response = await server.handleMessage(parsed);
        if (response !== null) {
          output.write(encodeMcpMessage(response, framing));
        }
      });
    };

    const drainBuffer = (isEof: boolean): void => {
      while (buffer.length > 0) {
        const extracted = extractNextFrame(buffer, isEof);
        if (extracted === null) {
          break;
        }
        buffer = extracted.rest;
        if ('error' in extracted) {
          queue = queue.then(() => {
            output.write(
              encodeMcpMessage(
                {
                  jsonrpc: '2.0',
                  id: null,
                  error: {
                    code: JSON_RPC_PARSE_ERROR,
                    message: extracted.error,
                  },
                },
                'content-length'
              )
            );
          });
          continue;
        }
        if (extracted.payload.length > 0) {
          enqueuePayload(extracted.payload, extracted.framing);
        }
      }
    };

    input.on('data', (chunk: Buffer | string) => {
      const nextChunk = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk, 'utf8');
      buffer = Buffer.concat([buffer, nextChunk]);
      drainBuffer(false);
    });

    input.on('end', () => {
      drainBuffer(true);
      queue.then(() => resolve(), reject);
    });

    input.on('error', (error) => {
      reject(error);
    });
  });
};
