import {
  SnapshotHistory,
  type EvalIssueForRepair,
  type WebsiteFormat,
  type WebsiteSnapshot,
} from '@prodivix/ai';
import type {
  PirDocument,
  PirFramework,
  PirSourcePatch,
} from '@prodivix/code-pir';
import type { EvalTarget, WebEvalReport } from '@prodivix/web-eval';
import { PdxTag } from '@prodivix/ui';
import { AlertCircle, Layers, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  editWebsiteApi,
  evaluateWebsiteApi,
  fetchProjectFileApi,
  fetchStudioStatus,
  generateWebsiteApi,
  importProjectApi,
  liftSourceApi,
  patchSourceApi,
  refineWebsiteApi,
  type ByokLlmSettings,
  type StudioStatusResponse,
} from '@/api/studioClient';
import {
  ImportModal,
  type ImportSubmission,
  type ProjectImportSubmission,
} from '@/components/ImportModal';
import { LeftSidebar } from '@/components/LeftSidebar';
import { PirInspectorPanel } from '@/components/PirInspectorPanel';
import { PreviewStage, type ScreenshotTabKey } from '@/components/PreviewStage';
import { SettingsModal } from '@/components/SettingsModal';
import {
  IMPORTED_PRESET_ID,
  TopBar,
  type CenterStageMode,
  type ViewportMode,
} from '@/components/TopBar';
import { WebEvalPanel } from '@/components/WebEvalPanel';
import { SHOWCASE_PRESETS, type ShowcasePreset } from '@/presets/sampleSites';
import {
  applyStudioTheme,
  getInitialThemeMode,
  type StudioThemeMode,
} from '@/theme/themeRuntime';

type RightInspectorTab = 'pir' | 'eval';

const initHistoryForPreset = (
  preset: ShowcasePreset
): {
  history: SnapshotHistory;
  baselineId: string | null;
} => {
  const history = new SnapshotHistory({ maxSnapshots: 50 });
  let baselineId: string | null = null;

  if (preset.beforeSource) {
    const beforeSnap = history.push({
      label: 'Baseline (Before Edit)',
      prompt: preset.prompt,
      files: [{ path: preset.sourcePath, content: preset.beforeSource }],
    });
    baselineId = beforeSnap.id;
    history.push({
      label: 'After Edit (Showcase)',
      prompt: preset.editPrompt ?? preset.prompt,
      files: [{ path: preset.sourcePath, content: preset.source }],
    });
  } else {
    history.push({
      label: `Preset: ${preset.name}`,
      prompt: preset.prompt,
      files: [{ path: preset.sourcePath, content: preset.source }],
    });
  }

  return { history, baselineId };
};

const inferFrameworkFromPath = (path: string, code?: string): PirFramework => {
  if (/\.astro$/i.test(path)) {
    return 'astro';
  }
  if (/\.(?:tsx|jsx)$/i.test(path)) {
    return 'react-tsx';
  }
  if (/\.(?:html|htm)$/i.test(path)) {
    return 'html';
  }
  if (code && /^\s*---[\r\n]/.test(code)) {
    return 'astro';
  }
  if (code && /^\s*(?:<!doctype\s+html|<html\b)/i.test(code)) {
    return 'html';
  }
  return 'react-tsx';
};

