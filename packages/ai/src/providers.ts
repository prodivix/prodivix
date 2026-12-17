import { isPlainObject, isUnsafeObjectKey } from '@prodivix/shared/safety';
import { LlmClientError } from './types.js';
import type {
  LlmCompleteRequest,
  LlmConfig,
  LlmContentPart,
  LlmFetch,
  LlmMessage,
  LlmMockHandler,
  LlmProviderKind,
  LlmResponse,
  LlmUsage,
} from './types.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_ANTHROPIC_MAX_TOKENS = 4096;
const ANTHROPIC_API_VERSION = '2023-06-01';
const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com';
const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const MAX_ERROR_BODY_LENGTH = 400;

/**
 * Redacts explicit secrets and common credential patterns from diagnostic text
 * so API keys and auth tokens never appear in thrown error messages.
 */
export const sanitizeSecrets = (
  input: string,
  secrets: readonly (string | undefined)[] = []
): string => {
  let result = input;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.trim().length >= 4) {
      const trimmed = secret.trim();
      result = result.split(trimmed).join('[REDACTED]');
    }
  }
  result = result.replace(
    /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi,
    '$1[REDACTED]'
  );
  result = result.replace(/([?&]key=)[^&\s"'<>]+/gi, '$1[REDACTED]');
  result = result.replace(
    /(x-(?:goog-)?api-key\s*[:=]\s*)[^\s"',}]+/gi,
    '$1[REDACTED]'
  );
  return result;
};

const trimTrailingSlashes = (url: string): string => url.replace(/\/+$/, '');

const toFiniteNonNegativeInt = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return 0;
};

const estimateTokens = (text: string): number =>
  text.length === 0 ? 0 : Math.max(1, Math.ceil(text.length / 4));

const estimateMessagesTokens = (messages: readonly LlmMessage[]): number => {
  let total = 0;
  for (const message of messages) {
    if (typeof message.content === 'string') {
      total += estimateTokens(message.content);
    } else {
      for (const part of message.content) {
        if (part.type === 'text') {
          total += estimateTokens(part.text);
        } else {
          total += 256;
        }
      }
    }
  }
  return total;
};

const extractTextFromContent = (content: string | LlmContentPart[]): string => {
  if (typeof content === 'string') {
    return content;
  }
  return content
    .filter(
      (part): part is { type: 'text'; text: string } => part.type === 'text'
    )
    .map((part) => part.text)
    .join('\n');
};

const collectSecrets = (config: LlmConfig): string[] => {
  const secrets: string[] = [];
  if (config.apiKey) {
    secrets.push(config.apiKey);
  }
  if (config.headers) {
    for (const [key, value] of Object.entries(config.headers)) {
      const lower = key.toLowerCase();
      if (
        lower === 'authorization' ||
        lower === 'x-api-key' ||
        lower === 'x-goog-api-key' ||
        lower.includes('token') ||
        lower.includes('secret')
      ) {
        secrets.push(value);
      }
    }
  }
  return secrets;
};

const buildHeaders = (
  customHeaders: Record<string, string> | undefined,
  requiredHeaders: Record<string, string>
): Record<string, string> => {
  const merged: Record<string, string> = {};
  const reservedLower = new Set(
    Object.keys(requiredHeaders).map((key) => key.toLowerCase())
  );

  if (customHeaders) {
    for (const [key, value] of Object.entries(customHeaders)) {
      if (isUnsafeObjectKey(key)) {
        continue;
      }
      if (reservedLower.has(key.toLowerCase())) {
        continue;
      }
      merged[key] = value;
    }
  }

  for (const [key, value] of Object.entries(requiredHeaders)) {
    if (!isUnsafeObjectKey(key)) {
      merged[key] = value;
    }
  }

  return merged;
};

const extractErrorMessageFromBody = (rawBody: string): string => {
  const trimmed = rawBody.trim();
  if (trimmed.length === 0) {
    return 'Empty error response body.';
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isPlainObject(parsed)) {
      if (
        isPlainObject(parsed.error) &&
        typeof parsed.error.message === 'string'
      ) {
        return parsed.error.message;
      }
      if (typeof parsed.message === 'string') {
        return parsed.message;
      }
      if (typeof parsed.detail === 'string') {
        return parsed.detail;
      }
    }
  } catch {
    // Fall back to truncated raw body text.
  }
  return trimmed;
};

