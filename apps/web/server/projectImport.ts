import fs from 'node:fs';
import path from 'node:path';
import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';

export type DetectedProjectType = 'react-vite' | 'astro' | 'html' | 'unknown';

export interface StaticDirectoryServerHandle {
  url: string;
  basePath: string;
  close: () => Promise<void>;
}

export type StartStaticDirectoryServer = (
  dirPath: string
) => Promise<StaticDirectoryServerHandle>;

export interface ProjectSession {
  sessionId: string;
  name: string;
  kind: 'directory' | 'url';
  dirPath?: string;
  distDir?: string;
  url?: string;
  projectType: DetectedProjectType;
  files: string[];
}

const MAX_PROJECT_SESSIONS = 16;
const MAX_DISCOVERED_FILES = 80;
const MAX_PROJECT_FILE_BYTES = 2 * 1024 * 1024;
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.astro',
  '.next',
  '.nuxt',
  '.turbo',
  'build',
  'out',
  'coverage',
]);
const UI_FILE_EXT_RE = /\.(?:tsx|jsx|astro|html|htm)$/i;

const sessions = new Map<string, ProjectSession>();
let nextSessionSeq = 1;
let activeStaticServer: StaticDirectoryServerHandle | null = null;

export const closeActiveProjectPreviewServer = async (): Promise<void> => {
  const current = activeStaticServer;
  activeStaticServer = null;
  if (!current) return;
  try {
    await current.close();
  } catch {
    // Ignore shutdown errors on already-closed loopback preview server.
  }
};

const registerSession = (session: ProjectSession): void => {
  sessions.set(session.sessionId, session);
  while (sessions.size > MAX_PROJECT_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey === undefined) break;
    sessions.delete(oldestKey);
  }
};

export const getProjectSession = (sessionId: string): ProjectSession | null =>
  sessions.get(sessionId) ?? null;

const isWithinRoot = (rootDir: string, candidatePath: string): boolean => {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedCandidate = path.resolve(candidatePath);
  if (normalizedCandidate === normalizedRoot) {
    return true;
  }
  const rootWithSep = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : `${normalizedRoot}${path.sep}`;
  if (process.platform === 'win32') {
    return normalizedCandidate
      .toLowerCase()
      .startsWith(rootWithSep.toLowerCase());
  }
  return normalizedCandidate.startsWith(rootWithSep);
};

const detectProjectMeta = (
  dirPath: string
): { name: string; projectType: DetectedProjectType } => {
  let name = path.basename(dirPath) || 'Project';
  let projectType: DetectedProjectType = 'unknown';

  const pkgPath = path.join(dirPath, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const raw = fs.readFileSync(pkgPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.name === 'string' && record.name.trim().length > 0) {
          name = record.name.trim();
        }
        const deps: Record<string, unknown> = {
          ...(typeof record.dependencies === 'object' &&
          record.dependencies !== null
            ? (record.dependencies as Record<string, unknown>)
            : {}),
          ...(typeof record.devDependencies === 'object' &&
          record.devDependencies !== null
            ? (record.devDependencies as Record<string, unknown>)
            : {}),
        };
        if (Object.prototype.hasOwnProperty.call(deps, 'astro')) {
          projectType = 'astro';
        } else if (
          Object.prototype.hasOwnProperty.call(deps, 'react') ||
          Object.prototype.hasOwnProperty.call(deps, 'vite')
        ) {
          projectType = 'react-vite';
        }
      }
    } catch {
      // Ignore malformed package.json and continue with folder heuristics.
    }
  }

  if (projectType === 'unknown') {
    const entries = fs.readdirSync(dirPath);
    if (entries.some((entry) => /^astro\.config\./i.test(entry))) {
      projectType = 'astro';
    } else if (
      fs.existsSync(path.join(dirPath, 'index.html')) &&
      !fs.existsSync(path.join(dirPath, 'src'))
    ) {
      projectType = 'html';
    }
  }

  return { name, projectType };
};

const discoverUiFiles = (dirPath: string): string[] => {
  const discovered: string[] = [];

  const walk = (currentDir: string): void => {
    if (discovered.length >= MAX_DISCOVERED_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => compareUnicodeCodePoints(a.name, b.name));

    for (const entry of entries) {
      if (discovered.length >= MAX_DISCOVERED_FILES) break;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(fullPath);
      } else if (entry.isFile() && UI_FILE_EXT_RE.test(entry.name)) {
        const rel = path.relative(dirPath, fullPath).split(path.sep).join('/');
        discovered.push(rel);
      }
    }
  };

  const srcDir = path.join(dirPath, 'src');
  if (fs.existsSync(srcDir) && fs.statSync(srcDir).isDirectory()) {
    walk(srcDir);
  }

  try {
    const topEntries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of topEntries) {
      if (discovered.length >= MAX_DISCOVERED_FILES) break;
      if (entry.isFile() && /\.(?:html|htm)$/i.test(entry.name)) {
        if (!discovered.includes(entry.name)) {
          discovered.push(entry.name);
        }
      }
    }
  } catch {
    // Ignore read errors on top-level entries.
  }

  discovered.sort(compareUnicodeCodePoints);
  return discovered.slice(0, MAX_DISCOVERED_FILES);
};

