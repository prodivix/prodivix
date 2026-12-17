import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import type {
  EvalIssueForRepair,
  LlmClient,
  LlmConfig,
  LlmProviderKind,
  WebsiteFormat,
} from '@prodivix/ai';
import type {
  LiftCodeOptions,
  PirFramework,
  PirSourcePatch,
} from '@prodivix/code-pir';
import type { EvalTarget } from '@prodivix/web-eval';
import {
  runDemoEdit,
  runDemoGenerate,
  runDemoRefine,
} from './demoGenerator.ts';
import {
  closeActiveProjectPreviewServer,
  createDirectoryProjectSession,
  createUrlProjectSession,
  readProjectFileBySession,
} from './projectImport.ts';

type CodePirModule = typeof import('@prodivix/code-pir');
type AiModule = typeof import('@prodivix/ai');
type WebEvalModule = typeof import('@prodivix/web-eval');

interface ClientLlmConfigInput {
  provider?: LlmProviderKind;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const VALID_PROVIDERS = new Set<LlmProviderKind>([
  'openai',
  'anthropic',
  'gemini',
  'openai-compatible',
  'mock',
]);

const sendJson = (
  res: ServerResponse,
  statusCode: number,
  payload: unknown
): void => {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
};

const readJsonBody = async (
  req: IncomingMessage
): Promise<Record<string, unknown>> => {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Request payload exceeds 2 MiB limit.');
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
};

const readHeaderString = (
  req: IncomingMessage,
  headerName: string
): string | undefined => {
  const value = req.headers[headerName.toLowerCase()];
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (Array.isArray(value) && value[0] && value[0].trim().length > 0) {
    return value[0].trim();
  }
  return undefined;
};

const parseClientLlmConfig = (
  body: Record<string, unknown>,
  req: IncomingMessage
): ClientLlmConfigInput | null => {
  const rawConfig = body.llmConfig;
  const headerApiKey = readHeaderString(req, 'x-prodivix-api-key');

  if (
    typeof rawConfig !== 'object' ||
    rawConfig === null ||
    Array.isArray(rawConfig)
  ) {
    return headerApiKey ? { apiKey: headerApiKey } : null;
  }

  const record = rawConfig as Record<string, unknown>;
  const provider =
    typeof record.provider === 'string' &&
    VALID_PROVIDERS.has(record.provider as LlmProviderKind)
      ? (record.provider as LlmProviderKind)
      : undefined;
  const model =
    typeof record.model === 'string' && record.model.trim().length > 0
      ? record.model.trim()
      : undefined;
  const apiKey =
    headerApiKey ??
    (typeof record.apiKey === 'string' && record.apiKey.trim().length > 0
      ? record.apiKey.trim()
      : undefined);
  const baseUrl =
    typeof record.baseUrl === 'string' && record.baseUrl.trim().length > 0
      ? record.baseUrl.trim()
      : undefined;

  if (!provider && !model && !apiKey && !baseUrl) {
    return null;
  }
  return { provider, model, apiKey, baseUrl };
};

const resolveRequestLlmClient = (
  ai: AiModule,
  clientInput: ClientLlmConfigInput | null
): { client: LlmClient | null; secretValues: (string | undefined)[] } => {
  const secretValues: (string | undefined)[] = [clientInput?.apiKey];

  if (
    clientInput?.apiKey &&
    clientInput.provider &&
    clientInput.provider !== 'mock'
  ) {
    const config: LlmConfig = {
      provider: clientInput.provider,
      model:
        clientInput.model ?? ai.DEFAULT_PROVIDER_MODELS[clientInput.provider],
      apiKey: clientInput.apiKey,
      ...(clientInput.baseUrl ? { baseUrl: clientInput.baseUrl } : {}),
    };
    return { client: ai.createLlmClient(config), secretValues };
  }

  const envConfig = ai.resolveLlmConfigFromEnv();
  if (!envConfig) {
    return { client: null, secretValues };
  }
  secretValues.push(envConfig.apiKey);

  const mergedProvider = clientInput?.provider ?? envConfig.provider;
  const mergedConfig: LlmConfig = {
    ...envConfig,
    provider: mergedProvider,
    model:
      clientInput?.model ??
      (clientInput?.provider
        ? ai.DEFAULT_PROVIDER_MODELS[mergedProvider]
        : envConfig.model),
    ...(clientInput?.apiKey ? { apiKey: clientInput.apiKey } : {}),
    ...(clientInput?.baseUrl ? { baseUrl: clientInput.baseUrl } : {}),
  };

  return { client: ai.createLlmClient(mergedConfig), secretValues };
};

const parseDirectEvalTarget = (raw: unknown): EvalTarget | null => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (
    record.kind === 'directory' &&
    typeof record.dirPath === 'string' &&
    record.dirPath.trim().length > 0
  ) {
    const resolved = path.resolve(record.dirPath.trim());
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Evaluation directory not found: ${resolved}`);
    }
    return { kind: 'directory', dirPath: resolved };
  }
  if (
    record.kind === 'url' &&
    typeof record.url === 'string' &&
    record.url.trim().length > 0
  ) {
    const parsed = new URL(record.url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Evaluation URL must use http:// or https://.');
    }
    return { kind: 'url', url: parsed.toString() };
  }
  return null;
};

const toEvalTarget = (
  source: string,
  framework: PirFramework | undefined,
  sourcePath: string | undefined
): EvalTarget => {
  const isTsx =
    framework === 'react-tsx' ||
    (sourcePath !== undefined && /\.(?:tsx|jsx)$/i.test(sourcePath));
  if (isTsx) {
    return { kind: 'tsx', source, sourcePath };
  }
  return { kind: 'html', html: source, sourcePath };
};

const resolveFormat = (
  framework: unknown,
  sourcePath?: string
): WebsiteFormat => {
  if (framework === 'react-tsx' || framework === 'html') {
    return framework;
  }
  if (sourcePath && /\.(?:tsx|jsx)$/i.test(sourcePath)) {
    return 'react-tsx';
  }
  return 'html';
};

const createWorkspaceLoaders = (devServer?: ViteDevServer) => {
  const loadCodePir = async (): Promise<CodePirModule> => {
    try {
      return await import('@prodivix/code-pir');
    } catch (error) {
      if (devServer) {
        return (await devServer.ssrLoadModule(
          '@prodivix/code-pir'
        )) as CodePirModule;
      }
      throw error;
    }
  };

  const loadAi = async (): Promise<AiModule> => {
    try {
      return await import('@prodivix/ai');
    } catch (error) {
      if (devServer) {
        return (await devServer.ssrLoadModule('@prodivix/ai')) as AiModule;
      }
      throw error;
    }
  };

  const loadWebEval = async (): Promise<WebEvalModule> => {
    try {
      return await import('@prodivix/web-eval');
    } catch (error) {
      if (devServer) {
        return (await devServer.ssrLoadModule(
          '@prodivix/web-eval'
        )) as WebEvalModule;
      }
      throw error;
    }
  };

  return { loadCodePir, loadAi, loadWebEval };
};

const renderTsxPreviewIfApplicable = async (
  framework: PirFramework,
  source: string,
  sourcePath: string | undefined,
  loadWebEval: () => Promise<WebEvalModule>
): Promise<{ previewHtml?: string; previewError?: string }> => {
  if (framework !== 'react-tsx') {
    return {};
  }
  try {
    const webEval = await loadWebEval();
    const rendered = await webEval.renderTsxPreviewHtml(source, {
      sourcePath,
      instrumentPirIds: true,
    });
    return { previewHtml: rendered.html };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to compile React TSX preview.';
    return { previewError: message };
  }
};

const attachStudioMiddleware = (
  server: ViteDevServer | PreviewServer,
  devServer?: ViteDevServer
): void => {
  const { loadCodePir, loadAi, loadWebEval } =
    createWorkspaceLoaders(devServer);

  server.httpServer?.once('close', () => {
    void closeActiveProjectPreviewServer();
  });

  server.middlewares.use(async (req, res, next) => {
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/api/')) {
      next();
      return;
    }

    const pathname = rawUrl.split('?')[0] ?? rawUrl;
    const method = (req.method ?? 'GET').toUpperCase();
    const secretsToScrub: (string | undefined)[] = [];

    try {
      if (method === 'GET' && pathname === '/api/status') {
        const ai = await loadAi();
        const envConfig = ai.resolveLlmConfigFromEnv();
        sendJson(res, 200, {
          serverConfigured: envConfig !== null,
          provider: envConfig?.provider ?? null,
          model: envConfig?.model ?? null,
          demoFallbackAvailable: true,
        });
        return;
      }

      if (method !== 'POST') {
        sendJson(res, 405, { error: `Method ${method} not allowed.` });
        return;
      }

      const body = await readJsonBody(req);

      if (pathname === '/api/import-project') {
        const kind = body.kind;
        if (kind === 'directory') {
          const dirPath =
            typeof body.dirPath === 'string' ? body.dirPath.trim() : '';
          if (!dirPath) {
            sendJson(res, 400, {
              error: 'A project directory path is required.',
            });
            return;
          }
          const [codePir, webEval] = await Promise.all([
            loadCodePir(),
            loadWebEval(),
          ]);
          const imported = await createDirectoryProjectSession(
            dirPath,
            webEval.startStaticDirectoryServer
          );
          const activeFile = imported.activeFile;
          const activeSource = imported.activeSource;
          const pir = activeSource
            ? codePir.liftCodeToPir(activeSource, {
                sourcePath: activeFile ?? undefined,
                framework: 'auto',
              })
            : null;
          const pirOutline = pir ? codePir.serializePirForLlm(pir) : '';

          sendJson(res, 200, {
            sessionId: imported.session.sessionId,
            name: imported.session.name,
            kind: 'directory',
            dirPath: imported.session.dirPath,
            projectType: imported.session.projectType,
            files: imported.session.files,
            activeFile,
            source: activeSource,
            framework: pir?.framework ?? 'html',
            pir,
            pirOutline,
            previewUrl: imported.previewUrl,
            previewNotice: imported.previewNotice,
            evalTarget: imported.evalTarget,
          });
          return;
        }

        if (kind === 'url') {
          const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
          if (!rawUrl) {
            sendJson(res, 400, { error: 'A live URL is required.' });
            return;
          }
          const codePir = await loadCodePir();
          const { session, fetchedHtml } =
            await createUrlProjectSession(rawUrl);
          const pir = fetchedHtml
            ? codePir.liftCodeToPir(fetchedHtml, {
                sourcePath: 'index.html',
                framework: 'html',
              })
            : null;
          const pirOutline = pir ? codePir.serializePirForLlm(pir) : '';

          sendJson(res, 200, {
            sessionId: session.sessionId,
            name: session.name,
            kind: 'url',
            url: session.url,
            projectType: session.projectType,
            files: [],
            activeFile: 'index.html',
            source: fetchedHtml,
            framework: 'html',
            pir,
            pirOutline,
            previewUrl: session.url ?? rawUrl,
            previewNotice: null,
            evalTarget: { kind: 'url', url: session.url ?? rawUrl },
          });
          return;
        }

        sendJson(res, 400, {
          error: 'Import kind must be "directory" or "url".',
        });
        return;
      }

      if (pathname === '/api/project-file') {
        const sessionId =
          typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
        const filePath =
          typeof body.filePath === 'string' ? body.filePath.trim() : '';
        if (!sessionId || !filePath) {
          sendJson(res, 400, {
            error: 'Both sessionId and filePath are required.',
          });
          return;
        }
        const codePir = await loadCodePir();
        const loaded = readProjectFileBySession(sessionId, filePath);
        const pir = codePir.liftCodeToPir(loaded.source, {
          sourcePath: loaded.filePath,
          framework: 'auto',
        });
        const pirOutline = codePir.serializePirForLlm(pir);

        sendJson(res, 200, {
          filePath: loaded.filePath,
          source: loaded.source,
          framework: pir.framework,
          pir,
          pirOutline,
        });
        return;
      }

      if (pathname === '/api/lift') {
        const source = typeof body.source === 'string' ? body.source : '';
        const sourcePath =
          typeof body.sourcePath === 'string' ? body.sourcePath : undefined;
        const framework =
          body.framework === 'html' ||
          body.framework === 'react-tsx' ||
          body.framework === 'astro' ||
          body.framework === 'auto'
            ? (body.framework as LiftCodeOptions['framework'])
            : 'auto';

        const codePir = await loadCodePir();
        const pir = codePir.liftCodeToPir(source, { sourcePath, framework });
        const instrumentedSource = codePir.instrumentSourceWithPirIds(
          source,
          pir
        );
        const llmOutline = codePir.serializePirForLlm(pir);
        const tsxPreview = await renderTsxPreviewIfApplicable(
          pir.framework,
          source,
          pir.sourcePath,
          loadWebEval
        );

        sendJson(res, 200, {
          pir,
          instrumentedSource,
          llmOutline,
          ...tsxPreview,
        });
        return;
      }

      if (pathname === '/api/patch') {
        const source = typeof body.source === 'string' ? body.source : '';
        const sourcePath =
          typeof body.sourcePath === 'string' ? body.sourcePath : undefined;
        const framework =
          body.framework === 'html' ||
          body.framework === 'react-tsx' ||
          body.framework === 'astro' ||
          body.framework === 'auto'
            ? (body.framework as LiftCodeOptions['framework'])
            : 'auto';

        const rawPatches = Array.isArray(body.patches)
          ? (body.patches as PirSourcePatch[])
          : body.patch
            ? [body.patch as PirSourcePatch]
            : [];

        if (rawPatches.length === 0) {
          sendJson(res, 400, { error: 'At least one PIR patch is required.' });
          return;
        }

        const codePir = await loadCodePir();
        const currentPir = codePir.liftCodeToPir(source, {
          sourcePath,
          framework,
        });
        const nextSource = codePir.applyPirPatchesToSource(
          source,
          currentPir,
          rawPatches
        );
        const nextPir = codePir.liftCodeToPir(nextSource, {
          sourcePath,
          framework,
        });
        const instrumentedSource = codePir.instrumentSourceWithPirIds(
          nextSource,
          nextPir
        );
        const llmOutline = codePir.serializePirForLlm(nextPir);
        const tsxPreview = await renderTsxPreviewIfApplicable(
          nextPir.framework,
          nextSource,
          nextPir.sourcePath,
          loadWebEval
        );

        sendJson(res, 200, {
          source: nextSource,
          pir: nextPir,
          instrumentedSource,
          llmOutline,
          ...tsxPreview,
        });
        return;
      }

      if (pathname === '/api/eval') {
        const prompt =
          typeof body.prompt === 'string' && body.prompt.trim().length > 0
            ? body.prompt.trim()
            : 'Evaluate this website for WCAG accessibility, unrequested bloat, and layout quality.';
        const directTarget = parseDirectEvalTarget(body.evalTarget);
        const source = typeof body.source === 'string' ? body.source : '';
        if (!directTarget && !source.trim()) {
          sendJson(res, 400, {
            error: 'Website source or evalTarget is required for /api/eval.',
          });
          return;
        }

        const sourcePath =
          typeof body.sourcePath === 'string' ? body.sourcePath : undefined;
        const framework =
          body.framework === 'html' ||
          body.framework === 'react-tsx' ||
          body.framework === 'astro'
            ? body.framework
            : undefined;
        const beforeSource =
          typeof body.beforeSource === 'string' &&
          body.beforeSource.trim().length > 0
            ? body.beforeSource
            : undefined;
        const beforeFramework =
          body.beforeFramework === 'html' ||
          body.beforeFramework === 'react-tsx' ||
          body.beforeFramework === 'astro'
            ? body.beforeFramework
            : framework;
        const editPrompt =
          typeof body.editPrompt === 'string' &&
          body.editPrompt.trim().length > 0
            ? body.editPrompt.trim()
            : undefined;
        const useLlmJudges = body.useLlmJudges !== false;
        const runAgenticProbe = body.runAgenticProbe === true;
        const rawMaxAgentSteps =
          typeof body.maxAgentSteps === 'number' &&
          Number.isFinite(body.maxAgentSteps) &&
          body.maxAgentSteps >= 1
            ? Math.min(20, Math.floor(body.maxAgentSteps))
            : undefined;
        const rubricDir =
          typeof body.rubricDir === 'string' && body.rubricDir.trim().length > 0
            ? body.rubricDir.trim()
            : undefined;
        const chromiumExecutablePath =
          typeof body.chromiumExecutablePath === 'string' &&
          body.chromiumExecutablePath.trim().length > 0
            ? body.chromiumExecutablePath.trim()
            : undefined;
        const includeScreenshots = body.includeScreenshots !== false;

        const [ai, webEval] = await Promise.all([loadAi(), loadWebEval()]);
        const clientInput = parseClientLlmConfig(body, req);
        const { client, secretValues } = useLlmJudges
          ? resolveRequestLlmClient(ai, clientInput)
          : { client: null, secretValues: [] };
        secretsToScrub.push(...secretValues);

        const rubricPack = rubricDir
          ? await webEval.loadRubricPack(rubricDir)
          : undefined;

        const target =
          directTarget ?? toEvalTarget(source, framework, sourcePath);
        const beforeTarget = beforeSource
          ? toEvalTarget(beforeSource, beforeFramework, sourcePath)
          : undefined;

        const report = await webEval.evaluateWebsite({
          prompt,
          target,
          beforeTarget,
          editPrompt,
          llmClient: client ?? undefined,
          runAgenticProbe: Boolean(runAgenticProbe && client),
          maxAgentSteps: rawMaxAgentSteps,
          rubricPack,
          chromiumExecutablePath,
          includeScreenshots,
        });

        sendJson(res, 200, {
          report,
          usedLlmJudges: client !== null,
        });
        return;
      }

      if (pathname === '/api/generate') {
        const prompt =
          typeof body.prompt === 'string' ? body.prompt.trim() : '';
        if (!prompt) {
          sendJson(res, 400, { error: 'A non-empty prompt is required.' });
          return;
        }
        const format = resolveFormat(body.format);
        const stylePreference =
          typeof body.stylePreference === 'string'
            ? body.stylePreference
            : undefined;

        const [ai, codePir] = await Promise.all([loadAi(), loadCodePir()]);
        const clientInput = parseClientLlmConfig(body, req);
        const { client, secretValues } = resolveRequestLlmClient(
          ai,
          clientInput
        );
        secretsToScrub.push(...secretValues);

        const mode = client ? 'llm' : 'demo';
        const result = client
          ? await ai.generateWebsite(client, {
              prompt,
              format,
              stylePreference,
            })
          : runDemoGenerate(prompt, format);

        const entry =
          result.files.find((f) => f.path === result.entryFile) ??
          result.files[0];
        const nextSource = entry?.content ?? '';
        const pir = codePir.liftCodeToPir(nextSource, {
          sourcePath: result.entryFile,
          framework: format,
        });
        const instrumentedSource = codePir.instrumentSourceWithPirIds(
          nextSource,
          pir
        );
        const llmOutline = codePir.serializePirForLlm(pir);
        const tsxPreview = await renderTsxPreviewIfApplicable(
          pir.framework,
          nextSource,
          pir.sourcePath,
          loadWebEval
        );

        sendJson(res, 200, {
          ...result,
          source: nextSource,
          mode,
          pir,
          instrumentedSource,
          llmOutline,
          ...tsxPreview,
        });
        return;
      }

      if (pathname === '/api/edit') {
        const originalPrompt =
          typeof body.originalPrompt === 'string' ? body.originalPrompt : '';
        const editPrompt =
          typeof body.editPrompt === 'string' ? body.editPrompt.trim() : '';
        const source = typeof body.source === 'string' ? body.source : '';
        if (!editPrompt || !source.trim()) {
          sendJson(res, 400, {
            error: 'Both editPrompt and source are required for /api/edit.',
          });
          return;
        }
        const sourcePath =
          typeof body.sourcePath === 'string' ? body.sourcePath : 'index.html';
        const format = resolveFormat(body.framework, sourcePath);

        const [ai, codePir] = await Promise.all([loadAi(), loadCodePir()]);
        const currentPir = codePir.liftCodeToPir(source, {
          sourcePath,
          framework: format,
        });
        const currentOutline = codePir.serializePirForLlm(currentPir);

        const clientInput = parseClientLlmConfig(body, req);
        const { client, secretValues } = resolveRequestLlmClient(
          ai,
          clientInput
        );
        secretsToScrub.push(...secretValues);

        const mode = client ? 'llm' : 'demo';
        const result = client
          ? await ai.editWebsite(client, {
              originalPrompt,
              editPrompt,
              files: [{ path: sourcePath, content: source }],
              pirOutline: currentOutline,
            })
          : runDemoEdit(
              source,
              sourcePath,
              editPrompt,
              currentPir,
              codePir.applyPirPatchesToSource
            );

        const entry =
          result.files.find((f) => f.path === result.entryFile) ??
          result.files[0];
        const nextSource = entry?.content ?? source;
        const pir = codePir.liftCodeToPir(nextSource, {
          sourcePath: result.entryFile,
          framework: format,
        });
        const instrumentedSource = codePir.instrumentSourceWithPirIds(
          nextSource,
          pir
        );
        const llmOutline = codePir.serializePirForLlm(pir);
        const tsxPreview = await renderTsxPreviewIfApplicable(
          pir.framework,
          nextSource,
          pir.sourcePath,
          loadWebEval
        );

        sendJson(res, 200, {
          ...result,
          source: nextSource,
          mode,
          pir,
          instrumentedSource,
          llmOutline,
          ...tsxPreview,
        });
        return;
      }

      if (pathname === '/api/refine') {
        const originalPrompt =
          typeof body.originalPrompt === 'string' ? body.originalPrompt : '';
        const source = typeof body.source === 'string' ? body.source : '';
        const issues = Array.isArray(body.issues)
          ? (body.issues as EvalIssueForRepair[])
          : [];
        if (!source.trim()) {
          sendJson(res, 400, { error: 'Source is required for /api/refine.' });
          return;
        }
        const sourcePath =
          typeof body.sourcePath === 'string' ? body.sourcePath : 'index.html';
        const format = resolveFormat(body.framework, sourcePath);
        const editPrompt =
          typeof body.editPrompt === 'string' ? body.editPrompt : undefined;

        const [ai, codePir] = await Promise.all([loadAi(), loadCodePir()]);
        const currentPir = codePir.liftCodeToPir(source, {
          sourcePath,
          framework: format,
        });
        const currentOutline = codePir.serializePirForLlm(currentPir);

        const clientInput = parseClientLlmConfig(body, req);
        const { client, secretValues } = resolveRequestLlmClient(
          ai,
          clientInput
        );
        secretsToScrub.push(...secretValues);

        const mode = client ? 'llm' : 'demo';
        const result = client
          ? await ai.refineWebsiteFromEval(client, {
              originalPrompt,
              files: [{ path: sourcePath, content: source }],
              issues,
              pirOutline: currentOutline,
              editPrompt,
            })
          : runDemoRefine(
              source,
              sourcePath,
              currentPir,
              issues,
              codePir.applyPirPatchesToSource
            );

        const entry =
          result.files.find((f) => f.path === result.entryFile) ??
          result.files[0];
        const nextSource = entry?.content ?? source;
        const pir = codePir.liftCodeToPir(nextSource, {
          sourcePath: result.entryFile,
          framework: format,
        });
        const instrumentedSource = codePir.instrumentSourceWithPirIds(
          nextSource,
          pir
        );
        const llmOutline = codePir.serializePirForLlm(pir);
        const tsxPreview = await renderTsxPreviewIfApplicable(
          pir.framework,
          nextSource,
          pir.sourcePath,
          loadWebEval
        );

        sendJson(res, 200, {
          ...result,
          source: nextSource,
          mode,
          pir,
          instrumentedSource,
          llmOutline,
          ...tsxPreview,
        });
        return;
      }

      sendJson(res, 404, { error: `Unknown studio API route: ${pathname}` });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      let safeMessage = rawMessage;
      try {
        const ai = await loadAi();
        safeMessage = ai.sanitizeSecrets(rawMessage, secretsToScrub);
      } catch {
        for (const secret of secretsToScrub) {
          if (secret && secret.length > 0) {
            safeMessage = safeMessage.split(secret).join('[REDACTED]');
          }
        }
      }
      sendJson(res, 500, { error: safeMessage });
    }
  });
};

/**
 * Vite dev & preview middleware exposing Prodivix Studio v2's local Node engines
 * (`@prodivix/code-pir`, `@prodivix/ai`, and `@prodivix/web-eval`) over JSON APIs
 * while keeping the browser client bundle featherweight.
 */
export const studioApiPlugin = (): Plugin => ({
  name: 'prodivix-studio-api',
  configureServer(server) {
    attachStudioMiddleware(server, server);
  },
  configurePreviewServer(server) {
    attachStudioMiddleware(server);
  },
});
