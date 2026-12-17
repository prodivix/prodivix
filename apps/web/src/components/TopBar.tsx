import { PdxBadge, PdxButton } from '@prodivix/ui';
import {
  Camera,
  Code2,
  Eye,
  Monitor,
  Moon,
  Play,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Upload,
} from 'lucide-react';
import type { ShowcasePreset } from '@/presets/sampleSites';
import type { StudioThemeMode } from '@/theme/themeRuntime';

export type ViewportMode = 'desktop' | 'mobile';
export type CenterStageMode = 'preview' | 'screenshots' | 'code';

export const IMPORTED_PRESET_ID = '__imported__';

export interface TopBarProps {
  presets: readonly ShowcasePreset[];
  activePresetId: string;
  importedFileName: string | null;
  onSelectPreset: (presetId: string) => void;
  onOpenImport: () => void;
  viewport: ViewportMode;
  onChangeViewport: (viewport: ViewportMode) => void;
  centerMode: CenterStageMode;
  onChangeCenterMode: (mode: CenterStageMode) => void;
  hasScreenshots: boolean;
  isEvaluating: boolean;
  onRunEval: () => void;
  runAgenticProbe: boolean;
  onChangeRunAgenticProbe: (enabled: boolean) => void;
  themeMode: StudioThemeMode;
  onToggleTheme: () => void;
  hasLiveLlm: boolean;
  onOpenSettings: () => void;
}

export function TopBar({
  presets,
  activePresetId,
  importedFileName,
  onSelectPreset,
  onOpenImport,
  viewport,
  onChangeViewport,
  centerMode,
  onChangeCenterMode,
  hasScreenshots,
  isEvaluating,
  onRunEval,
  runAgenticProbe,
  onChangeRunAgenticProbe,
  themeMode,
  onToggleTheme,
  hasLiveLlm,
  onOpenSettings,
}: TopBarProps) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-(--border-subtle) bg-(--bg-panel) px-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-2">
          <img
            src="/prodivix.svg"
            alt=""
            className="h-5 w-5 dark:invert"
            aria-hidden="true"
          />
          <h1 className="m-0 text-sm font-semibold tracking-tight text-(--text-primary)">
            Prodivix Studio
          </h1>
        </div>

        <div className="h-4 w-px shrink-0 bg-(--border-default)" />

        <label className="flex min-w-0 items-center gap-1.5">
          <span className="sr-only">Showcase preset</span>
          <select
            aria-label="Showcase preset"
            value={activePresetId}
            onChange={(event) => onSelectPreset(event.target.value)}
            className="h-7 max-w-52 truncate rounded-md border border-(--border-default) bg-(--bg-canvas) px-2 text-xs font-medium text-(--text-primary)"
          >
            {importedFileName && (
              <option value={IMPORTED_PRESET_ID}>
                Imported: {importedFileName}
              </option>
            )}
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>

        <PdxButton
          variant="Secondary"
          size="Small"
          icon={<Upload size={13} />}
          onClick={onOpenImport}
        >
          Import
        </PdxButton>
      </div>

      <div className="flex items-center gap-2">
        <div
          role="group"
          aria-label="Workspace view"
          className="inline-flex items-center rounded-md border border-(--border-default) bg-(--bg-canvas) p-0.5"
        >
          <button
            type="button"
            onClick={() => onChangeCenterMode('preview')}
            aria-pressed={centerMode === 'preview'}
            className={`inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              centerMode === 'preview'
                ? 'bg-(--accent-color) text-(--text-inverse)'
                : 'text-(--text-secondary) hover:text-(--text-primary)'
            }`}
          >
            <Eye size={13} aria-hidden="true" />
            Preview
          </button>
          <button
            type="button"
            onClick={() => onChangeCenterMode('screenshots')}
            aria-pressed={centerMode === 'screenshots'}
            className={`inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              centerMode === 'screenshots'
                ? 'bg-(--accent-color) text-(--text-inverse)'
                : 'text-(--text-secondary) hover:text-(--text-primary)'
            }`}
          >
            <Camera size={13} aria-hidden="true" />
            Eval Screenshots
            {hasScreenshots && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-current opacity-80"
                aria-hidden="true"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => onChangeCenterMode('code')}
            aria-pressed={centerMode === 'code'}
            className={`inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              centerMode === 'code'
                ? 'bg-(--accent-color) text-(--text-inverse)'
                : 'text-(--text-secondary) hover:text-(--text-primary)'
            }`}
          >
            <Code2 size={13} aria-hidden="true" />
            Code
          </button>
        </div>

        <div
          role="group"
          aria-label="Preview viewport"
          className="hidden items-center rounded-md border border-(--border-default) bg-(--bg-canvas) p-0.5 lg:inline-flex"
        >
          <button
            type="button"
            onClick={() => onChangeViewport('desktop')}
            aria-pressed={viewport === 'desktop'}
            className={`inline-flex min-h-6 cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
              viewport === 'desktop'
                ? 'bg-(--bg-raised) text-(--text-primary)'
                : 'text-(--text-muted) hover:text-(--text-primary)'
            }`}
          >
            <Monitor size={13} aria-hidden="true" />
            1440
          </button>
          <button
            type="button"
            onClick={() => onChangeViewport('mobile')}
            aria-pressed={viewport === 'mobile'}
            className={`inline-flex min-h-6 cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
              viewport === 'mobile'
                ? 'bg-(--bg-raised) text-(--text-primary)'
                : 'text-(--text-muted) hover:text-(--text-primary)'
            }`}
          >
            <Smartphone size={13} aria-hidden="true" />
            375
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={runAgenticProbe && hasLiveLlm}
          aria-label="Agentic UX Walkthrough"
          disabled={!hasLiveLlm}
          title={
            hasLiveLlm
              ? 'Run interactive Agentic UX walkthrough during evaluation'
              : 'Configure an API key in Settings to enable Agentic UX Walkthrough'
          }
          onClick={() => onChangeRunAgenticProbe(!runAgenticProbe)}
          className={`hidden min-h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors xl:inline-flex ${
            !hasLiveLlm
              ? 'cursor-not-allowed border-(--border-subtle) bg-(--bg-canvas) text-(--text-muted)'
              : runAgenticProbe
                ? 'cursor-pointer border-(--border-strong) bg-(--accent-color) text-(--text-inverse)'
                : 'cursor-pointer border-(--border-default) bg-(--bg-canvas) text-(--text-primary) hover:bg-(--bg-raised)'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full border ${
              runAgenticProbe && hasLiveLlm
                ? 'border-current bg-current'
                : 'border-current bg-transparent'
            }`}
          />
          <span>Agentic UX</span>
        </button>

        <PdxButton
          variant="Primary"
          size="Small"
          loading={isEvaluating}
          loadingText="Evaluating..."
          icon={<Play size={12} />}
          onClick={onRunEval}
        >
          Run Evaluation
        </PdxButton>

        <PdxButton
          variant="Ghost"
          size="Small"
          iconOnly
          aria-label={
            themeMode === 'dark'
              ? 'Switch to light theme'
              : 'Switch to dark theme'
          }
          icon={themeMode === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          onClick={onToggleTheme}
        />

        <PdxBadge dot={hasLiveLlm} color="var(--success-color)">
          <PdxButton
            variant="Secondary"
            size="Small"
            icon={<SlidersHorizontal size={13} />}
            onClick={onOpenSettings}
          >
            Settings
          </PdxButton>
        </PdxBadge>
      </div>
    </header>
  );
}
