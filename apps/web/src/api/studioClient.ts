import type {
  EvalIssueForRepair,
  LlmProviderKind,
  LlmUsage,
  WebsiteFile,
  WebsiteFormat,
} from '@prodivix/ai';
import type {
  PirDocument,
  PirFramework,
  PirSourcePatch,
} from '@prodivix/code-pir';
import type { EvalTarget, WebEvalReport } from '@prodivix/web-eval';

export interface ByokLlmSettings {
  provider: LlmProviderKind;
  model: string;
  apiKey: string;
  baseUrl: string;
  useLlmJudges: boolean;
  runAgenticProbe: boolean;
  maxAgentSteps?: number;
  rubricDir: string;
  chromiumExecutablePath: string;
}

export interface StudioStatusResponse {
  serverConfigured: boolean;
  provider: LlmProviderKind | null;
  model: string | null;
  demoFallbackAvailable: boolean;
}

export interface LiftResponse {
  pir: PirDocument;
  instrumentedSource: string;
  llmOutline: string;
  previewHtml?: string;
  previewError?: string;
}

export interface PatchResponse extends LiftResponse {
  source: string;
}

export interface ProjectImportResponse {
  sessionId: string;
  name: string;
  kind: 'directory' | 'url';
  dirPath?: string;
  url?: string;
  projectType: 'react-vite' | 'astro' | 'html' | 'unknown';
  files: string[];
  activeFile: string | null;
  source: string;
  framework: PirFramework;
  pir: PirDocument | null;
  pirOutline: string;
  previewUrl: string | null;
  previewNotice: string | null;
  evalTarget:
    | { kind: 'directory'; dirPath: string }
    | { kind: 'url'; url: string }
    | null;
}

export interface ProjectFileResponse {
  filePath: string;
  source: string;
  framework: PirFramework;
  pir: PirDocument;
  pirOutline: string;
}

export interface EvalResponse {
  report: WebEvalReport;
  usedLlmJudges: boolean;
}

export interface AiMutationResponse extends LiftResponse {
  entryFile: string;
  files: WebsiteFile[];
  source: string;
  summary: string;
  mode: 'llm' | 'demo';
  usage: LlmUsage;
  latencyMs: number;
}

const buildLlmHeadersAndPayload = (
  byok?: ByokLlmSettings
): {
  headers: Record<string, string>;
  llmConfig?: {
    provider?: LlmProviderKind;
    model?: string;
    baseUrl?: string;
  };
} => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (!byok) {
    return { headers };
  }
  const trimmedKey = byok.apiKey.trim();
  if (trimmedKey) {
    headers['x-prodivix-api-key'] = trimmedKey;
  }
  const llmConfig: {
    provider?: LlmProviderKind;
    model?: string;
    baseUrl?: string;
  } = {};
  if (byok.provider && byok.provider !== 'mock') {
    llmConfig.provider = byok.provider;
  }
  if (byok.model.trim()) {
    llmConfig.model = byok.model.trim();
  }
  if (byok.baseUrl.trim()) {
    llmConfig.baseUrl = byok.baseUrl.trim();
  }
  return {
    headers,
    llmConfig: Object.keys(llmConfig).length > 0 ? llmConfig : undefined,
  };
};

