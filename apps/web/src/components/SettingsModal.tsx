import type { LlmProviderKind } from '@prodivix/ai';
import { PdxButton, PdxInput, PdxModal, PdxTag } from '@prodivix/ui';
import { ShieldCheck } from 'lucide-react';
import type { ByokLlmSettings, StudioStatusResponse } from '@/api/studioClient';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  serverStatus: StudioStatusResponse | null;
  settings: ByokLlmSettings;
  onChangeSettings: (next: ByokLlmSettings) => void;
}

const PROVIDER_DEFAULTS: Record<LlmProviderKind, string> = {
  openai: 'gpt-4.1',
  anthropic: 'claude-sonnet-4-5',
  gemini: 'gemini-2.5-flash',
  'openai-compatible': 'gpt-4.1',
  mock: 'mock-v1',
};

export function SettingsModal({
  open,
  onClose,
  serverStatus,
  settings,
  onChangeSettings,
}: SettingsModalProps) {
  return (
    <PdxModal
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      onClose={onClose}
      size="Medium"
      title="Settings"
      description="Configure an API key and optional evaluation paths for this session."
      footer={
        <div className="flex items-center justify-end gap-2">
          <PdxButton
            variant="Ghost"
            size="Small"
            onClick={() =>
              onChangeSettings({
                provider: 'openai',
                model: PROVIDER_DEFAULTS.openai,
                apiKey: '',
                baseUrl: '',
                useLlmJudges: true,
                runAgenticProbe: false,
                rubricDir: '',
                chromiumExecutablePath: '',
              })
            }
          >
            Reset
          </PdxButton>
          <PdxButton variant="Primary" size="Small" onClick={onClose}>
            Done
          </PdxButton>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-3 rounded-md border border-(--border-subtle) bg-(--bg-panel) p-3">
          <div>
            <div className="text-xs font-semibold text-(--text-primary)">
              Server Key
            </div>
            <div className="mt-0.5 text-xs text-(--text-secondary)">
              {serverStatus?.serverConfigured
                ? `Active: ${serverStatus.provider} (${serverStatus.model})`
                : 'No server key configured. Using local demo mode.'}
            </div>
          </div>
          <PdxTag
            size="Small"
            color={serverStatus?.serverConfigured ? 'Success' : 'Default'}
            text={serverStatus?.serverConfigured ? 'Active' : 'Demo'}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-(--text-secondary)">
              Provider
            </span>
            <select
              aria-label="Provider"
              value={settings.provider}
              onChange={(event) => {
                const provider = event.target.value as LlmProviderKind;
                onChangeSettings({
                  ...settings,
                  provider,
                  model: PROVIDER_DEFAULTS[provider],
                });
              }}
              className="h-8 rounded-md border border-(--border-default) bg-(--bg-canvas) px-2 text-xs text-(--text-primary)"
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai-compatible">OpenAI-Compatible</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-(--text-secondary)">
              Model
            </span>
            <PdxInput
              size="Small"
              value={settings.model}
              onValueChange={(model) =>
                onChangeSettings({ ...settings, model })
              }
              placeholder="gpt-4.1"
            />
          </label>
        </div>

        {settings.provider === 'openai-compatible' && (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-(--text-secondary)">
              Base URL
            </span>
            <PdxInput
              size="Small"
              value={settings.baseUrl}
              onValueChange={(baseUrl) =>
                onChangeSettings({ ...settings, baseUrl })
              }
              placeholder="https://api.example.com/v1"
            />
          </label>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-(--text-secondary)">
            API Key
          </span>
          <PdxInput
            size="Small"
            type="password"
            autoComplete="off"
            value={settings.apiKey}
            onValueChange={(apiKey) =>
              onChangeSettings({ ...settings, apiKey })
            }
            placeholder="sk-..."
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-(--text-secondary)">
              Rubric Directory (Optional)
            </span>
            <PdxInput
              size="Small"
              value={settings.rubricDir}
              onValueChange={(rubricDir) =>
                onChangeSettings({ ...settings, rubricDir })
              }
              placeholder="./rubrics"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-(--text-secondary)">
              Browser Executable (Optional)
            </span>
            <PdxInput
              size="Small"
              value={settings.chromiumExecutablePath}
              onValueChange={(chromiumExecutablePath) =>
                onChangeSettings({ ...settings, chromiumExecutablePath })
              }
              placeholder="Auto-detect"
            />
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={settings.useLlmJudges}
            onClick={() =>
              onChangeSettings({
                ...settings,
                useLlmJudges: !settings.useLlmJudges,
              })
            }
            className="flex min-h-7 cursor-pointer items-center justify-between gap-2 rounded-md border border-(--border-default) bg-(--bg-canvas) px-2.5 text-left text-xs text-(--text-primary) hover:bg-(--bg-raised)"
          >
            <span>Use model for semantic audit</span>
            <span className="studio-mono text-[11px] font-medium text-(--text-secondary)">
              {settings.useLlmJudges ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={settings.runAgenticProbe && settings.useLlmJudges}
            disabled={!settings.useLlmJudges}
            onClick={() =>
              onChangeSettings({
                ...settings,
                runAgenticProbe: !settings.runAgenticProbe,
              })
            }
            className={`flex min-h-7 items-center justify-between gap-2 rounded-md border px-2.5 text-left text-xs ${
              settings.useLlmJudges
                ? 'cursor-pointer border-(--border-default) bg-(--bg-canvas) text-(--text-primary) hover:bg-(--bg-raised)'
                : 'cursor-not-allowed border-(--border-subtle) bg-(--bg-panel) text-(--text-muted)'
            }`}
          >
            <span>Run Agentic UX Walkthrough</span>
            <span className="studio-mono text-[11px] font-medium text-(--text-secondary)">
              {settings.runAgenticProbe && settings.useLlmJudges ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        <div className="flex items-start gap-2 rounded-md border border-(--border-subtle) bg-(--bg-panel) p-2.5 text-[11px] text-(--text-secondary)">
          <ShieldCheck
            size={14}
            className="mt-0.5 shrink-0 text-(--text-primary)"
            aria-hidden="true"
          />
          <span>
            Keys stay in tab memory for this session and are never stored on
            disk or included in reports.
          </span>
        </div>
      </div>
    </PdxModal>
  );
}