const resolveFetch = (fetchImpl: LlmFetch | undefined): LlmFetch => {
  if (fetchImpl) {
    return fetchImpl;
  }
  if (typeof globalThis.fetch === 'function') {
    return (input, init) => globalThis.fetch(input, init);
  }
  throw new LlmClientError(
    'CONFIG_INVALID',
    'No fetch implementation is available in this runtime.'
  );
};

interface JsonFetchResult {
  body: Record<string, unknown>;
  latencyMs: number;
}

const postJson = async (params: {
  provider: LlmProviderKind;
  url: string;
  headers: Record<string, string>;
  payload: Record<string, unknown>;
  timeoutMs: number | undefined;
  signal: AbortSignal | undefined;
  fetchImpl: LlmFetch | undefined;
  secrets: readonly (string | undefined)[];
}): Promise<JsonFetchResult> => {
  const { provider, url, headers, payload, signal, secrets } = params;
  const fetchFn = resolveFetch(params.fetchImpl);

  if (signal?.aborted) {
    throw new LlmClientError('ABORTED', `${provider} request was aborted.`, {
      provider,
    });
  }

  const controller = new AbortController();
  let timedOut = false;
  let abortedByCaller = false;

  const onCallerAbort = (): void => {
    abortedByCaller = true;
    controller.abort();
  };

  if (signal) {
    signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const effectiveTimeoutMs =
    params.timeoutMs !== undefined && params.timeoutMs > 0
      ? params.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeoutMs);

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new LlmClientError(
        'TIMEOUT',
        `${provider} request timed out after ${effectiveTimeoutMs}ms.`,
        { provider }
      );
    }
    if (abortedByCaller || signal?.aborted) {
      throw new LlmClientError('ABORTED', `${provider} request was aborted.`, {
        provider,
      });
    }
    const rawMessage = error instanceof Error ? error.message : String(error);
    throw new LlmClientError(
      'NETWORK_ERROR',
      `${provider} network request failed: ${sanitizeSecrets(rawMessage, secrets)}`,
      { provider }
    );
  } finally {
    clearTimeout(timeoutHandle);
    if (signal) {
      signal.removeEventListener('abort', onCallerAbort);
    }
  }

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const rawText = await response.text().catch(() => '');

  if (!response.ok) {
    const detail = extractErrorMessageFromBody(rawText);
    const sanitized = sanitizeSecrets(detail, secrets).slice(
      0,
      MAX_ERROR_BODY_LENGTH
    );
    throw new LlmClientError(
      'HTTP_ERROR',
      `${provider} request failed with HTTP ${response.status}: ${sanitized}`,
      { provider, status: response.status }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const sanitizedExcerpt = sanitizeSecrets(rawText, secrets).slice(
      0,
      MAX_ERROR_BODY_LENGTH
    );
    throw new LlmClientError(
      'JSON_PARSE_ERROR',
      `${provider} returned non-JSON HTTP ${response.status} body: ${sanitizedExcerpt}`,
      { provider, status: response.status }
    );
  }

  if (!isPlainObject(parsed)) {
    throw new LlmClientError(
      'EMPTY_RESPONSE',
      `${provider} returned an unexpected non-object response payload.`,
      { provider, status: response.status }
    );
  }

  return { body: parsed, latencyMs };
};

const resolveOpenAiChatCompletionsUrl = (baseUrl: string): string => {
  const clean = trimTrailingSlashes(baseUrl.trim());
  if (clean.endsWith('/chat/completions')) {
    return clean;
  }
  if (clean.endsWith('/v1')) {
    return `${clean}/chat/completions`;
  }
  return `${clean}/v1/chat/completions`;
};

const formatOpenAiMessage = (
  message: LlmMessage
): { role: string; content: string | Array<Record<string, unknown>> } => {
  if (typeof message.content === 'string') {
    return { role: message.role, content: message.content };
  }
  const hasImage = message.content.some((part) => part.type === 'image');
  if (message.role === 'system' && !hasImage) {
    return {
      role: 'system',
      content: extractTextFromContent(message.content),
    };
  }
  const parts = message.content.map((part) => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text };
    }
    return {
      type: 'image_url',
      image_url: {
        url: `data:${part.mimeType};base64,${part.base64}`,
      },
    };
  });
  return { role: message.role, content: parts };
};

const extractOpenAiChoiceText = (body: Record<string, unknown>): string => {
  const choices = body.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return '';
  }
  const first = choices[0];
  if (!isPlainObject(first) || !isPlainObject(first.message)) {
    return '';
  }
  const content = first.message.content;
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    const pieces: string[] = [];
    for (const part of content) {
      if (isPlainObject(part) && typeof part.text === 'string') {
        pieces.push(part.text);
      }
    }
    return pieces.join('');
  }
  return '';
};