const requestJson = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, init);
  const text = await response.text();
  let parsed: unknown = null;
  if (text.trim().length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        `Unexpected non-JSON response (${response.status}) from ${url}.`
      );
    }
  }
  if (!response.ok) {
    const errorMessage =
      typeof parsed === 'object' &&
      parsed !== null &&
      'error' in parsed &&
      typeof (parsed as { error: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Request to ${url} failed with HTTP ${response.status}.`;
    throw new Error(errorMessage);
  }
  return parsed as T;
};

export const fetchStudioStatus = (): Promise<StudioStatusResponse> =>
  requestJson<StudioStatusResponse>('/api/status');

export const liftSourceApi = (params: {
  source: string;
  sourcePath?: string;
  framework?: PirFramework | 'auto';
}): Promise<LiftResponse> =>
  requestJson<LiftResponse>('/api/lift', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

export const patchSourceApi = (params: {
  source: string;
  sourcePath?: string;
  framework?: PirFramework | 'auto';
  patch?: PirSourcePatch;
  patches?: PirSourcePatch[];
}): Promise<PatchResponse> =>
  requestJson<PatchResponse>('/api/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

export const importProjectApi = (
  params:
    | { kind: 'directory'; dirPath: string; prompt?: string }
    | { kind: 'url'; url: string; prompt?: string }
): Promise<ProjectImportResponse> =>
  requestJson<ProjectImportResponse>('/api/import-project', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

export const fetchProjectFileApi = (params: {
  sessionId: string;
  filePath: string;
}): Promise<ProjectFileResponse> =>
  requestJson<ProjectFileResponse>('/api/project-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

export const evaluateWebsiteApi = (params: {
  prompt: string;
  source: string;
  sourcePath?: string;
  framework?: PirFramework;
  evalTarget?: EvalTarget | null;
  beforeSource?: string;
  beforeFramework?: PirFramework;
  editPrompt?: string;
  byok?: ByokLlmSettings;
}): Promise<EvalResponse> => {
  const { headers, llmConfig } = buildLlmHeadersAndPayload(params.byok);
  return requestJson<EvalResponse>('/api/eval', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prompt: params.prompt,
      source: params.source,
      sourcePath: params.sourcePath,
      framework: params.framework,
      evalTarget: params.evalTarget ?? undefined,
      beforeSource: params.beforeSource,
      beforeFramework: params.beforeFramework,
      editPrompt: params.editPrompt,
      useLlmJudges: params.byok?.useLlmJudges ?? true,
      runAgenticProbe: params.byok?.runAgenticProbe ?? false,
      maxAgentSteps: params.byok?.maxAgentSteps,
      rubricDir: params.byok?.rubricDir.trim() || undefined,
      chromiumExecutablePath:
        params.byok?.chromiumExecutablePath.trim() || undefined,
      includeScreenshots: true,
      llmConfig,
    }),
  });
};

export const generateWebsiteApi = (params: {
  prompt: string;
  format?: WebsiteFormat;
  stylePreference?: string;
  byok?: ByokLlmSettings;
}): Promise<AiMutationResponse> => {
  const { headers, llmConfig } = buildLlmHeadersAndPayload(params.byok);
  return requestJson<AiMutationResponse>('/api/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prompt: params.prompt,
      format: params.format ?? 'html',
      stylePreference: params.stylePreference,
      llmConfig,
    }),
  });
};

export const editWebsiteApi = (params: {
  originalPrompt: string;
  editPrompt: string;
  source: string;
  sourcePath?: string;
  framework?: PirFramework;
  byok?: ByokLlmSettings;
}): Promise<AiMutationResponse> => {
  const { headers, llmConfig } = buildLlmHeadersAndPayload(params.byok);
  return requestJson<AiMutationResponse>('/api/edit', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      originalPrompt: params.originalPrompt,
      editPrompt: params.editPrompt,
      source: params.source,
      sourcePath: params.sourcePath,
      framework: params.framework,
      llmConfig,
    }),
  });
};

export const refineWebsiteApi = (params: {
  originalPrompt: string;
  source: string;
  sourcePath?: string;
  framework?: PirFramework;
  issues: readonly EvalIssueForRepair[];
  editPrompt?: string;
  byok?: ByokLlmSettings;
}): Promise<AiMutationResponse> => {
  const { headers, llmConfig } = buildLlmHeadersAndPayload(params.byok);
  return requestJson<AiMutationResponse>('/api/refine', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      originalPrompt: params.originalPrompt,
      source: params.source,
      sourcePath: params.sourcePath,
      framework: params.framework,
      issues: params.issues,
      editPrompt: params.editPrompt,
      llmConfig,
    }),
  });
};
