import { describe, expect, it, vi } from 'vitest';
import {
  createLlmClient,
  createMockLlmClient,
  resolveLlmConfigFromEnv,
} from './client.js';
import { sanitizeSecrets } from './providers.js';
import { LlmClientError } from './types.js';
import type { LlmFetch, LlmMessage } from './types.js';

const createJsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

interface CapturedRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

const createMockFetch = (
  responseFactory: (captured: CapturedRequest) => Response | Promise<Response>
): { fetchImpl: LlmFetch; captured: CapturedRequest[] } => {
  const captured: CapturedRequest[] = [];
  const fetchImpl: LlmFetch = async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const rawHeaders = init?.headers;
    const headers: Record<string, string> = {};
    if (rawHeaders instanceof Headers) {
      rawHeaders.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
    } else if (rawHeaders && !Array.isArray(rawHeaders)) {
      for (const [key, value] of Object.entries(rawHeaders)) {
        headers[key.toLowerCase()] = String(value);
      }
    }
    const parsedBody =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};
    const entry: CapturedRequest = { url, headers, body: parsedBody };
    captured.push(entry);
    return responseFactory(entry);
  };
  return { fetchImpl, captured };
};

const sampleMultimodalMessages: LlmMessage[] = [
  { role: 'system', content: 'You are a strict evaluator.' },
  {
    role: 'user',
    content: [
      { type: 'text', text: 'Inspect this screenshot.' },
      { type: 'image', mimeType: 'image/png', base64: 'iVBORw0KGgo=' },
    ],
  },
];