const parseOpenAiUsage = (body: Record<string, unknown>): LlmUsage => {
  if (!isPlainObject(body.usage)) {
    return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  const inputTokens = toFiniteNonNegativeInt(
    body.usage.prompt_tokens ?? body.usage.input_tokens
  );
  const outputTokens = toFiniteNonNegativeInt(
    body.usage.completion_tokens ?? body.usage.output_tokens
  );
  const reportedTotal = toFiniteNonNegativeInt(body.usage.total_tokens);
  const totalTokens =
    reportedTotal > 0 ? reportedTotal : inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
};

/**
 * Invokes OpenAI or any OpenAI-compatible Chat Completions endpoint over native `fetch`.
 */
export const invokeOpenAiCompatible = async (
  config: LlmConfig,
  request: LlmCompleteRequest,
  fetchImpl?: LlmFetch
): Promise<LlmResponse> => {
  const provider = config.provider;
  const apiKey = config.apiKey?.trim();
  if (provider === 'openai' && (!apiKey || apiKey.length === 0)) {
    throw new LlmClientError(
      'AUTH_MISSING',
      'OpenAI provider requires a non-empty apiKey.',
      { provider }
    );
  }

  const rawBaseUrl =
    config.baseUrl?.trim() ||
    (provider === 'openai' ? OPENAI_DEFAULT_BASE_URL : '');
  if (rawBaseUrl.length === 0) {
    throw new LlmClientError(
      'CONFIG_INVALID',
      'openai-compatible provider requires a non-empty baseUrl.',
      { provider }
    );
  }

  const url = resolveOpenAiChatCompletionsUrl(rawBaseUrl);
  const requiredHeaders: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (apiKey && apiKey.length > 0) {
    requiredHeaders.authorization = `Bearer ${apiKey}`;
  }

  const payload: Record<string, unknown> = {
    model: config.model,
    messages: request.messages.map(formatOpenAiMessage),
  };

  const temperature = request.temperature ?? config.temperature;
  if (temperature !== undefined) {
    payload.temperature = temperature;
  }

  const maxTokens = request.maxTokens ?? config.maxTokens;
  if (maxTokens !== undefined) {
    payload.max_tokens = maxTokens;
  }

  if (request.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const { body, latencyMs } = await postJson({
    provider,
    url,
    headers: buildHeaders(config.headers, requiredHeaders),
    payload,
    timeoutMs: config.timeoutMs,
    signal: request.signal,
    fetchImpl,
    secrets: collectSecrets(config),
  });

  const text = extractOpenAiChoiceText(body);
  if (text.trim().length === 0) {
    throw new LlmClientError(
      'EMPTY_RESPONSE',
      `${provider} returned an empty completion.`,
      { provider }
    );
  }

  const model =
    typeof body.model === 'string' && body.model.trim().length > 0
      ? body.model
      : config.model;

  return {
    text,
    model,
    provider,
    usage: parseOpenAiUsage(body),
    latencyMs,
  };
};

const resolveAnthropicMessagesUrl = (baseUrl: string): string => {
  const clean = trimTrailingSlashes(baseUrl.trim());
  if (clean.endsWith('/v1/messages')) {
    return clean;
  }
  if (clean.endsWith('/v1')) {
    return `${clean}/messages`;
  }
  return `${clean}/v1/messages`;
};

const formatAnthropicContent = (
  content: string | LlmContentPart[]
): string | Array<Record<string, unknown>> => {
  if (typeof content === 'string') {
    return content;
  }
  return content.map((part) => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text };
    }
    return {
      type: 'image',
      source: {
        type: 'base64',
        media_type: part.mimeType,
        data: part.base64,
      },
    };
  });
};

/**
 * Invokes the Anthropic Messages API (`/v1/messages`) over native `fetch`.
 */