export default function App() {
  const initialPreset = SHOWCASE_PRESETS[0]!;
  const initialHistoryBundle = useMemo(
    () => initHistoryForPreset(initialPreset),
    []
  );

  const historyRef = useRef<SnapshotHistory>(initialHistoryBundle.history);

  const [themeMode, setThemeMode] = useState<StudioThemeMode>(() =>
    getInitialThemeMode()
  );
  const [activePresetId, setActivePresetId] = useState<string>(
    initialPreset.id
  );
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [sourcePath, setSourcePath] = useState<string>(
    initialPreset.sourcePath
  );
  const [framework, setFramework] = useState<PirFramework>(
    initialPreset.framework
  );
  const [source, setSource] = useState<string>(initialPreset.source);
  const [instrumentedSource, setInstrumentedSource] = useState<string>(
    initialPreset.source
  );
  const [compiledPreviewHtml, setCompiledPreviewHtml] = useState<string | null>(
    null
  );
  const [externalPreviewUrl, setExternalPreviewUrl] = useState<string | null>(
    null
  );
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [projectSessionId, setProjectSessionId] = useState<string | null>(null);
  const [projectFiles, setProjectFiles] = useState<string[]>([]);
  const [projectEvalTarget, setProjectEvalTarget] = useState<EvalTarget | null>(
    null
  );
  const [isImportingProject, setIsImportingProject] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pir, setPir] = useState<PirDocument | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [originalPrompt, setOriginalPrompt] = useState<string>(
    initialPreset.prompt
  );
  const [editPrompt, setEditPrompt] = useState<string>(
    initialPreset.editPrompt ?? ''
  );
  const [generateFormat, setGenerateFormat] = useState<WebsiteFormat>('html');

  const [snapshots, setSnapshots] = useState<WebsiteSnapshot[]>(() =>
    initialHistoryBundle.history.list()
  );
  const [currentSnapshotId, setCurrentSnapshotId] = useState<string | null>(
    () => initialHistoryBundle.history.current()?.id ?? null
  );
  const [canUndo, setCanUndo] = useState<boolean>(() =>
    initialHistoryBundle.history.canUndo()
  );
  const [canRedo, setCanRedo] = useState<boolean>(() =>
    initialHistoryBundle.history.canRedo()
  );
  const [baselineSnapshotId, setBaselineSnapshotId] = useState<string | null>(
    initialHistoryBundle.baselineId
  );

  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [centerMode, setCenterMode] = useState<CenterStageMode>('preview');
  const [rightTab, setRightTab] = useState<RightInspectorTab>('pir');
  const [screenshotTab, setScreenshotTab] =
    useState<ScreenshotTabKey>('desktopSom');

  const [evalReport, setEvalReport] = useState<WebEvalReport | null>(null);
  const [usedLlmJudges, setUsedLlmJudges] = useState(false);

  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isPatching, setIsPatching] = useState(false);
  const [isAiBusy, setIsAiBusy] = useState(false);
  const [lastAiMessage, setLastAiMessage] = useState<string | null>(null);
  const [lastAiMode, setLastAiMode] = useState<'llm' | 'demo' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [serverStatus, setServerStatus] = useState<StudioStatusResponse | null>(
    null
  );
  const [byokSettings, setByokSettings] = useState<ByokLlmSettings>({
    provider: 'openai',
    model: 'gpt-4.1',
    apiKey: '',
    baseUrl: '',
    useLlmJudges: true,
    runAgenticProbe: false,
    rubricDir: '',
    chromiumExecutablePath: '',
  });

  const liftRequestIdRef = useRef(0);
  const skipNextAutoLiftRef = useRef(false);

  const syncHistoryState = useCallback(() => {
    setSnapshots(historyRef.current.list());
    setCurrentSnapshotId(historyRef.current.current()?.id ?? null);
    setCanUndo(historyRef.current.canUndo());
    setCanRedo(historyRef.current.canRedo());
  }, []);

  useEffect(() => {
    applyStudioTheme(themeMode);
  }, [themeMode]);

  useEffect(() => {
    let active = true;
    fetchStudioStatus()
      .then((status) => {
        if (active) setServerStatus(status);
      })
      .catch(() => {
        if (active) {
          setServerStatus({
            serverConfigured: false,
            provider: null,
            model: null,
            demoFallbackAvailable: true,
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const performLift = useCallback(
    async (
      codeToLift: string,
      path: string,
      fw: PirFramework
    ): Promise<void> => {
      const requestId = ++liftRequestIdRef.current;
      try {
        const result = await liftSourceApi({
          source: codeToLift,
          sourcePath: path,
          framework: fw,
        });
        if (requestId !== liftRequestIdRef.current) return;
        setPir(result.pir);
        setInstrumentedSource(result.instrumentedSource);
        setCompiledPreviewHtml(result.previewHtml ?? null);
        setPreviewError(result.previewError ?? null);
        setSelectedNodeId((prev) =>
          prev && Object.prototype.hasOwnProperty.call(result.pir.nodes, prev)
            ? prev
            : null
        );
      } catch (error) {
        if (requestId !== liftRequestIdRef.current) return;
        const message =
          error instanceof Error ? error.message : 'Failed to lift source.';
        setErrorMessage(message);
      }
    },
    []
  );

  useEffect(() => {
    if (skipNextAutoLiftRef.current) {
      skipNextAutoLiftRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void performLift(source, sourcePath, framework);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [source, sourcePath, framework, performLift]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      if (presetId === IMPORTED_PRESET_ID) return;
      const preset = SHOWCASE_PRESETS.find((item) => item.id === presetId);
      if (!preset) return;

      const { history, baselineId } = initHistoryForPreset(preset);
      historyRef.current = history;
      syncHistoryState();

      setActivePresetId(preset.id);
      setImportedFileName(null);
      setSourcePath(preset.sourcePath);
      setFramework(preset.framework);
      setSource(preset.source);
      setInstrumentedSource(preset.source);
      setCompiledPreviewHtml(null);
      setExternalPreviewUrl(null);
      setPreviewNotice(null);
      setPreviewError(null);
      setProjectSessionId(null);
      setProjectFiles([]);
      setProjectEvalTarget(null);
      setOriginalPrompt(preset.prompt);
      setEditPrompt(preset.editPrompt ?? '');
      setBaselineSnapshotId(baselineId);
      setEvalReport(null);
      setSelectedNodeId(null);
      setErrorMessage(null);
      setLastAiMessage(null);
      setLastAiMode(null);
      setCenterMode('preview');
    },
    [syncHistoryState]
  );

  const handleImport = useCallback(
    (payload: ImportSubmission) => {
      const nextFramework = inferFrameworkFromPath(
        payload.fileName,
        payload.source
      );
      const nextPrompt =
        payload.prompt || `Review and evaluate ${payload.fileName}.`;

      const history = new SnapshotHistory({ maxSnapshots: 50 });
      history.push({
        label: `Imported: ${payload.fileName}`,
        prompt: nextPrompt,
        files: [{ path: payload.fileName, content: payload.source }],
      });
      historyRef.current = history;
      syncHistoryState();

      setActivePresetId(IMPORTED_PRESET_ID);
      setImportedFileName(payload.fileName);
      setSourcePath(payload.fileName);
      setFramework(nextFramework);
      setSource(payload.source);
      setInstrumentedSource(payload.source);
      setCompiledPreviewHtml(null);
      setExternalPreviewUrl(null);
      setPreviewNotice(null);
      setPreviewError(null);
      setProjectSessionId(null);
      setProjectFiles([]);
      setProjectEvalTarget(null);
      setOriginalPrompt(nextPrompt);
      setEditPrompt('');
      setBaselineSnapshotId(null);
      setEvalReport(null);
      setSelectedNodeId(null);
      setErrorMessage(null);
      setImportError(null);
      setLastAiMessage(null);
      setLastAiMode(null);
      setImportOpen(false);
      setCenterMode('preview');
    },
    [syncHistoryState]
  );

  const handleImportProject = useCallback(
    async (payload: ProjectImportSubmission) => {
      setIsImportingProject(true);
      setImportError(null);
      setErrorMessage(null);
      try {
        const result =
          payload.kind === 'directory'
            ? await importProjectApi({
                kind: 'directory',
                dirPath: payload.target,
                prompt: payload.prompt || undefined,
              })
            : await importProjectApi({
                kind: 'url',
                url: payload.target,
                prompt: payload.prompt || undefined,
              });

        const nextPrompt =
          payload.prompt || `Review and evaluate ${result.name}.`;
        const entryPath = result.activeFile ?? result.name;

        const history = new SnapshotHistory({ maxSnapshots: 50 });
        history.push({
          label: `Imported: ${result.name}`,
          prompt: nextPrompt,
          files: [{ path: entryPath, content: result.source }],
        });
        historyRef.current = history;
        syncHistoryState();

        skipNextAutoLiftRef.current = true;
        setActivePresetId(IMPORTED_PRESET_ID);
        setImportedFileName(result.name);
        setProjectSessionId(result.sessionId);
        setProjectFiles(result.files);
        setSourcePath(entryPath);
        setFramework(result.framework);
        setSource(result.source);
        setInstrumentedSource(result.source);
        setPir(result.pir);
        setCompiledPreviewHtml(null);
        setExternalPreviewUrl(result.previewUrl);
        setPreviewNotice(result.previewNotice);
        setPreviewError(null);
        setProjectEvalTarget(result.evalTarget);
        setOriginalPrompt(nextPrompt);
        setEditPrompt('');
        setBaselineSnapshotId(null);
        setEvalReport(null);
        setSelectedNodeId(null);
        setLastAiMessage(null);
        setLastAiMode(null);
        setImportOpen(false);
        setCenterMode('preview');
      } catch (error) {
        setImportError(
          error instanceof Error ? error.message : 'Project import failed.'
        );
      } finally {
        setIsImportingProject(false);
      }
    },
    [syncHistoryState]
  );

  const handleSelectProjectFile = useCallback(
    async (filePath: string) => {
      if (!projectSessionId) return;
      setErrorMessage(null);
      try {
        const loaded = await fetchProjectFileApi({
          sessionId: projectSessionId,
          filePath,
        });
        skipNextAutoLiftRef.current = true;
        setSourcePath(loaded.filePath);
        setFramework(loaded.framework);
        setSource(loaded.source);
        setInstrumentedSource(loaded.source);
        setPir(loaded.pir);
        setSelectedNodeId(null);
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Failed to load project file.'
        );
      }
    },
    [projectSessionId]
  );

  const handleConnectDevUrl = useCallback((rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setErrorMessage('Dev server URL must start with http:// or https://.');
        return;
      }
      const normalized = parsed.toString();
      setExternalPreviewUrl(normalized);
      setPreviewNotice(null);
      setProjectEvalTarget({ kind: 'url', url: normalized });
      setErrorMessage(null);
    } catch {
      setErrorMessage(`Invalid URL: ${rawUrl}`);
    }
  }, []);

  const applyRestoredSnapshot = useCallback(
    (snapshot: WebsiteSnapshot | null) => {
      if (!snapshot) return;
      const entryFile = snapshot.files[0];
      if (!entryFile) return;

      const nextFramework = inferFrameworkFromPath(
        entryFile.path,
        entryFile.content
      );
      setSourcePath(entryFile.path);
      setFramework(nextFramework);
      setSource(entryFile.content);
      setInstrumentedSource(entryFile.content);
      setCompiledPreviewHtml(null);
      setPreviewError(null);
      setSelectedNodeId(null);
      setErrorMessage(null);
      syncHistoryState();
    },
    [syncHistoryState]
  );

  const handleUndo = useCallback(() => {
    applyRestoredSnapshot(historyRef.current.undo());
  }, [applyRestoredSnapshot]);

  const handleRedo = useCallback(() => {
    applyRestoredSnapshot(historyRef.current.redo());
  }, [applyRestoredSnapshot]);

  const handleRollbackTo = useCallback(
    (snapshotId: string) => {
      applyRestoredSnapshot(historyRef.current.rollbackTo(snapshotId));
    },
    [applyRestoredSnapshot]
  );

  const handleToggleBaseline = useCallback((snapshotId: string) => {
    setBaselineSnapshotId((prev) => (prev === snapshotId ? null : snapshotId));
  }, []);

  const handleApplyPatch = useCallback(
    async (patch: PirSourcePatch, customLabel?: string) => {
      setIsPatching(true);
      setErrorMessage(null);
      try {
        const result = await patchSourceApi({
          source,
          sourcePath,
          framework,
          patch,
        });
        skipNextAutoLiftRef.current = true;
        setSource(result.source);
        setPir(result.pir);
        setInstrumentedSource(result.instrumentedSource);
        setCompiledPreviewHtml(result.previewHtml ?? null);
        setPreviewError(result.previewError ?? null);

        if (patch.kind === 'delete-node') {
          setSelectedNodeId((prev) => (prev === patch.nodeId ? null : prev));
        } else if (
          !Object.prototype.hasOwnProperty.call(result.pir.nodes, patch.nodeId)
        ) {
          setSelectedNodeId(null);
        }

        const label =
          customLabel ??
          (patch.kind === 'delete-node'
            ? `Pruned ${patch.nodeId}`
            : `Patched ${patch.kind} (${patch.nodeId})`);
        historyRef.current.push({
          label,
          files: [{ path: sourcePath, content: result.source }],
        });
        syncHistoryState();
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : 'Failed to patch source.'
        );
      } finally {
        setIsPatching(false);
      }
    },
    [source, sourcePath, framework, syncHistoryState]
  );

  const handleGenerate = useCallback(
    async (prompt: string, format: WebsiteFormat) => {
      setIsAiBusy(true);
      setErrorMessage(null);
      try {
        const result = await generateWebsiteApi({
          prompt,
          format,
          byok: byokSettings,
        });
        const nextFramework = inferFrameworkFromPath(
          result.entryFile,
          result.source
        );
        skipNextAutoLiftRef.current = true;
        setSourcePath(result.entryFile);
        setFramework(nextFramework);
        setSource(result.source);
        setPir(result.pir);
        setInstrumentedSource(result.instrumentedSource);
        setCompiledPreviewHtml(result.previewHtml ?? null);
        setExternalPreviewUrl(null);
        setPreviewNotice(null);
        setPreviewError(result.previewError ?? null);
        setProjectSessionId(null);
        setProjectFiles([]);
        setProjectEvalTarget(null);
        setOriginalPrompt(prompt);
        setEditPrompt('');
        setEvalReport(null);
        setSelectedNodeId(null);
        setBaselineSnapshotId(null);
        setLastAiMessage(result.summary);
        setLastAiMode(result.mode);
        setCenterMode('preview');

        historyRef.current.push({
          label: `Generated (${format})`,
          prompt,
          files: [{ path: result.entryFile, content: result.source }],
        });
        syncHistoryState();
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : 'Website generation failed.'
        );
      } finally {
        setIsAiBusy(false);
      }
    },
    [byokSettings, syncHistoryState]
  );

  const handleApplyEdit = useCallback(
    async (instruction: string) => {
      setIsAiBusy(true);
      setErrorMessage(null);
      const preEditSnapshotId = historyRef.current.current()?.id ?? null;
      try {
        const result = await editWebsiteApi({
          originalPrompt,
          editPrompt: instruction,
          source,
          sourcePath,
          framework,
          byok: byokSettings,
        });
        const nextFramework = inferFrameworkFromPath(
          result.entryFile,
          result.source
        );
        skipNextAutoLiftRef.current = true;
        setSourcePath(result.entryFile);
        setFramework(nextFramework);
        setSource(result.source);
        setPir(result.pir);
        setInstrumentedSource(result.instrumentedSource);
        setCompiledPreviewHtml(result.previewHtml ?? null);
        setPreviewError(result.previewError ?? null);
        setEditPrompt(instruction);
        setLastAiMessage(result.summary);
        setLastAiMode(result.mode);

        if (preEditSnapshotId) {
          setBaselineSnapshotId(preEditSnapshotId);
        }
        historyRef.current.push({
          label: 'AI Localized Edit',
          prompt: instruction,
          files: [{ path: result.entryFile, content: result.source }],
        });
        syncHistoryState();
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : 'Localized edit failed.'
        );
      } finally {
        setIsAiBusy(false);
      }
    },
    [
      originalPrompt,
      source,
      sourcePath,
      framework,
      byokSettings,
      syncHistoryState,
    ]
  );

  const handleAiFixAll = useCallback(
    async (issues: readonly EvalIssueForRepair[]) => {
      if (issues.length === 0) return;
      setIsAiBusy(true);
      setErrorMessage(null);
      try {
        const result = await refineWebsiteApi({
          originalPrompt,
          source,
          sourcePath,
          framework,
          issues,
          editPrompt: editPrompt || undefined,
          byok: byokSettings,
        });
        const nextFramework = inferFrameworkFromPath(
          result.entryFile,
          result.source
        );
        skipNextAutoLiftRef.current = true;
        setSourcePath(result.entryFile);
        setFramework(nextFramework);
        setSource(result.source);
        setPir(result.pir);
        setInstrumentedSource(result.instrumentedSource);
        setCompiledPreviewHtml(result.previewHtml ?? null);
        setPreviewError(result.previewError ?? null);
        setLastAiMessage(result.summary);
        setLastAiMode(result.mode);

        historyRef.current.push({
          label: `AI Eval Repair (${issues.length} issues)`,
          prompt: 'Repair WCAG, Bloat, Layout, and Runtime findings',
          files: [{ path: result.entryFile, content: result.source }],
        });
        syncHistoryState();
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : 'Evaluation repair failed.'
        );
      } finally {
        setIsAiBusy(false);
      }
    },
    [
      originalPrompt,
      source,
      sourcePath,
      framework,
      editPrompt,
      byokSettings,
      syncHistoryState,
    ]
  );

  const handleRunEval = useCallback(async () => {
    setIsEvaluating(true);
    setErrorMessage(null);
    setRightTab('eval');

    const baselineSnap = baselineSnapshotId
      ? historyRef.current.list().find((snap) => snap.id === baselineSnapshotId)
      : undefined;
    const baselineFile = baselineSnap?.files[0];
    const shouldIncludeBaseline =
      baselineFile !== undefined && baselineSnapshotId !== currentSnapshotId;

    try {
      const response = await evaluateWebsiteApi({
        prompt: originalPrompt,
        source,
        sourcePath,
        framework,
        evalTarget: projectEvalTarget,
        beforeSource:
          !projectEvalTarget && shouldIncludeBaseline
            ? baselineFile.content
            : undefined,
        beforeFramework:
          !projectEvalTarget && shouldIncludeBaseline
            ? inferFrameworkFromPath(baselineFile.path)
            : undefined,
        editPrompt:
          !projectEvalTarget && shouldIncludeBaseline
            ? editPrompt.trim() ||
              'Localized edit compared against Baseline snapshot'
            : undefined,
        byok: byokSettings,
      });

      setEvalReport(response.report);
      setUsedLlmJudges(response.usedLlmJudges);
      if (response.report.screenshots.editDiffBase64) {
        setScreenshotTab('editDiff');
      } else if (response.report.screenshots.desktopSomBase64) {
        setScreenshotTab('desktopSom');
      } else {
        setScreenshotTab('desktopClean');
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Website evaluation failed.'
      );
    } finally {
      setIsEvaluating(false);
    }
  }, [
    baselineSnapshotId,
    currentSnapshotId,
    originalPrompt,
    source,
    sourcePath,
    framework,
    projectEvalTarget,
    editPrompt,
    byokSettings,
  ]);

  const hasLiveLlm = Boolean(
    byokSettings.apiKey.trim() || serverStatus?.serverConfigured
  );
  const hasScreenshots = Boolean(
    evalReport &&
    (evalReport.screenshots.desktopCleanBase64 ||
      evalReport.screenshots.desktopSomBase64 ||
      evalReport.screenshots.mobileCleanBase64 ||
      evalReport.screenshots.editDiffBase64)
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-(--bg-canvas) text-(--text-primary)">
      <TopBar
        presets={SHOWCASE_PRESETS}
        activePresetId={activePresetId}
        importedFileName={importedFileName}
        onSelectPreset={handleSelectPreset}
        onOpenImport={() => setImportOpen(true)}
        viewport={viewport}
        onChangeViewport={setViewport}
        centerMode={centerMode}
        onChangeCenterMode={setCenterMode}
        hasScreenshots={hasScreenshots}
        isEvaluating={isEvaluating}
        onRunEval={() => void handleRunEval()}
        runAgenticProbe={byokSettings.runAgenticProbe}
        onChangeRunAgenticProbe={(enabled) =>
          setByokSettings((prev) => ({ ...prev, runAgenticProbe: enabled }))
        }
        themeMode={themeMode}
        onToggleTheme={() =>
          setThemeMode((prev) => (prev === 'light' ? 'dark' : 'light'))
        }
        hasLiveLlm={hasLiveLlm}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {errorMessage && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-(--border-default) bg-(--danger-subtle) px-3 py-1.5 text-xs text-(--danger-color)"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{errorMessage}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorMessage(null)}
            className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-inherit hover:bg-black/10"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar
          originalPrompt={originalPrompt}
          onChangeOriginalPrompt={setOriginalPrompt}
          editPrompt={editPrompt}
          onChangeEditPrompt={setEditPrompt}
          generateFormat={generateFormat}
          onChangeGenerateFormat={setGenerateFormat}
          isAiBusy={isAiBusy}
          lastAiMessage={lastAiMessage}
          lastAiMode={lastAiMode}
          onGenerate={(prompt, format) => void handleGenerate(prompt, format)}
          onApplyEdit={(instruction) => void handleApplyEdit(instruction)}
          snapshots={snapshots}
          currentSnapshotId={currentSnapshotId}
          baselineSnapshotId={baselineSnapshotId}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onRollbackTo={handleRollbackTo}
          onToggleBaseline={handleToggleBaseline}
        />

        <PreviewStage
          centerMode={centerMode}
          viewport={viewport}
          source={source}
          instrumentedSource={instrumentedSource}
          compiledPreviewHtml={compiledPreviewHtml}
          externalPreviewUrl={externalPreviewUrl}
          previewNotice={previewNotice}
          previewError={previewError}
          sourcePath={sourcePath}
          framework={framework}
          projectFiles={projectFiles}
          onSelectProjectFile={(filePath) =>
            void handleSelectProjectFile(filePath)
          }
          onConnectDevUrl={handleConnectDevUrl}
          onSwitchToCode={() => setCenterMode('code')}
          pir={pir}
          selectedNodeId={selectedNodeId}
          onSelectNode={(nodeId) => {
            setSelectedNodeId(nodeId);
            setRightTab('pir');
          }}
          onChangeSource={(nextSource) => {
            setSource(nextSource);
          }}
          screenshots={evalReport?.screenshots ?? null}
          activeScreenshotTab={screenshotTab}
          onChangeScreenshotTab={setScreenshotTab}
          isEvaluating={isEvaluating}
          onRunEval={() => void handleRunEval()}
        />

        <aside
          aria-label="PIR and evaluation inspector"
          className="flex min-h-0 w-96 shrink-0 flex-col border-l border-(--border-subtle) bg-(--bg-panel)"
        >
          <div
            role="tablist"
            aria-label="Inspector views"
            className="flex h-10 shrink-0 items-center gap-1 border-b border-(--border-subtle) px-2"
          >
            <button
              id="inspector-tab-pir"
              type="button"
              role="tab"
              aria-selected={rightTab === 'pir'}
              aria-controls="inspector-panel-pir"
              onClick={() => setRightTab('pir')}
              className={`inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border-0 px-2 text-xs font-medium transition-colors ${
                rightTab === 'pir'
                  ? 'bg-(--accent-color) text-(--text-inverse)'
                  : 'bg-transparent text-(--text-secondary) hover:bg-(--bg-raised) hover:text-(--text-primary)'
              }`}
            >
              <Layers size={13} aria-hidden="true" />
              <span>PIR Tree</span>
              {pir && (
                <span className="studio-mono text-[10px] opacity-85">
                  {pir.stats.totalNodes}
                </span>
              )}
            </button>

            <button
              id="inspector-tab-eval"
              type="button"
              role="tab"
              aria-selected={rightTab === 'eval'}
              aria-controls="inspector-panel-eval"
              onClick={() => setRightTab('eval')}
              className={`inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border-0 px-2 text-xs font-medium transition-colors ${
                rightTab === 'eval'
                  ? 'bg-(--accent-color) text-(--text-inverse)'
                  : 'bg-transparent text-(--text-secondary) hover:bg-(--bg-raised) hover:text-(--text-primary)'
              }`}
            >
              <ShieldCheck size={13} aria-hidden="true" />
              <span>Web Eval</span>
              {evalReport && (
                <PdxTag
                  size="Small"
                  color={
                    evalReport.overallScore >= 85
                      ? 'Success'
                      : evalReport.overallScore >= 65
                        ? 'Warning'
                        : 'Danger'
                  }
                  text={`${evalReport.grade} · ${Math.round(evalReport.overallScore)}`}
                />
              )}
            </button>
          </div>

          {rightTab === 'pir' ? (
            <div
              id="inspector-panel-pir"
              role="tabpanel"
              aria-labelledby="inspector-tab-pir"
              className="flex min-h-0 flex-1 flex-col"
            >
              <PirInspectorPanel
                pir={pir}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
                isPatching={isPatching}
                onApplyPatch={(patch) => void handleApplyPatch(patch)}
              />
            </div>
          ) : (
            <div
              id="inspector-panel-eval"
              role="tabpanel"
              aria-labelledby="inspector-tab-eval"
              className="flex min-h-0 flex-1 flex-col"
            >
              <WebEvalPanel
                report={evalReport}
                usedLlmJudges={usedLlmJudges}
                isEvaluating={isEvaluating}
                isRefining={isAiBusy}
                isPatching={isPatching}
                hasBaseline={
                  baselineSnapshotId !== null &&
                  baselineSnapshotId !== currentSnapshotId
                }
                hasLiveLlm={hasLiveLlm}
                runAgenticProbe={byokSettings.runAgenticProbe}
                onChangeRunAgenticProbe={(enabled) =>
                  setByokSettings((prev) => ({
                    ...prev,
                    runAgenticProbe: enabled,
                  }))
                }
                onRunEval={() => void handleRunEval()}
                onPruneNode={(pirNodeId, label) =>
                  void handleApplyPatch(
                    { kind: 'delete-node', nodeId: pirNodeId },
                    `Pruned: ${label}`
                  )
                }
                onInspectNode={(pirNodeId) => {
                  setSelectedNodeId(pirNodeId);
                  setRightTab('pir');
                }}
                onAiFixAll={(issues) => void handleAiFixAll(issues)}
                onOpenScreenshot={(tab) => {
                  setScreenshotTab(tab);
                  setCenterMode('screenshots');
                }}
              />
            </div>
          )}
        </aside>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        serverStatus={serverStatus}
        settings={byokSettings}
        onChangeSettings={setByokSettings}
      />

      <ImportModal
        open={importOpen}
        onClose={() => {
          setImportError(null);
          setImportOpen(false);
        }}
        onImport={handleImport}
        onImportProject={handleImportProject}
        isImportingProject={isImportingProject}
        importError={importError}
      />
    </div>
  );
}
