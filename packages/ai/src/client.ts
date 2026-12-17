import { extractJsonFromText } from './json.js';
import {
  invokeAnthropic,
  invokeGemini,
  invokeMock,
  invokeOpenAiCompatible,
  sanitizeSecrets,
} from './providers.js';
import { LlmClientError } from './types.js';
import type {
  LlmClient,
  LlmClientOptions,
  LlmCompleteJsonRequest,
  LlmCompleteRequest,
  LlmConfig,
  LlmMockHandler,
  LlmProviderKind,
  LlmResponse,
} from './types.js';

export const DEFAULT_PROVIDER_MODELS: Readonly<
  Record<LlmProviderKind, string>
> = Object.freeze({
  openai: 'gpt-4.1',
  anthropic: 'claude-sonnet-4-5',
  gemini: 'gemini-2.5-flash',
  'openai-compatible': 'gpt-4.1',
  mock: 'mock-v1',
});

const VALID_PROVIDERS: ReadonlySet<string> = new Set<LlmProviderKind>([
  'openai',
  'anthropic',
  'gemini',
  'openai-compatible',
  'mock',
]);

const isProviderKind = (value: string): value is LlmProviderKind =>
  VALID_PROVIDERS.has(value);

const readDefaultEnv = (): Record<string, string | undefined> => {
  const maybeProcess = (globalThis as { process?: { env?: unknown } }).process;
  if (
    maybeProcess &&
    typeof maybeProcess.env === 'object' &&
    maybeProcess.env !== null
  ) {
    return maybeProcess.env as Record<string, string | undefined>;
  }
  return {};
};