export const invokeAnthropic = async (
  config: LlmConfig,
  request: LlmCompleteRequest,
  fetchImpl?: LlmFetch
): Promise<LlmResponse> => {
  const apiKey = config.apiKey?.trim();
  if (!apiKey || apiKey.length === 0) {
    throw new LlmClientError(
      'AUTH_MISSING',
      'Anthropic provider requires a non-empty apiKey.',
      { provider: 'anthropic' }
    );
  }

  const baseUrl = config.baseUrl?.trim() || ANTHROPIC_DEFAULT_BASE_URL;
  const url = resolveAnthropicMessagesUrl(baseUrl);

  const systemSections: string[] = [];
  const messages: Array<{
    role: 'user' | 'assistant';
    content: string | Array<Record<string, unknown>>;
  }> = [];

  for (const message of request.messages) {
    if (message.role === 'system') {
      const text = extractTextFromContent(message.content).trim();
      if (text.length > 0) {
        systemSections.push(text);
      }
      continue;
    }
    messages.push({
      role: message.role,
      content: formatAnthropicContent(message.content),
    });
  }

  if (request.jsonMode) {
    systemSections.push(
      'Return valid JSON only without markdown fences or surrounding commentary.'
    );
  }

  const payload: Record<string, unknown> = {
    model: config.model,
    max_tokens:
      request.maxTokens ?? config.maxTokens ?? DEFAULT_ANTHROPIC_MAX_TOKENS,
    messages,
  };

  if (systemSections.length > 0) {
    payload.system = systemSections.join('\n\n');
  }

  const temperature = request.temperature ?? config.temperature;
  if (temperature !== undefined) {
    payload.temperature = temperature;
  }

  const { body, latencyMs } = await postJson({
    provider: 'anthropic',
    url,
    headers: buildHeaders(config.headers, {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_API_VERSION,
    }),
    payload,
    timeoutMs: config.timeoutMs,
    signal: request.signal,
    fetchImpl,
    secrets: collectSecrets(config),
  });

  const blocks = Array.isArray(body.content) ? body.content : [];
  const textParts: string[] = [];
  for (const block of blocks) {
    if (
      isPlainObject(block) &&
      block.type === 'text' &&
      typeof block.text === 'string'
    ) {
      textParts.push(block.text);
    }
  }
  const text = textParts.join('');
  if (text.trim().length === 0) {
    throw new LlmClientError(
      'EMPTY_RESPONSE',
      'Anthropic returned an empty completion.',
      { provider: 'anthropic' }
    );
  }

  const usageBody = isPlainObject(body.usage) ? body.usage : {};
  const inputTokens = toFiniteNonNegativeInt(usageBody.input_tokens);
  const outputTokens = toFiniteNonNegativeInt(usageBody.output_tokens);
  const model =
    typeof body.model === 'string' && body.model.trim().length > 0
      ? body.model
      : config.model;

  return {
    text,
    model,
    provider: 'anthropic',
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
    },
    latencyMs,
  };
};

const resolveGeminiGenerateContentUrl = (
  baseUrl: string,
  model: string
): string => {
  const clean = trimTrailingSlashes(baseUrl.trim());
  if (clean.endsWith(':generateContent')) {
    return clean;
  }
  const normalizedModel = model.startsWith('models/')
    ? model.slice('models/'.length)
    : model;
  const encodedModel = encodeURIComponent(normalizedModel);
  if (clean.endsWith('/v1beta') || clean.endsWith('/v1')) {
    return `${clean}/models/${encodedModel}:generateContent`;
  }
  return `${clean}/v1beta/models/${encodedModel}:generateContent`;
};

const formatGeminiParts = (
  content: string | LlmContentPart[]
): Array<Record<string, unknown>> => {
  if (typeof content === 'string') {
    return [{ text: content }];
  }
  return content.map((part) => {
    if (part.type === 'text') {
      return { text: part.text };
    }
    return {
      inlineData: {
        mimeType: part.mimeType,
        data: part.base64,
      },
    };
  });
};

const extractGeminiText = (body: Record<string, unknown>): string => {
  const candidates = body.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return '';
  }
  const first = candidates[0];
  if (!isPlainObject(first) || !isPlainObject(first.content)) {
    return '';
  }
  const parts = first.content.parts;
  if (!Array.isArray(parts)) {
    return '';
  }

  const primaryParts: string[] = [];
  const allParts: string[] = [];
  for (const part of parts) {
    if (isPlainObject(part) && typeof part.text === 'string') {
      allParts.push(part.text);
      if (part.thought !== true) {
        primaryParts.push(part.text);
      }
    }
  }
  return primaryParts.length > 0 ? primaryParts.join('') : allParts.join('');
};

/**
 * Invokes the Google Gemini `generateContent` REST endpoint over native `fetch`.
 * Authenticates via the `x-goog-api-key` header so API keys never appear in URLs.
 */
