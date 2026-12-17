import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  generateWebsite as defaultGenerateWebsite,
  refineWebsiteFromEval as defaultRefineWebsiteFromEval,
  type WebsiteFile,
  type WebsiteFormat,
  type WebsiteGenerationResult,
} from '@prodivix/ai';
import {
  liftCodeToPir as defaultLiftCodeToPir,
  serializePirForLlm as defaultSerializePirForLlm,
} from '@prodivix/code-pir';
import {
  evaluateWebsite as defaultEvaluateWebsite,
  type EvalTarget,
  type WebEvalReport,
} from '@prodivix/web-eval';
import { formatGenerateSummary } from '../formatters.js';
import { resolveCliLlmClient } from '../target.js';
import type {
  CliDependencies,
  GenerateCommandOptions,
  GenerateCommandResult,
} from '../types.js';

const parseFormat = (raw?: string): WebsiteFormat => {
  const normalized = (raw ?? 'react-tsx').trim().toLowerCase();
  if (normalized === 'react-tsx' || normalized === 'html') {
    return normalized;
  }
  throw new Error(
    `Unsupported format "${raw}". Expected "react-tsx" or "html".`
  );
};

/**
 * Resolves a model-supplied relative path safely inside `outDir`, failing
 * closed on absolute paths or `..` traversal escaping the output root.
 */
export const resolveSafeOutputFilePath = (
  outDir: string,
  relativeFilePath: string
): string => {
  const normalizedInput = relativeFilePath.trim().replaceAll('\\', '/');
  if (!normalizedInput) {
    throw new Error('Generated file path must be non-empty.');
  }
  if (path.isAbsolute(normalizedInput) || /^[a-zA-Z]:/.test(normalizedInput)) {
    throw new Error(
      `Generated file path "${relativeFilePath}" must be relative to output directory.`
    );
  }
  const resolvedOutDir = path.resolve(outDir);
  const candidate = path.resolve(resolvedOutDir, normalizedInput);
  const relative = path.relative(resolvedOutDir, candidate);
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `Generated file path "${relativeFilePath}" escapes output directory "${resolvedOutDir}".`
    );
  }
  return candidate;
};

const writeWebsiteFiles = async (
  outDir: string,
  files: readonly WebsiteFile[]
): Promise<string[]> => {
  const written: string[] = [];
  await mkdir(outDir, { recursive: true });
  for (const file of files) {
    const targetPath = resolveSafeOutputFilePath(outDir, file.path);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, file.content, 'utf8');
    written.push(targetPath);
  }
  return written;
};

const pickEntryFile = (
  files: readonly WebsiteFile[],
  entryFile: string
): WebsiteFile => {
  const normalizedEntry = entryFile.replaceAll('\\', '/');
  const exact = files.find(
    (file) => file.path.replaceAll('\\', '/') === normalizedEntry
  );
  if (exact) {
    return exact;
  }
  const first = files[0];
  if (!first) {
    throw new Error('Website generator returned zero files.');
  }
  return first;
};

const toEvalTargetFromFile = (
  file: WebsiteFile,
  outDir: string,
  format: WebsiteFormat
): EvalTarget => {
  const sourcePath = resolveSafeOutputFilePath(outDir, file.path);
  const ext = path.extname(file.path).toLowerCase();
  if (ext === '.html' || ext === '.htm' || format === 'html') {
    return {
      kind: 'html',
      html: file.content,
      sourcePath,
    };
  }
  return {
    kind: 'tsx',
    source: file.content,
    sourcePath,
  };
};

/**
 * Executes `prodivix generate`: generates website files via `@prodivix/ai`,
 * writes them safely into `--out`, and optionally runs `@prodivix/web-eval`
 * plus eval-guided auto-refinement (`--auto-fix`) with before/after comparison.
 */
export const executeGenerateCommand = async (
  options: GenerateCommandOptions,
  deps?: CliDependencies
): Promise<GenerateCommandResult> => {
  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new Error('--prompt must be a non-empty website description.');
  }
  const rawOut = options.out.trim();
  if (!rawOut) {
    throw new Error('--out must be a non-empty output directory path.');
  }

  const format = parseFormat(options.format);
  const cwd = deps?.cwd ?? process.cwd();
  const outDir = path.resolve(cwd, rawOut);
  const stdout = deps?.io?.stdout ?? ((text: string) => console.log(text));

  const llm = resolveCliLlmClient(
    {
      provider: options.provider,
      model: options.model,
      required: true,
    },
    deps
  );

  if (!llm.client) {
    throw new Error('Unable to initialize LLM client for generation.');
  }

  const generateWebsite = deps?.generateWebsite ?? defaultGenerateWebsite;
  const refineWebsiteFromEval =
    deps?.refineWebsiteFromEval ?? defaultRefineWebsiteFromEval;
  const evaluateWebsite = deps?.evaluateWebsite ?? defaultEvaluateWebsite;
  const liftCodeToPir = deps?.liftCodeToPir ?? defaultLiftCodeToPir;
  const serializePirForLlm =
    deps?.serializePirForLlm ?? defaultSerializePirForLlm;

  const generation = await generateWebsite(llm.client, {
    prompt,
    format,
  });

  let writtenFiles = await writeWebsiteFiles(outDir, generation.files);
  let initialEval: WebEvalReport | undefined;
  let refinedGeneration: WebsiteGenerationResult | undefined;
  let refinedEval: WebEvalReport | undefined;

  const shouldEval = Boolean(options.eval || options.autoFix);
  if (shouldEval) {
    const initialEntry = pickEntryFile(generation.files, generation.entryFile);
    const initialTarget = toEvalTargetFromFile(initialEntry, outDir, format);
    initialEval = await evaluateWebsite({
      prompt,
      target: initialTarget,
      llmClient: llm.client,
    });

    if (options.autoFix && initialEval.repairIssues.length > 0) {
      const pirDoc = liftCodeToPir(initialEntry.content, {
        sourcePath: initialEntry.path,
        framework: format,
      });
      const pirOutline = serializePirForLlm(pirDoc);

      refinedGeneration = await refineWebsiteFromEval(llm.client, {
        originalPrompt: prompt,
        files: generation.files,
        issues: initialEval.repairIssues,
        pirOutline,
      });

      writtenFiles = await writeWebsiteFiles(outDir, refinedGeneration.files);

      const refinedEntry = pickEntryFile(
        refinedGeneration.files,
        refinedGeneration.entryFile
      );
      const refinedTarget = toEvalTargetFromFile(refinedEntry, outDir, format);
      refinedEval = await evaluateWebsite({
        prompt,
        target: refinedTarget,
        beforeTarget: initialTarget,
        editPrompt:
          'Resolve WCAG, bloat, layout, and runtime evaluation issues while preserving intended layout.',
        llmClient: llm.client,
      });
    }
  }

  stdout(
    formatGenerateSummary({
      generation,
      outDir,
      writtenFiles,
      llmLabel: llm.label,
      initialEval,
      refinedGeneration,
      refinedEval,
    })
  );

  return {
    generation,
    outDir,
    writtenFiles,
    ...(initialEval ? { initialEval } : {}),
    ...(refinedGeneration ? { refinedGeneration } : {}),
    ...(refinedEval ? { refinedEval } : {}),
  };
};