const readEnvString = (
  env: Record<string, string | undefined>,
  key: string
): string | undefined => {
  const value = env[key];
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const readEnvNumber = (
  env: Record<string, string | undefined>,
  key: string
): number | undefined => {
  const raw = readEnvString(env, key);
  if (raw === undefined) {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const applyOptionalEnvTuning = (
  config: LlmConfig,
  env: Record<string, string | undefined>
): LlmConfig => {
  const timeoutMs = readEnvNumber(env, 'PRODIVIX_LLM_TIMEOUT_MS');
  const temperature = readEnvNumber(env, 'PRODIVIX_LLM_TEMPERATURE');
  const maxTokens = readEnvNumber(env, 'PRODIVIX_LLM_MAX_TOKENS');

  if (timeoutMs !== undefined && timeoutMs > 0) {
    config.timeoutMs = timeoutMs;
  }
  if (temperature !== undefined && temperature >= 0) {
    config.temperature = temperature;
  }
  if (maxTokens !== undefined && maxTokens > 0) {
    config.maxTokens = Math.floor(maxTokens);
  }
  return config;
};

/**
 * Resolves an `LlmConfig` from environment variables.
 *
 * Precedence:
 * 1. Explicit `PRODIVIX_LLM_PROVIDER` (+ `PRODIVIX_LLM_API_KEY`, `PRODIVIX_LLM_BASE_URL`, `PRODIVIX_LLM_MODEL`)
 * 2. Explicit `PRODIVIX_LLM_BASE_URL` (treated as `openai-compatible`)
 * 3. Auto-detection: `OPENAI_API_KEY` (`gpt-4.1`), `ANTHROPIC_API_KEY` (`claude-sonnet-4-5`),
 *    `GEMINI_API_KEY` (`gemini-2.5-flash`).
 *
 * Returns `null` when no provider configuration or API key is present.
 */
export const resolveLlmConfigFromEnv = (
  env: Record<string, string | undefined> = readDefaultEnv()
): LlmConfig | null => {
  const explicitProvider = readEnvString(env, 'PRODIVIX_LLM_PROVIDER');
  const explicitApiKey = readEnvString(env, 'PRODIVIX_LLM_API_KEY');
  const explicitBaseUrl = readEnvString(env, 'PRODIVIX_LLM_BASE_URL');
  const explicitModel = readEnvString(env, 'PRODIVIX_LLM_MODEL');

  if (explicitProvider !== undefined) {
    const normalized = explicitProvider.toLowerCase();
    if (!isProviderKind(normalized)) {
      throw new LlmClientError(
        'CONFIG_INVALID',
        `Unsupported PRODIVIX_LLM_PROVIDER "${explicitProvider}". Expected one of: openai, anthropic, gemini, openai-compatible, mock.`
      );
    }

    const fallbackKeyByProvider: Record<LlmProviderKind, string | undefined> = {
      openai: readEnvString(env, 'OPENAI_API_KEY'),
      'openai-compatible': readEnvString(env, 'OPENAI_API_KEY'),
      anthropic: readEnvString(env, 'ANTHROPIC_API_KEY'),
      gemini:
        readEnvString(env, 'GEMINI_API_KEY') ??
        readEnvString(env, 'GOOGLE_API_KEY'),
      mock: undefined,
    };

    const apiKey = explicitApiKey ?? fallbackKeyByProvider[normalized];
    const config: LlmConfig = {
      provider: normalized,
      model: explicitModel ?? DEFAULT_PROVIDER_MODELS[normalized],
    };
    if (apiKey !== undefined) {
      config.apiKey = apiKey;
    }
    if (explicitBaseUrl !== undefined) {
      config.baseUrl = explicitBaseUrl;
    }
    return applyOptionalEnvTuning(config, env);
  }

  if (explicitBaseUrl !== undefined) {
    const apiKey = explicitApiKey ?? readEnvString(env, 'OPENAI_API_KEY');
    const config: LlmConfig = {
      provider: 'openai-compatible',
      model: explicitModel ?? DEFAULT_PROVIDER_MODELS['openai-compatible'],
      baseUrl: explicitBaseUrl,
    };
    if (apiKey !== undefined) {
      config.apiKey = apiKey;
    }
    return applyOptionalEnvTuning(config, env);
  }

  const openAiKey = readEnvString(env, 'OPENAI_API_KEY');
  if (openAiKey !== undefined) {
    return applyOptionalEnvTuning(
      {
        provider: 'openai',
        model: explicitModel ?? DEFAULT_PROVIDER_MODELS.openai,
        apiKey: openAiKey,
      },
      env
    );
  }

  const anthropicKey = readEnvString(env, 'ANTHROPIC_API_KEY');
  if (anthropicKey !== undefined) {
    return applyOptionalEnvTuning(
      {
        provider: 'anthropic',
        model: explicitModel ?? DEFAULT_PROVIDER_MODELS.anthropic,
        apiKey: anthropicKey,
      },
      env
    );
  }

  const geminiKey = readEnvString(env, 'GEMINI_API_KEY');
  if (geminiKey !== undefined) {
    return applyOptionalEnvTuning(
      {
        provider: 'gemini',
        model: explicitModel ?? DEFAULT_PROVIDER_MODELS.gemini,
        apiKey: geminiKey,
      },
      env
    );
  }

  return null;
};

/**
 * Creates a thin multimodal `LlmClient` backed by native `fetch` adapters
 * (OpenAI, Anthropic, Gemini, OpenAI-compatible) or an in-process mock handler.
 */
export const createLlmClient = (
  config: LlmConfig,
  options?: LlmClientOptions
): LlmClient => {
  if (!isProviderKind(config.provider)) {
    throw new LlmClientError(
      'UNSUPPORTED_PROVIDER',
      `Unsupported LLM provider "${String(config.provider)}".`
    );
  }
  if (typeof config.model !== 'string' || config.model.trim().length === 0) {
    throw new LlmClientError(
      'CONFIG_INVALID',
      'LlmConfig.model must be a non-empty string.',
      { provider: config.provider }
    );
  }

  const frozenConfig: LlmConfig = Object.freeze({
    ...config,
    model: config.model.trim(),
  });
  const fetchImpl = options?.fetchImpl ?? config.fetchImpl;
  const mockHandler = options?.mockHandler ?? config.mockHandler;

  const complete = async (
    request: LlmCompleteRequest
  ): Promise<LlmResponse> => {
    if (!Array.isArray(request.messages) || request.messages.length === 0) {
      throw new LlmClientError(
        'CONFIG_INVALID',
        'LlmCompleteRequest.messages must contain at least one message.',
        { provider: frozenConfig.provider }
      );
    }

    switch (frozenConfig.provider) {
      case 'openai':
      case 'openai-compatible':
        return invokeOpenAiCompatible(frozenConfig, request, fetchImpl);
      case 'anthropic':
        return invokeAnthropic(frozenConfig, request, fetchImpl);
      case 'gemini':
        return invokeGemini(frozenConfig, request, fetchImpl);
      case 'mock':
        return invokeMock(frozenConfig, request, mockHandler);
    }
  };

  const completeJson = async <T = unknown>(
    request: LlmCompleteJsonRequest<T>
  ): Promise<{ data: T; response: LlmResponse }> => {
    const response = await complete({
      messages: request.messages,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      jsonMode: true,
      signal: request.signal,
    });

    let parsed: unknown;
    try {
      parsed = extractJsonFromText(response.text);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new LlmClientError(
        'JSON_PARSE_ERROR',
        `Failed to parse JSON from ${frozenConfig.provider} response: ${sanitizeSecrets(reason, [frozenConfig.apiKey])}`,
        { provider: frozenConfig.provider, cause: error }
      );
    }

    if (request.validate && !request.validate(parsed)) {
      throw new LlmClientError(
        'JSON_VALIDATION_ERROR',
        `Parsed JSON from ${frozenConfig.provider} failed schema validation.`,
        { provider: frozenConfig.provider }
      );
    }

    return {
      data: parsed as T,
      response,
    };
  };

  return {
    config: frozenConfig,
    complete,
    completeJson,
  };
};

/**
 * Convenience constructor for a deterministic mock `LlmClient`.
 */
export const createMockLlmClient = (
  mockHandler?: LlmMockHandler,
  overrides?: Partial<Omit<LlmConfig, 'provider' | 'mockHandler'>>
): LlmClient =>
  createLlmClient({
    provider: 'mock',
    model: overrides?.model ?? DEFAULT_PROVIDER_MODELS.mock,
    ...overrides,
    mockHandler,
  });
