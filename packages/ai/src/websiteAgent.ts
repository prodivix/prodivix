import { isPlainObject } from '@prodivix/shared/safety';
import {
  buildEditWebsiteMessages,
  buildGenerateWebsiteMessages,
  buildRefineWebsiteFromEvalMessages,
} from './prompts.js';
import { LlmClientError } from './types.js';
import type {
  EditWebsiteOptions,
  GenerateWebsiteOptions,
  LlmClient,
  RefineWebsiteFromEvalOptions,
  WebsiteFile,
  WebsiteFormat,
  WebsiteGenerationResult,
} from './types.js';

interface RawWebsitePayload {
  entryFile?: string;
  summary?: string;
  files: WebsiteFile[];
}

const normalizeWebsitePath = (rawPath: string): string | null => {
  const trimmed = rawPath.trim().replace(/\\/g, '/');
  if (trimmed.length === 0 || trimmed.includes('\0')) {
    return null;
  }
  const withoutLeading = trimmed.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  if (withoutLeading.length === 0) {
    return null;
  }
  const segments = withoutLeading
    .split('/')
    .filter((segment) => segment.length > 0);
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === '.' || segment === '..')
  ) {
    return null;
  }
  return segments.join('/');
};

const isRawWebsitePayload = (value: unknown): value is RawWebsitePayload => {
  if (!isPlainObject(value)) {
    return false;
  }
  if (!Array.isArray(value.files) || value.files.length === 0) {
    return false;
  }
  for (const item of value.files) {
    if (!isPlainObject(item)) {
      return false;
    }
    if (
      typeof item.path !== 'string' ||
      normalizeWebsitePath(item.path) === null ||
      typeof item.content !== 'string'
    ) {
      return false;
    }
  }
  if (value.entryFile !== undefined && typeof value.entryFile !== 'string') {
    return false;
  }
  if (value.summary !== undefined && typeof value.summary !== 'string') {
    return false;
  }
  return true;
};

const normalizeFiles = (files: readonly WebsiteFile[]): WebsiteFile[] => {
  const byPath = new Map<string, WebsiteFile>();
  for (const file of files) {
    const normalizedPath = normalizeWebsitePath(file.path);
    if (normalizedPath === null) {
      throw new LlmClientError(
        'JSON_VALIDATION_ERROR',
        `Invalid website file path "${file.path}".`
      );
    }
    byPath.set(normalizedPath, {
      path: normalizedPath,
      content: file.content,
    });
  }
  return Array.from(byPath.values());
};

const resolveEntryFile = (
  files: readonly WebsiteFile[],
  candidateEntryFile: string | undefined,
  preferredFormat?: WebsiteFormat
): string => {
  const filePaths = new Set(files.map((file) => file.path));
  if (candidateEntryFile !== undefined) {
    const normalizedCandidate = normalizeWebsitePath(candidateEntryFile);
    if (normalizedCandidate !== null && filePaths.has(normalizedCandidate)) {
      return normalizedCandidate;
    }
  }

  const preferredOrder =
    preferredFormat === 'html'
      ? ['index.html', 'src/App.tsx', 'App.tsx']
      : ['src/App.tsx', 'App.tsx', 'index.html'];

  for (const candidate of preferredOrder) {
    if (filePaths.has(candidate)) {
      return candidate;
    }
  }

  const first = files[0];
  if (!first) {
    throw new LlmClientError(
      'JSON_VALIDATION_ERROR',
      'Website generation response contained no files.'
    );
  }
  return first.path;
};

const finalizeWebsiteResult = (params: {
  payload: RawWebsitePayload;
  defaultSummary: string;
  preferredFormat?: WebsiteFormat;
  usage: WebsiteGenerationResult['usage'];
  latencyMs: number;
}): WebsiteGenerationResult => {
  const files = normalizeFiles(params.payload.files);
  const entryFile = resolveEntryFile(
    files,
    params.payload.entryFile,
    params.preferredFormat
  );
  const summary =
    params.payload.summary && params.payload.summary.trim().length > 0
      ? params.payload.summary.trim()
      : params.defaultSummary;

  return {
    files,
    entryFile,
    summary,
    usage: params.usage,
    latencyMs: params.latencyMs,
  };
};

/**
 * Generates a clean, accessible, bloat-free website directly in code
 * (React+TSX+Tailwind or standalone HTML) via structured JSON output.
 */
export const generateWebsite = async (
  client: LlmClient,
  options: GenerateWebsiteOptions
): Promise<WebsiteGenerationResult> => {
  if (options.prompt.trim().length === 0) {
    throw new LlmClientError(
      'CONFIG_INVALID',
      'generateWebsite requires a non-empty prompt.',
      { provider: client.config.provider }
    );
  }

  const format: WebsiteFormat = options.format ?? 'react-tsx';
  const messages = buildGenerateWebsiteMessages(options);
  const { data, response } = await client.completeJson<RawWebsitePayload>({
    messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    validate: isRawWebsitePayload,
    signal: options.signal,
  });

  return finalizeWebsiteResult({
    payload: data,
    defaultSummary: `Generated ${format} website.`,
    preferredFormat: format,
    usage: response.usage,
    latencyMs: response.latencyMs,
  });
};

/**
 * Applies a localized edit to existing website files while preserving
 * untouched sections, layout positions, accessibility, and working behavior.
 */
export const editWebsite = async (
  client: LlmClient,
  options: EditWebsiteOptions
): Promise<WebsiteGenerationResult> => {
  if (options.editPrompt.trim().length === 0) {
    throw new LlmClientError(
      'CONFIG_INVALID',
      'editWebsite requires a non-empty editPrompt.',
      { provider: client.config.provider }
    );
  }
  if (options.files.length === 0) {
    throw new LlmClientError(
      'CONFIG_INVALID',
      'editWebsite requires at least one existing file.',
      { provider: client.config.provider }
    );
  }

  const messages = buildEditWebsiteMessages(options);
  const { data, response } = await client.completeJson<RawWebsitePayload>({
    messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    validate: isRawWebsitePayload,
    signal: options.signal,
  });

  return finalizeWebsiteResult({
    payload: data,
    defaultSummary: 'Applied requested edit to website.',
    usage: response.usage,
    latencyMs: response.latencyMs,
  });
};

/**
 * Surgically repairs WCAG, Bloat, Layout, and Runtime issues reported by
 * `@prodivix/web-eval` while keeping working features and untouched layout intact.
 */
export const refineWebsiteFromEval = async (
  client: LlmClient,
  options: RefineWebsiteFromEvalOptions
): Promise<WebsiteGenerationResult> => {
  if (options.files.length === 0) {
    throw new LlmClientError(
      'CONFIG_INVALID',
      'refineWebsiteFromEval requires at least one existing file.',
      { provider: client.config.provider }
    );
  }

  if (options.issues.length === 0) {
    const clonedFiles = normalizeFiles(options.files);
    return {
      files: clonedFiles,
      entryFile: resolveEntryFile(clonedFiles, undefined),
      summary: 'No evaluation issues to repair.',
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      latencyMs: 0,
    };
  }

  const messages = buildRefineWebsiteFromEvalMessages(options);
  const { data, response } = await client.completeJson<RawWebsitePayload>({
    messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    validate: isRawWebsitePayload,
    signal: options.signal,
  });

  return finalizeWebsiteResult({
    payload: data,
    defaultSummary: `Repaired ${options.issues.length} evaluation issue(s).`,
    usage: response.usage,
    latencyMs: response.latencyMs,
  });
};
