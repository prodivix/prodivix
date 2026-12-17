import type { Stats } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  instrumentSourceWithPirIds as defaultInstrumentSourceWithPirIds,
  liftCodeToPir as defaultLiftCodeToPir,
  serializePirForLlm as defaultSerializePirForLlm,
  type PirDocument,
} from '@prodivix/code-pir';
import { formatLiftSummary } from '../formatters.js';
import type { CliDependencies, LiftCommandOptions } from '../types.js';

export interface LiftCommandResult {
  doc: PirDocument;
  outline: string;
  instrumented?: string;
  instrumentedPath?: string;
}

/**
 * Executes `prodivix lift <file>`: lifts React/TSX or HTML source to PIR,
 * prints coverage stats + suspected no-op handlers + LLM outline (or JSON),
 * and optionally writes a `data-pir-id`-instrumented copy.
 */
export const executeLiftCommand = async (
  rawFilePath: string,
  options: LiftCommandOptions,
  deps?: CliDependencies
): Promise<LiftCommandResult> => {
  const trimmedPath = rawFilePath.trim();
  if (!trimmedPath) {
    throw new Error('Input file path must be non-empty.');
  }

  const cwd = deps?.cwd ?? process.cwd();
  const stdout = deps?.io?.stdout ?? ((text: string) => console.log(text));
  const resolvedPath = path.resolve(cwd, trimmedPath);

  let fileStat: Stats;
  try {
    fileStat = await stat(resolvedPath);
  } catch {
    throw new Error(`Input file does not exist: "${resolvedPath}".`);
  }

  if (!fileStat.isFile()) {
    throw new Error(`Input path is not a file: "${resolvedPath}".`);
  }

  const source = await readFile(resolvedPath, 'utf8');
  const liftCodeToPir = deps?.liftCodeToPir ?? defaultLiftCodeToPir;
  const serializePirForLlm =
    deps?.serializePirForLlm ?? defaultSerializePirForLlm;
  const instrumentSourceWithPirIds =
    deps?.instrumentSourceWithPirIds ?? defaultInstrumentSourceWithPirIds;

  const doc = liftCodeToPir(source, { sourcePath: resolvedPath });
  const outline = serializePirForLlm(doc);

  let instrumented: string | undefined;
  let instrumentedPath: string | undefined;
  if (options.instrument?.trim()) {
    instrumentedPath = path.resolve(cwd, options.instrument.trim());
    instrumented = instrumentSourceWithPirIds(source, doc);
    await mkdir(path.dirname(instrumentedPath), { recursive: true });
    await writeFile(instrumentedPath, instrumented, 'utf8');
  }

  if (options.json) {
    stdout(JSON.stringify(doc, null, 2));
  } else {
    stdout(formatLiftSummary(doc, outline, { instrumentedPath }));
  }

  return {
    doc,
    outline,
    ...(instrumented !== undefined ? { instrumented } : {}),
    ...(instrumentedPath !== undefined ? { instrumentedPath } : {}),
  };
};
