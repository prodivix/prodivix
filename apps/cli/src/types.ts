import type {
  GenerateWebsiteOptions,
  LlmClient,
  LlmConfig,
  LlmProviderKind,
  RefineWebsiteFromEvalOptions,
  WebsiteFormat,
  WebsiteGenerationResult,
} from '@prodivix/ai';
import type {
  LiftCodeOptions,
  PirDocument,
  PirSourcePatch,
  SerializePirOptions,
} from '@prodivix/code-pir';
import type {
  EvalOptions,
  EvalRubricPack,
  WebEvalReport,
} from '@prodivix/web-eval';

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export interface CliDependencies {
  cwd?: string;
  env?: Record<string, string | undefined>;
  io?: CliIo;
  evaluateWebsite?: (options: EvalOptions) => Promise<WebEvalReport>;
  renderHtmlReport?: (report: WebEvalReport) => string;
  loadRubricPack?: (dirPath: string) => Promise<EvalRubricPack>;
  liftCodeToPir?: (source: string, options?: LiftCodeOptions) => PirDocument;
  instrumentSourceWithPirIds?: (source: string, doc: PirDocument) => string;
  applyPirPatchesToSource?: (
    source: string,
    doc: PirDocument,
    patches: readonly PirSourcePatch[]
  ) => string;
  serializePirForLlm?: (
    doc: PirDocument,
    options?: SerializePirOptions
  ) => string;
  resolveLlmConfigFromEnv?: (
    env?: Record<string, string | undefined>
  ) => LlmConfig | null;
  createLlmClient?: (config: LlmConfig) => LlmClient;
  generateWebsite?: (
    client: LlmClient,
    options: GenerateWebsiteOptions
  ) => Promise<WebsiteGenerationResult>;
  refineWebsiteFromEval?: (
    client: LlmClient,
    options: RefineWebsiteFromEvalOptions
  ) => Promise<WebsiteGenerationResult>;
}

export interface EvalCommandOptions {
  prompt: string;
  before?: string;
  editPrompt?: string;
  out?: string;
  jsonOut?: string;
  markdownOut?: string;
  includeScreenshots?: boolean;
  compactJson?: boolean;
  minScore?: number | string;
  failOnBlank?: boolean;
  json?: boolean;
  heuristicOnly?: boolean;
  agentic?: boolean;
  agenticSteps?: number | string;
  rubricDir?: string;
  chromiumPath?: string;
  provider?: string;
  model?: string;
}

export interface McpCommandOptions {
  rubricDir?: string;
  chromiumPath?: string;
}

export interface LiftCommandOptions {
  json?: boolean;
  instrument?: string;
}

export interface GenerateCommandOptions {
  prompt: string;
  out: string;
  format?: WebsiteFormat | string;
  eval?: boolean;
  autoFix?: boolean;
  provider?: string;
  model?: string;
}

export interface GenerateCommandResult {
  generation: WebsiteGenerationResult;
  outDir: string;
  writtenFiles: string[];
  initialEval?: WebEvalReport;
  refinedGeneration?: WebsiteGenerationResult;
  refinedEval?: WebEvalReport;
}

export interface ResolvedCliLlm {
  client?: LlmClient;
  label: string;
  provider?: LlmProviderKind;
  model?: string;
}
