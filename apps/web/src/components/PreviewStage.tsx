import type { PirDocument, PirFramework } from '@prodivix/code-pir';
import type { EvalScreenshots } from '@prodivix/web-eval';
import {
  PdxButton,
  PdxEmpty,
  PdxInput,
  PdxSpinner,
  PdxTag,
} from '@prodivix/ui';
import {
  AlertTriangle,
  Camera,
  Code2,
  FolderOpen,
  Globe,
  MousePointerClick,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CenterStageMode, ViewportMode } from './TopBar';
import { injectPreviewInspectorBridge } from '@/utils/previewBridge';

export type ScreenshotTabKey =
  'desktopClean' | 'desktopSom' | 'mobileClean' | 'mobileSom' | 'editDiff';

export interface PreviewStageProps {
  centerMode: CenterStageMode;
  viewport: ViewportMode;
  source: string;
  instrumentedSource: string;
  compiledPreviewHtml: string | null;
  externalPreviewUrl: string | null;
  previewNotice: string | null;
  previewError: string | null;
  sourcePath: string;
  framework: PirFramework;
  projectFiles: readonly string[];
  onSelectProjectFile: (filePath: string) => void;
  onConnectDevUrl: (url: string) => void;
  onSwitchToCode: () => void;
  pir: PirDocument | null;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onChangeSource: (nextSource: string) => void;
  screenshots: EvalScreenshots | null;
  activeScreenshotTab: ScreenshotTabKey;
  onChangeScreenshotTab: (tab: ScreenshotTabKey) => void;
  isEvaluating: boolean;
  onRunEval: () => void;
}

const SCREENSHOT_TABS: readonly {
  key: ScreenshotTabKey;
  label: string;
  field: keyof EvalScreenshots;
  caption: string;
}[] = [
  {
    key: 'desktopClean',
    label: 'Clean Desktop',
    field: 'desktopCleanBase64',
    caption: 'Desktop capture (1440×900)',
  },
  {
    key: 'desktopSom',
    label: 'Set-of-Mark [M#]',
    field: 'desktopSomBase64',
    caption: 'Desktop annotated marks [M#]',
  },
  {
    key: 'mobileClean',
    label: 'Mobile 375',
    field: 'mobileCleanBase64',
    caption: 'Mobile capture (375×812)',
  },
  {
    key: 'mobileSom',
    label: 'Mobile [M#]',
    field: 'mobileSomBase64',
    caption: 'Mobile annotated marks [M#]',
  },
  {
    key: 'editDiff',
    label: 'Spatial Edit Diff',
    field: 'editDiffBase64',
    caption: 'Before → After position shift overlay (dx/dy)',
  },
];

