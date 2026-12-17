import type { Stats } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  createLlmClient as defaultCreateLlmClient,
  resolveLlmConfigFromEnv as defaultResolveLlmConfigFromEnv,
  type LlmConfig,
  type LlmProviderKind,
} from '@prodivix/ai';
import type { EvalTarget } from '@prodivix/web-eval';
import type { CliDependencies, ResolvedCliLlm } from './types.js';

const VALID_PROVIDERS: ReadonlySet<string> = new Set<LlmProviderKind>([
  'openai',
  'anthropic',
  'gemini',
  'openai-compatible',
  'mock',
]);

const HTML_EXTENSIONS = new Set(['.html', '.htm']);
const TSX_EXTENSIONS = new Set(['.tsx', '.jsx', '.ts', '.js', '.mts', '.mjs']);

export const isSupportedProvider = (value: string): value is LlmProviderKind =>
  VALID_PROVIDERS.has(value);

/**
 * Resolves a CLI target string into a typed `EvalTarget`:
 * - `http://` or `https://` -> `{ kind: 'url', url }`
 * - existing directory -> `{ kind: 'directory', dirPath }`
 * - `.html` / `.htm` file -> `{ kind: 'html', html, sourcePath }`
 * - `.tsx` / `.jsx` (and JS/TS) file -> `{ kind: 'tsx', source, sourcePath }`
 */
export const resolveEvalTarget = async (
  rawTarget: string,
  cwd: string = process.cwd()
): Promise<EvalTarget> => {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    throw new Error('Evaluation target must be a non-empty URL or file path.');
  }

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Invalid target URL: "${trimmed}".`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(
        `Unsupported URL protocol "${parsed.protocol}". Expected http:// or https://.`
      );
    }
    return {
      kind: 'url',
      url: trimmed,
    };
  }

  const resolvedPath = path.resolve(cwd, trimmed);
  let targetStat: Stats;
  try {
    targetStat = await stat(resolvedPath);
  } catch {
    throw new Error(`Target path does not exist: "${resolvedPath}".`);
  }

  if (targetStat.isDirectory()) {
    return {
      kind: 'directory',
      dirPath: resolvedPath,
    };
  }

  if (!targetStat.isFile()) {
    throw new Error(
      `Target path must be a regular file or directory: "${resolvedPath}".`
    );
  }

  const extension = path.extname(resolvedPath).toLowerCase();
  if (HTML_EXTENSIONS.has(extension)) {
    const html = await readFile(resolvedPath, 'utf8');
    return {
      kind: 'html',
      html,
      sourcePath: resolvedPath,
    };
  }

  if (TSX_EXTENSIONS.has(extension)) {
    const source = await readFile(resolvedPath, 'utf8');
    return {
      kind: 'tsx',
      source,
      sourcePath: resolvedPath,
    };
  }

  throw new Error(
    `Unsupported target file extension "${extension || '(none)'}" for "${resolvedPath}". Expected an http(s):// URL, directory, .html/.htm file, or .tsx/.jsx file.`
  );
};

/**
 * Resolves an optional or required `LlmClient` from environment variables and
 * explicit CLI `--provider` / `--model` flags without leaking credentials.
 */
export const resolveCliLlmClient = (
  options: {
    heuristicOnly?: boolean;
    provider?: string;
    model?: string;
    required?: boolean;
  },
  deps?: CliDependencies
): ResolvedCliLlm => {
  if (options.heuristicOnly) {
    return {
      label: 'heuristic-only',
    };
  }

  const env: Record<string, string | undefined> = {
    ...(deps?.env ?? process.env),
  };

  if (options.provider !== undefined) {
    const normalizedProvider = options.provider.trim().toLowerCase();
    if (!isSupportedProvider(normalizedProvider)) {
      throw new Error(
        `Unsupported provider "${options.provider}". Expected one of: openai, anthropic, gemini, openai-compatible, mock.`
      );
    }
    env.PRODIVIX_LLM_PROVIDER = normalizedProvider;
  }

  if (options.model !== undefined) {
    const trimmedModel = options.model.trim();
    if (!trimmedModel) {
      throw new Error('--model must be a non-empty string.');
    }
    env.PRODIVIX_LLM_MODEL = trimmedModel;
  }

  const resolveConfig =
    deps?.resolveLlmConfigFromEnv ?? defaultResolveLlmConfigFromEnv;
  const createClient = deps?.createLlmClient ?? defaultCreateLlmClient;

  const config: LlmConfig | null = resolveConfig(env);
  if (!config) {
    if (options.required) {
      throw new Error(
        'No LLM provider configured. Set OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, or PRODIVIX_LLM_PROVIDER (or pass --provider mock for offline testing).'
      );
    }
    return {
      label: 'heuristic-only (no LLM API key detected)',
    };
  }

  const client = createClient(config);
  return {
    client,
    provider: config.provider,
    model: config.model,
    label: `${config.provider}/${config.model}`,
  };
};