const pickDefaultEntryFile = (files: readonly string[]): string | null => {
  const preferred = [
    'src/App.tsx',
    'src/App.jsx',
    'src/pages/index.astro',
    'src/pages/index.tsx',
    'src/pages/index.jsx',
    'index.html',
  ];
  for (const candidate of preferred) {
    if (files.includes(candidate)) {
      return candidate;
    }
  }
  return files[0] ?? null;
};

/**
 * Inspects a local project directory read-only, discovers UI files, and mounts
 * any built static `dist/` output via `@prodivix/web-eval`'s shared static server
 * so subpath builds (e.g. Vite `base: "/App/"`) serve identically to production.
 */
export const createDirectoryProjectSession = async (
  rawDirPath: string,
  startStaticDirectoryServer: StartStaticDirectoryServer
): Promise<{
  session: ProjectSession;
  activeFile: string | null;
  activeSource: string;
  previewUrl: string | null;
  previewNotice: string | null;
  evalTarget: { kind: 'directory'; dirPath: string } | null;
}> => {
  const resolvedDir = path.resolve(rawDirPath.trim());
  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Project folder not found: ${resolvedDir}`);
  }
  const stat = fs.statSync(resolvedDir);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${resolvedDir}`);
  }

  const { name, projectType } = detectProjectMeta(resolvedDir);
  const files = discoverUiFiles(resolvedDir);
  const activeFile = pickDefaultEntryFile(files);
  const activeSource = activeFile
    ? readProjectFileFromRoot(resolvedDir, activeFile)
    : '';

  const distCandidate = path.join(resolvedDir, 'dist');
  const hasDistIndex = fs.existsSync(path.join(distCandidate, 'index.html'));
  const hasSrcDir = fs.existsSync(path.join(resolvedDir, 'src'));
  const hasRootIndex = fs.existsSync(path.join(resolvedDir, 'index.html'));

  let distDir: string | undefined;
  if (hasDistIndex) {
    distDir = distCandidate;
  } else if (hasRootIndex && (!hasSrcDir || projectType === 'html')) {
    distDir = resolvedDir;
  }

  await closeActiveProjectPreviewServer();

  let previewUrl: string | null = null;
  if (distDir) {
    const handle = await startStaticDirectoryServer(distDir);
    activeStaticServer = handle;
    previewUrl = handle.url;
  }

  const sessionId = `proj-${nextSessionSeq++}`;
  const session: ProjectSession = {
    sessionId,
    name,
    kind: 'directory',
    dirPath: resolvedDir,
    distDir,
    projectType,
    files,
  };
  registerSession(session);

  const previewNotice = distDir
    ? null
    : 'No built dist/ folder found. Inspect source files in PIR or Code, or connect a running dev server URL.';
  const evalTarget = distDir
    ? ({ kind: 'directory', dirPath: distDir } as const)
    : null;

  return {
    session,
    activeFile,
    activeSource,
    previewUrl,
    previewNotice,
    evalTarget,
  };
};

export const createUrlProjectSession = async (
  rawUrl: string
): Promise<{
  session: ProjectSession;
  fetchedHtml: string;
}> => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  await closeActiveProjectPreviewServer();

  const normalizedUrl = parsed.toString();
  const sessionId = `proj-${nextSessionSeq++}`;
  const session: ProjectSession = {
    sessionId,
    name: parsed.host || normalizedUrl,
    kind: 'url',
    url: normalizedUrl,
    projectType: 'html',
    files: [],
  };
  registerSession(session);

  let fetchedHtml = '';
  try {
    const response = await fetch(normalizedUrl, {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    const contentType = response.headers.get('content-type') ?? '';
    if (response.ok && /html/i.test(contentType)) {
      const text = await response.text();
      if (text.length <= MAX_PROJECT_FILE_BYTES) {
        fetchedHtml = text;
      }
    }
  } catch {
    // Best-effort initial HTML fetch; live iframe & Playwright URL eval still work.
  }

  return { session, fetchedHtml };
};

export const readProjectFileFromRoot = (
  rootDir: string,
  relativePath: string
): string => {
  const cleaned = relativePath.trim();
  if (!cleaned || cleaned.includes('\0')) {
    throw new Error('Invalid project file path.');
  }
  const resolved = path.resolve(rootDir, cleaned);
  if (!isWithinRoot(rootDir, resolved)) {
    throw new Error('File path escapes imported project root.');
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`Project file not found: ${cleaned}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${cleaned}`);
  }
  if (stat.size > MAX_PROJECT_FILE_BYTES) {
    throw new Error(`File exceeds 2 MiB limit: ${cleaned}`);
  }
  return fs.readFileSync(resolved, 'utf8');
};

export const readProjectFileBySession = (
  sessionId: string,
  relativePath: string
): { filePath: string; source: string } => {
  const session = getProjectSession(sessionId);
  if (!session || session.kind !== 'directory' || !session.dirPath) {
    throw new Error(`Unknown directory project session: ${sessionId}`);
  }
  const normalizedRel = relativePath.trim().replace(/\\/g, '/');
  const source = readProjectFileFromRoot(session.dirPath, normalizedRel);
  return { filePath: normalizedRel, source };
};