export function PreviewStage({
  centerMode,
  viewport,
  source,
  instrumentedSource,
  compiledPreviewHtml,
  externalPreviewUrl,
  previewNotice,
  previewError,
  sourcePath,
  framework,
  projectFiles,
  onSelectProjectFile,
  onConnectDevUrl,
  onSwitchToCode,
  pir,
  selectedNodeId,
  onSelectNode,
  onChangeSource,
  screenshots,
  activeScreenshotTab,
  onChangeScreenshotTab,
  isEvaluating,
  onRunEval,
}: PreviewStageProps) {
  const [inspectClicks, setInspectClicks] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [devUrlDraft, setDevUrlDraft] = useState('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const previewHtml = useMemo(() => {
    if (externalPreviewUrl) {
      return '';
    }
    if (framework === 'html') {
      const base = instrumentedSource || source;
      return injectPreviewInspectorBridge(base, true, null);
    }
    if (compiledPreviewHtml) {
      return injectPreviewInspectorBridge(compiledPreviewHtml, true, null);
    }
    return '';
  }, [
    externalPreviewUrl,
    framework,
    instrumentedSource,
    source,
    compiledPreviewHtml,
  ]);

  const syncIframeBridge = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      { type: 'prodivix:inspect-mode', enabled: inspectClicks },
      '*'
    );
    win.postMessage(
      { type: 'prodivix:pir-highlight', nodeId: selectedNodeId },
      '*'
    );
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as unknown;
      if (
        typeof data === 'object' &&
        data !== null &&
        'type' in data &&
        (data as { type: unknown }).type === 'prodivix:pir-select' &&
        'nodeId' in data &&
        typeof (data as { nodeId: unknown }).nodeId === 'string'
      ) {
        onSelectNode((data as { nodeId: string }).nodeId);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onSelectNode]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'prodivix:pir-highlight', nodeId: selectedNodeId },
      '*'
    );
  }, [selectedNodeId]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'prodivix:inspect-mode', enabled: inspectClicks },
      '*'
    );
  }, [inspectClicks]);

  const selectedNode =
    selectedNodeId && pir?.nodes[selectedNodeId]
      ? pir.nodes[selectedNodeId]
      : null;

  const lineCount = useMemo(() => source.split('\n').length, [source]);

  const frameworkLabel =
    framework === 'astro'
      ? 'Astro'
      : framework === 'react-tsx'
        ? 'TSX'
        : 'HTML';

  const projectFileSelect =
    projectFiles.length > 1 ? (
      <label className="flex min-w-0 items-center gap-1">
        <span className="sr-only">Project file</span>
        <select
          aria-label="Project file"
          value={sourcePath}
          onChange={(event) => onSelectProjectFile(event.target.value)}
          className="studio-mono h-6 max-w-60 truncate rounded border border-(--border-default) bg-(--bg-canvas) px-1.5 text-[11px] font-medium text-(--text-primary)"
        >
          {projectFiles.map((file) => (
            <option key={file} value={file}>
              {file}
            </option>
          ))}
        </select>
      </label>
    ) : null;

  if (centerMode === 'code') {
    return (
      <main
        aria-label="Source code editor"
        className="flex min-w-0 flex-1 flex-col bg-(--bg-canvas)"
      >
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-(--border-subtle) bg-(--bg-panel) px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Code2
              size={13}
              className="shrink-0 text-(--text-secondary)"
              aria-hidden="true"
            />
            {projectFileSelect ?? (
              <span className="studio-mono truncate text-xs font-medium text-(--text-primary)">
                {sourcePath}
              </span>
            )}
            <PdxTag size="Small" text={frameworkLabel} />
          </div>
          <div className="studio-mono flex items-center gap-2 text-[11px] text-(--text-muted)">
            {selectedNode && (
              <span>
                {selectedNode.id} · L{selectedNode.span.startLine}–L
                {selectedNode.span.endLine}
              </span>
            )}
            <span>{lineCount} lines</span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            aria-hidden="true"
            className="studio-mono w-12 shrink-0 overflow-hidden border-r border-(--border-subtle) bg-(--bg-panel) py-3 pr-2 text-right text-[11px] leading-5 text-(--text-muted) select-none"
          >
            {Array.from({ length: lineCount }, (_, index) => {
              const lineNumber = index + 1;
              const isHighlighted =
                selectedNode !== null &&
                lineNumber >= selectedNode.span.startLine &&
                lineNumber <= selectedNode.span.endLine;
              return (
                <div
                  key={lineNumber}
                  className={
                    isHighlighted
                      ? 'font-semibold text-(--text-primary)'
                      : undefined
                  }
                >
                  {lineNumber}
                </div>
              );
            })}
          </div>
          <textarea
            aria-label="Website source code"
            spellCheck={false}
            value={source}
            onChange={(event) => onChangeSource(event.target.value)}
            className="studio-mono studio-scroll h-full flex-1 resize-none border-0 bg-(--bg-canvas) p-3 text-xs leading-5 text-(--text-primary)"
          />
        </div>
      </main>
    );
  }

  if (centerMode === 'screenshots') {
    const activeTabMeta =
      SCREENSHOT_TABS.find((tab) => tab.key === activeScreenshotTab) ??
      SCREENSHOT_TABS[0];
    const activeImageBase64 = screenshots?.[activeTabMeta.field];
    const hasAnyImage =
      screenshots !== null &&
      SCREENSHOT_TABS.some((tab) => Boolean(screenshots[tab.field]));

    return (
      <main
        aria-label="Evaluation screenshots"
        className="flex min-w-0 flex-1 flex-col bg-(--bg-canvas)"
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-(--border-subtle) bg-(--bg-panel) px-3">
          <div
            role="group"
            aria-label="Screenshot variant"
            className="inline-flex items-center gap-1"
          >
            {SCREENSHOT_TABS.map((tab) => {
              const available = Boolean(screenshots?.[tab.field]);
              const active = tab.key === activeScreenshotTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  disabled={!available}
                  onClick={() => onChangeScreenshotTab(tab.key)}
                  aria-pressed={active}
                  className={`min-h-6 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'cursor-pointer bg-(--accent-color) text-(--text-inverse)'
                      : available
                        ? 'cursor-pointer text-(--text-secondary) hover:bg-(--bg-raised) hover:text-(--text-primary)'
                        : 'cursor-not-allowed text-(--text-muted) opacity-55'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="studio-scroll flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto bg-(--bg-raised) p-4">
          {!hasAnyImage ? (
            <PdxEmpty
              variant="Panel"
              icon={<Camera size={24} />}
              title="No captures yet"
              description="Run an evaluation to view captured desktop, mobile, and diff screenshots."
              action={
                <PdxButton
                  variant="Primary"
                  size="Small"
                  loading={isEvaluating}
                  icon={<Play size={12} />}
                  onClick={onRunEval}
                >
                  Run Evaluation
                </PdxButton>
              }
            />
          ) : activeImageBase64 ? (
            <div className="flex w-full max-w-5xl flex-col gap-2">
              <div className="text-xs font-medium text-(--text-secondary)">
                {activeTabMeta.caption}
              </div>
              <div className="overflow-hidden rounded-lg border border-(--border-default) bg-(--bg-canvas) shadow-sm">
                <img
                  src={`data:image/png;base64,${activeImageBase64}`}
                  alt={`${activeTabMeta.label} evaluation capture`}
                  className="block h-auto w-full"
                />
              </div>
            </div>
          ) : (
            <PdxEmpty
              variant="Panel"
              title={`${activeTabMeta.label} unavailable`}
              description={
                activeTabMeta.key === 'editDiff'
                  ? 'Mark a snapshot as Baseline and re-run evaluation to capture a spatial diff.'
                  : 'Choose another available capture tab above.'
              }
            />
          )}
        </div>
      </main>
    );
  }

  return (
    <main
      aria-label="Live website preview"
      className="flex min-w-0 flex-1 flex-col bg-(--bg-raised)"
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-(--border-subtle) bg-(--bg-panel) px-3">
        <div className="flex min-w-0 items-center gap-2">
          {projectFileSelect ?? (
            <span className="studio-mono truncate text-[11px] text-(--text-secondary)">
              {sourcePath}
            </span>
          )}
          <span className="studio-mono shrink-0 text-[11px] text-(--text-muted)">
            {viewport === 'desktop' ? '1440px' : '375×812'}
          </span>
          {selectedNodeId && (
            <PdxTag size="Small" color="Primary" text={selectedNodeId} />
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {!externalPreviewUrl && (
            <button
              type="button"
              onClick={() => setInspectClicks((prev) => !prev)}
              aria-pressed={inspectClicks}
              className={`inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                inspectClicks
                  ? 'border-(--border-strong) bg-(--accent-color) text-(--text-inverse)'
                  : 'border-(--border-default) bg-(--bg-canvas) text-(--text-secondary)'
              }`}
            >
              <MousePointerClick size={12} aria-hidden="true" />
              {inspectClicks ? 'Inspect Clicks' : 'Interact'}
            </button>
          )}
          <PdxButton
            variant="Ghost"
            size="Small"
            iconOnly
            aria-label="Reload preview"
            icon={<RefreshCw size={12} />}
            onClick={() => setReloadNonce((n) => n + 1)}
          />
        </div>
      </div>

      <div className="studio-scroll flex min-h-0 flex-1 items-start justify-center overflow-auto p-4">
        {externalPreviewUrl ? (
          <div
            className={`overflow-hidden border border-(--border-default) bg-white shadow-sm transition-all ${
              viewport === 'mobile'
                ? 'h-[812px] w-[375px] shrink-0 rounded-2xl'
                : 'h-full min-h-[600px] w-full max-w-[1440px] rounded-lg'
            }`}
          >
            <iframe
              key={`${externalPreviewUrl}:${reloadNonce}`}
              ref={iframeRef}
              title="Prodivix live website preview"
              src={externalPreviewUrl}
              className="block h-full w-full border-0 bg-white"
            />
          </div>
        ) : previewHtml ? (
          <div
            className={`overflow-hidden border border-(--border-default) bg-white shadow-sm transition-all ${
              viewport === 'mobile'
                ? 'h-[812px] w-[375px] shrink-0 rounded-2xl'
                : 'h-full min-h-[600px] w-full max-w-[1440px] rounded-lg'
            }`}
          >
            <iframe
              key={reloadNonce}
              ref={iframeRef}
              onLoad={syncIframeBridge}
              tabIndex={inspectClicks ? -1 : undefined}
              title="Prodivix live website preview"
              sandbox="allow-scripts allow-forms allow-modals"
              srcDoc={previewHtml}
              className="block h-full w-full border-0 bg-white"
            />
          </div>
        ) : previewNotice ? (
          <div className="my-auto w-full max-w-md rounded-lg border border-(--border-default) bg-(--bg-canvas) p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-(--text-primary)">
              <FolderOpen size={15} aria-hidden="true" />
              <span>Preview Unavailable</span>
            </div>
            <p className="m-0 mt-2 text-xs text-(--text-secondary)">
              {previewNotice}
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = devUrlDraft.trim();
                if (!trimmed) return;
                onConnectDevUrl(trimmed);
                setDevUrlDraft('');
              }}
              className="mt-4 flex flex-col gap-2"
            >
              <label
                htmlFor="studio-dev-server-url"
                className="text-[11px] font-medium text-(--text-secondary)"
              >
                Dev Server URL
              </label>
              <div className="flex items-center gap-2">
                <PdxInput
                  id="studio-dev-server-url"
                  size="Small"
                  className="flex-1"
                  value={devUrlDraft}
                  onValueChange={setDevUrlDraft}
                  placeholder="http://localhost:4321"
                />
                <PdxButton
                  type="submit"
                  variant="Primary"
                  size="Small"
                  disabled={!devUrlDraft.trim()}
                  icon={<Globe size={12} />}
                >
                  Connect
                </PdxButton>
              </div>
            </form>
            <div className="mt-3">
              <PdxButton
                variant="Secondary"
                size="Small"
                icon={<Code2 size={12} />}
                onClick={onSwitchToCode}
              >
                Open Source Code
              </PdxButton>
            </div>
          </div>
        ) : previewError ? (
          <div
            role="alert"
            className="my-auto w-full max-w-xl rounded-lg border border-(--border-default) bg-(--bg-canvas) p-4"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-(--danger-color)">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>Preview Compile Error</span>
            </div>
            <pre className="studio-mono mt-2 max-h-60 overflow-auto rounded border border-(--border-subtle) bg-(--bg-panel) p-2.5 text-[11px] whitespace-pre-wrap text-(--text-primary)">
              {previewError}
            </pre>
          </div>
        ) : (
          <div className="my-auto flex flex-col items-center gap-2 p-6 text-center">
            <PdxSpinner size="Medium" ariaLabel="Rendering preview" />
            <span className="text-xs text-(--text-secondary)">
              Rendering preview...
            </span>
          </div>
        )}
      </div>
    </main>
  );
}
