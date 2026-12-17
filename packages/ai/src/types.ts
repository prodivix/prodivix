export type LlmProviderKind =
  'openai' | 'anthropic' | 'gemini' | 'openai-compatible' | 'mock';

export type LlmImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface LlmTextPart {
  type: 'text';
  text: string;
}

export interface LlmImagePart {
  type: 'image';
  mimeType: LlmImageMimeType;
  base64: string;
}

export type LlmContentPart = LlmTextPart | LlmImagePart;

export type LlmRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string | LlmContentPart[];
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface LlmResponse {
  text: string;
  model: string;
  provider: LlmProviderKind;
  usage: LlmUsage;
  latencyMs: number;
}

export interface LlmCompleteRequest {
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  signal?: AbortSignal;
}

export interface LlmCompleteJsonRequest<T> {
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  validate?: (value: unknown) => value is T;
  signal?: AbortSignal;
}

export type LlmFetch = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export type LlmMockHandler = (
  request: LlmCompleteRequest,
  config: LlmConfig
) => string | Partial<LlmResponse> | Promise<string | Partial<LlmResponse>>;

export interface LlmConfig {
  provider: LlmProviderKind;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  temperature?: number;
  maxTokens?: number;
  headers?: Record<string, string>;
  fetchImpl?: LlmFetch;
  mockHandler?: LlmMockHandler;
}

export interface LlmClientOptions {
  fetchImpl?: LlmFetch;
  mockHandler?: LlmMockHandler;
}

export interface LlmClient {
  readonly config: LlmConfig;
  complete(request: LlmCompleteRequest): Promise<LlmResponse>;
  completeJson<T = unknown>(
    request: LlmCompleteJsonRequest<T>
  ): Promise<{ data: T; response: LlmResponse }>;
}

export type LlmErrorCode =
  | 'AUTH_MISSING'
  | 'CONFIG_INVALID'
  | 'HTTP_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK_ERROR'
  | 'EMPTY_RESPONSE'
  | 'JSON_PARSE_ERROR'
  | 'JSON_VALIDATION_ERROR'
  | 'UNSUPPORTED_PROVIDER';

/**
 * Structured error thrown by `@prodivix/ai` clients and website agents.
 * Messages are always sanitized to avoid leaking provider API keys or auth headers.
 */
export class LlmClientError extends Error {
  readonly code: LlmErrorCode;
  readonly provider?: LlmProviderKind;
  readonly status?: number;

  constructor(
    code: LlmErrorCode,
    message: string,
    options?: {
      provider?: LlmProviderKind;
      status?: number;
      cause?: unknown;
    }
  ) {
    super(
      message,
      options?.cause !== undefined ? { cause: options.cause } : undefined
    );
    this.name = 'LlmClientError';
    this.code = code;
    if (options?.provider !== undefined) {
      this.provider = options.provider;
    }
    if (options?.status !== undefined) {
      this.status = options.status;
    }
  }
}

export interface WebsiteFile {
  path: string;
  content: string;
}

export type WebsiteFormat = 'react-tsx' | 'html';

export type EvalIssueCategory = 'wcag' | 'bloat' | 'layout' | 'runtime';

export type EvalIssueSeverity = 'critical' | 'serious' | 'moderate' | 'minor';

export interface EvalIssueForRepair {
  category: EvalIssueCategory;
  severity: EvalIssueSeverity;
  summary: string;
  selector?: string;
  pirNodeId?: string;
  sourceHint?: string;
  suggestedAction?: string;
}

export interface WebsiteGenerationResult {
  files: WebsiteFile[];
  entryFile: string;
  summary: string;
  usage: LlmUsage;
  latencyMs: number;
}

export interface GenerateWebsiteOptions {
  prompt: string;
  format?: WebsiteFormat;
  stylePreference?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface EditWebsiteOptions {
  originalPrompt: string;
  editPrompt: string;
  files: readonly WebsiteFile[];
  pirOutline?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface RefineWebsiteFromEvalOptions {
  originalPrompt: string;
  files: readonly WebsiteFile[];
  issues: readonly EvalIssueForRepair[];
  pirOutline?: string;
  editPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface WebsiteSnapshot {
  id: string;
  label: string;
  createdAt: string;
  prompt?: string;
  files: WebsiteFile[];
}

export interface SnapshotPushInput {
  label: string;
  files: readonly WebsiteFile[];
  prompt?: string;
  id?: string;
  createdAt?: string;
}

export interface SnapshotHistoryOptions {
  maxSnapshots?: number;
  now?: () => Date | string;
}