describe('LlmClient provider adapters', () => {
  it('formats OpenAI Chat Completions multimodal and jsonMode requests and parses usage', async () => {
    const { fetchImpl, captured } = createMockFetch(() =>
      createJsonResponse({
        model: 'gpt-4.1-2025-04-14',
        choices: [{ message: { content: '{"score": 94}' } }],
        usage: {
          prompt_tokens: 120,
          completion_tokens: 18,
          total_tokens: 138,
        },
      })
    );

    const client = createLlmClient(
      {
        provider: 'openai',
        model: 'gpt-4.1',
        apiKey: 'sk-test-secret-openai-9999',
        temperature: 0.2,
      },
      { fetchImpl }
    );

    const { data, response } = await client.completeJson<{ score: number }>({
      messages: sampleMultimodalMessages,
      maxTokens: 512,
      validate: (value): value is { score: number } =>
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { score?: unknown }).score === 'number',
    });

    expect(data).toEqual({ score: 94 });
    expect(response.provider).toBe('openai');
    expect(response.model).toBe('gpt-4.1-2025-04-14');
    expect(response.usage).toEqual({
      inputTokens: 120,
      outputTokens: 18,
      totalTokens: 138,
    });

    expect(captured).toHaveLength(1);
    const req = captured[0]!;
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(req.headers.authorization).toBe('Bearer sk-test-secret-openai-9999');
    expect(req.body.model).toBe('gpt-4.1');
    expect(req.body.temperature).toBe(0.2);
    expect(req.body.max_tokens).toBe(512);
    expect(req.body.response_format).toEqual({ type: 'json_object' });
    expect(req.body.messages).toEqual([
      { role: 'system', content: 'You are a strict evaluator.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Inspect this screenshot.' },
          {
            type: 'image_url',
            image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' },
          },
        ],
      },
    ]);
  });

  it('supports openai-compatible endpoints with custom baseUrl and optional apiKey', async () => {
    const { fetchImpl, captured } = createMockFetch(() =>
      createJsonResponse({
        model: 'qwen2.5-vl',
        choices: [{ message: { content: 'Looks clean.' } }],
        usage: { prompt_tokens: 40, completion_tokens: 10 },
      })
    );

    const client = createLlmClient(
      {
        provider: 'openai-compatible',
        model: 'qwen2.5-vl',
        baseUrl: 'http://127.0.0.1:11434',
        headers: { 'X-Custom-Header': 'prodivix-local' },
      },
      { fetchImpl }
    );

    const response = await client.complete({
      messages: [{ role: 'user', content: 'Hello local model' }],
    });

    expect(response.text).toBe('Looks clean.');
    expect(response.usage).toEqual({
      inputTokens: 40,
      outputTokens: 10,
      totalTokens: 50,
    });
    const req = captured[0]!;
    expect(req.url).toBe('http://127.0.0.1:11434/v1/chat/completions');
    expect(req.headers.authorization).toBeUndefined();
    expect(req.headers['x-custom-header']).toBe('prodivix-local');
  });

  it('formats Anthropic Messages API requests with system separation and base64 image blocks', async () => {
    const { fetchImpl, captured } = createMockFetch(() =>
      createJsonResponse({
        model: 'claude-sonnet-4-5-20250929',
        content: [
          { type: 'text', text: 'Part 1. ' },
          { type: 'text', text: 'Part 2.' },
        ],
        usage: { input_tokens: 200, output_tokens: 35 },
      })
    );

    const client = createLlmClient(
      {
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        apiKey: 'sk-ant-secret-123456',
      },
      { fetchImpl }
    );

    const response = await client.complete({
      messages: sampleMultimodalMessages,
      maxTokens: 1024,
    });

    expect(response.text).toBe('Part 1. Part 2.');
    expect(response.provider).toBe('anthropic');
    expect(response.usage).toEqual({
      inputTokens: 200,
      outputTokens: 35,
      totalTokens: 235,
    });

    const req = captured[0]!;
    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.headers['x-api-key']).toBe('sk-ant-secret-123456');
    expect(req.headers['anthropic-version']).toBe('2023-06-01');
    expect(req.body.system).toBe('You are a strict evaluator.');
    expect(req.body.max_tokens).toBe(1024);
    expect(req.body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Inspect this screenshot.' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: 'iVBORw0KGgo=',
            },
          },
        ],
      },
    ]);
  });

  it('formats Gemini generateContent requests with systemInstruction, inlineData, and responseMimeType', async () => {
    const { fetchImpl, captured } = createMockFetch(() =>
      createJsonResponse({
        modelVersion: 'gemini-2.5-flash',
        candidates: [
          {
            content: {
              parts: [
                {
                  thought: true,
                  text: 'Internal reasoning should be skipped.',
                },
                { text: '{"bloatScore": 91}' },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 310,
          candidatesTokenCount: 22,
          totalTokenCount: 332,
        },
      })
    );

    const client = createLlmClient(
      {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        apiKey: 'AIzaSySecretKeyForUnitTest1234',
      },
      { fetchImpl }
    );

    const { data, response } = await client.completeJson<{
      bloatScore: number;
    }>({
      messages: [
        ...sampleMultimodalMessages,
        { role: 'assistant', content: 'Previous reply' },
        { role: 'user', content: 'Return JSON now.' },
      ],
      temperature: 0,
    });

    expect(data).toEqual({ bloatScore: 91 });
    expect(response.provider).toBe('gemini');
    expect(response.usage).toEqual({
      inputTokens: 310,
      outputTokens: 22,
      totalTokens: 332,
    });

    const req = captured[0]!;
    expect(req.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    );
    expect(req.url).not.toContain('AIzaSySecretKeyForUnitTest1234');
    expect(req.headers['x-goog-api-key']).toBe(
      'AIzaSySecretKeyForUnitTest1234'
    );
    expect(req.body.systemInstruction).toEqual({
      parts: [{ text: 'You are a strict evaluator.' }],
    });
    expect(req.body.generationConfig).toEqual({
      temperature: 0,
      responseMimeType: 'application/json',
    });
    expect(req.body.contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'Inspect this screenshot.' },
          {
            inlineData: {
              mimeType: 'image/png',
              data: 'iVBORw0KGgo=',
            },
          },
        ],
      },
      { role: 'model', parts: [{ text: 'Previous reply' }] },
      { role: 'user', parts: [{ text: 'Return JSON now.' }] },
    ]);
  });

  it('never leaks API keys or bearer tokens in HTTP or network error messages', async () => {
    const secretKey = 'sk-super-sensitive-api-key-987654';
    const { fetchImpl } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              message: `Invalid key ${secretKey} in Authorization: Bearer ${secretKey} (?key=${secretKey})`,
            },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
    );

    const client = createLlmClient(
      {
        provider: 'openai',
        model: 'gpt-4.1',
        apiKey: secretKey,
      },
      { fetchImpl }
    );

    let caughtError: unknown;
    try {
      await client.complete({ messages: [{ role: 'user', content: 'Hi' }] });
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(LlmClientError);
    const llmError = caughtError as LlmClientError;
    expect(llmError.code).toBe('HTTP_ERROR');
    expect(llmError.status).toBe(401);
    expect(llmError.message).not.toContain(secretKey);
    expect(llmError.message).toContain('[REDACTED]');

    const failingFetch: LlmFetch = async () => {
      throw new Error(`connect failed with x-goog-api-key: ${secretKey}`);
    };
    const geminiClient = createLlmClient(
      { provider: 'gemini', model: 'gemini-2.5-flash', apiKey: secretKey },
      { fetchImpl: failingFetch }
    );
    await expect(
      geminiClient.complete({ messages: [{ role: 'user', content: 'Hi' }] })
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });

    try {
      await geminiClient.complete({
        messages: [{ role: 'user', content: 'Hi' }],
      });
    } catch (error) {
      expect((error as Error).message).not.toContain(secretKey);
    }
  });

  it('supports deterministic Mock provider and respects AbortSignal', async () => {
    const handler = vi.fn(() => '```json\n{"ok": true}\n```');
    const client = createMockLlmClient(handler);

    const { data, response } = await client.completeJson<{ ok: boolean }>({
      messages: [{ role: 'user', content: 'Ping' }],
    });

    expect(data).toEqual({ ok: true });
    expect(response.provider).toBe('mock');
    expect(response.usage.totalTokens).toBeGreaterThan(0);
    expect(handler).toHaveBeenCalledTimes(1);

    const controller = new AbortController();
    controller.abort();
    await expect(
      client.complete({
        messages: [{ role: 'user', content: 'Aborted' }],
        signal: controller.signal,
      })
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('fails closed on missing API key, missing compatible baseUrl, and validation failure', async () => {
    const noKeyOpenAi = createLlmClient({
      provider: 'openai',
      model: 'gpt-4.1',
    });
    await expect(
      noKeyOpenAi.complete({ messages: [{ role: 'user', content: 'Hi' }] })
    ).rejects.toMatchObject({ code: 'AUTH_MISSING' });

    const noBaseCompat = createLlmClient({
      provider: 'openai-compatible',
      model: 'local-model',
    });
    await expect(
      noBaseCompat.complete({ messages: [{ role: 'user', content: 'Hi' }] })
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });

    const mockClient = createMockLlmClient(() => '{"wrong": 123}');
    await expect(
      mockClient.completeJson<{ required: string }>({
        messages: [{ role: 'user', content: 'Return required' }],
        validate: (value): value is { required: string } =>
          typeof value === 'object' &&
          value !== null &&
          typeof (value as { required?: unknown }).required === 'string',
      })
    ).rejects.toMatchObject({ code: 'JSON_VALIDATION_ERROR' });
  });

  it('redacts secrets via sanitizeSecrets helper even when key is only in URL query', () => {
    expect(
      sanitizeSecrets(
        'Bearer tok_abcdef12345 and https://x.dev/?key=unlistedSecret999'
      )
    ).toBe('Bearer [REDACTED] and https://x.dev/?key=[REDACTED]');
  });

  it('normalizes openai-compatible baseUrl variants and handles request timeout', async () => {
    const { fetchImpl, captured } = createMockFetch(() =>
      createJsonResponse({
        choices: [{ message: { content: 'ok' } }],
      })
    );

    const v1Client = createLlmClient(
      {
        provider: 'openai-compatible',
        model: 'local',
        baseUrl: 'http://localhost:8080/v1/',
      },
      { fetchImpl }
    );
    await v1Client.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(captured[0]?.url).toBe('http://localhost:8080/v1/chat/completions');

    const slowFetch: LlmFetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });

    const timeoutClient = createLlmClient(
      {
        provider: 'openai',
        model: 'gpt-4.1',
        apiKey: 'sk-timeout-test',
        timeoutMs: 25,
      },
      { fetchImpl: slowFetch }
    );

    await expect(
      timeoutClient.complete({ messages: [{ role: 'user', content: 'slow' }] })
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});

describe('resolveLlmConfigFromEnv', () => {
  it('prefers explicit PRODIVIX_LLM_* variables', () => {
    expect(
      resolveLlmConfigFromEnv({
        PRODIVIX_LLM_PROVIDER: 'openai-compatible',
        PRODIVIX_LLM_API_KEY: 'local-key',
        PRODIVIX_LLM_BASE_URL: 'http://localhost:8000/v1',
        PRODIVIX_LLM_MODEL: 'llama-3.3',
        PRODIVIX_LLM_TIMEOUT_MS: '15000',
        OPENAI_API_KEY: 'ignored-openai-key',
      })
    ).toEqual({
      provider: 'openai-compatible',
      apiKey: 'local-key',
      baseUrl: 'http://localhost:8000/v1',
      model: 'llama-3.3',
      timeoutMs: 15000,
    });
  });

  it('auto-detects OPENAI_API_KEY, ANTHROPIC_API_KEY, and GEMINI_API_KEY with default models', () => {
    expect(resolveLlmConfigFromEnv({ OPENAI_API_KEY: 'sk-open' })).toEqual({
      provider: 'openai',
      model: 'gpt-4.1',
      apiKey: 'sk-open',
    });

    expect(resolveLlmConfigFromEnv({ ANTHROPIC_API_KEY: 'sk-ant' })).toEqual({
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      apiKey: 'sk-ant',
    });

    expect(resolveLlmConfigFromEnv({ GEMINI_API_KEY: 'AIza-gem' })).toEqual({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'AIza-gem',
    });
  });

  it('returns null when no provider env vars are set and throws on unknown provider', () => {
    expect(resolveLlmConfigFromEnv({})).toBeNull();
    expect(() =>
      resolveLlmConfigFromEnv({ PRODIVIX_LLM_PROVIDER: 'unknown-vendor' })
    ).toThrow(LlmClientError);
  });
});