export const invokeGemini = async (
  config: LlmConfig,
  request: LlmCompleteRequest,
  fetchImpl?: LlmFetch
): Promise<LlmResponse> => {
  const apiKey = config.apiKey?.trim();
  if (!apiKey || apiKey.length === 0) {
    throw new LlmClientError(
      'AUTH_MISSING',
      'Gemini provider requires a non-empty apiKey.',
      { provider: 'gemini' }
    );
  }

  const baseUrl = config.baseUrl?.trim() || GEMINI_DEFAULT_BASE_URL;
  const url = resolveGeminiGenerateContentUrl(baseUrl, config.model);

  const systemSections: string[] = [];
  const contents: Array<{
    role: 'user' | 'model';
    parts: Array<Record<string, unknown>>;
  }> = [];

  for (const message of request.messages) {
    if (message.role === 'system') {
      const text = extractTextFromContent(message.content).trim();
      if (text.length > 0) {
        systemSections.push(text);
      }
      continue;
    }
    contents.push({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: formatGeminiParts(message.content),
    });
  }

  const payload: Record<string, unknown> = {
    contents,
  };

  if (systemSections.length > 0) {
    payload.systemInstruction = {
      parts: [{ text: systemSections.join('\n\n') }],
    };
  }

  const generationConfig: Record<string, unknown> = {};
  const temperature = request.temperature ?? config.temperature;
  if (temperature !== undefined) {
    generationConfig.temperature = temperature;
  }
  const maxTokens = request.maxTokens ?? config.maxTokens;
  if (maxTokens !== undefined) {
    generationConfig.maxOutputTokens = maxTokens;
  }
  if (request.jsonMode) {
    generationConfig.responseMimeType = 'application/json';
  }
  if (Object.keys(generationConfig).length > 0) {
    payload.generationConfig = generationConfig;
  }

  const { body, latencyMs } = await postJson({
    provider: 'gemini',
    url,
    headers: buildHeaders(config.headers, {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    }),
    payload,
    timeoutMs: config.timeoutMs,
    signal: request.signal,
    fetchImpl,
    secrets: collectSecrets(config),
  });

  const text = extractGeminiText(body);
  if (text.trim().length === 0) {
    throw new LlmClientError(
      'EMPTY_RESPONSE',
      'Gemini returned an empty completion.',
      { provider: 'gemini' }
    );
  }

  const usageBody = isPlainObject(body.usageMetadata) ? body.usageMetadata : {};
  const inputTokens = toFiniteNonNegativeInt(usageBody.promptTokenCount);
  const outputTokens = toFiniteNonNegativeInt(usageBody.candidatesTokenCount);
  const reportedTotal = toFiniteNonNegativeInt(usageBody.totalTokenCount);
  const totalTokens =
    reportedTotal > 0 ? reportedTotal : inputTokens + outputTokens;

  const model =
    typeof body.modelVersion === 'string' && body.modelVersion.trim().length > 0
      ? body.modelVersion
      : config.model;

  return {
    text,
    model,
    provider: 'gemini',
    usage: {
      inputTokens,
      outputTokens,
      totalTokens,
    },
    latencyMs,
  };
};

/**
 * Deterministic in-process mock adapter for unit tests and offline demos.
 */
export const invokeMock = async (
  config: LlmConfig,
  request: LlmCompleteRequest,
  mockHandler?: LlmMockHandler
): Promise<LlmResponse> => {
  if (request.signal?.aborted) {
    throw new LlmClientError('ABORTED', 'mock request was aborted.', {
      provider: 'mock',
    });
  }

  const startedAt = Date.now();
  const handler = mockHandler ?? config.mockHandler;
  const rawResult = handler
    ? await handler(request, config)
    : request.jsonMode
      ? '{}'
      : 'Mock response';
  const elapsedMs = Math.max(0, Date.now() - startedAt);

  if (typeof rawResult === 'string') {
    const inputTokens = estimateMessagesTokens(request.messages);
    const outputTokens = estimateTokens(rawResult);
    return {
      text: rawResult,
      model: config.model,
      provider: 'mock',
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
      },
      latencyMs: elapsedMs,
    };
  }

  const text = rawResult.text ?? '';
  if (text.trim().length === 0) {
    throw new LlmClientError(
      'EMPTY_RESPONSE',
      'Mock handler returned an empty completion.',
      { provider: 'mock' }
    );
  }

  const defaultInputTokens = estimateMessagesTokens(request.messages);
  const defaultOutputTokens = estimateTokens(text);
  const usage: LlmUsage = rawResult.usage ?? {
    inputTokens: defaultInputTokens,
    outputTokens: defaultOutputTokens,
    totalTokens: defaultInputTokens + defaultOutputTokens,
  };

  return {
    text,
    model: rawResult.model ?? config.model,
    provider: rawResult.provider ?? 'mock',
    usage,
    latencyMs: rawResult.latencyMs ?? elapsedMs,
  };
};
