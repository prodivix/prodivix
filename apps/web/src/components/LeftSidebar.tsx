import type { WebsiteFormat, WebsiteSnapshot } from '@prodivix/ai';
import { PdxButton, PdxDivider, PdxTag, PdxTextarea } from '@prodivix/ui';
import {
  GitCompareArrows,
  History,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';

export type PromptActionMode = 'edit' | 'generate';

export interface LeftSidebarProps {
  originalPrompt: string;
  onChangeOriginalPrompt: (value: string) => void;
  editPrompt: string;
  onChangeEditPrompt: (value: string) => void;
  generateFormat: WebsiteFormat;
  onChangeGenerateFormat: (format: WebsiteFormat) => void;
  isAiBusy: boolean;
  lastAiMessage: string | null;
  lastAiMode: 'llm' | 'demo' | null;
  onGenerate: (prompt: string, format: WebsiteFormat) => void;
  onApplyEdit: (editInstruction: string) => void;
  snapshots: readonly WebsiteSnapshot[];
  currentSnapshotId: string | null;
  baselineSnapshotId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRollbackTo: (snapshotId: string) => void;
  onToggleBaseline: (snapshotId: string) => void;
}

const formatSnapshotTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
};

export function LeftSidebar({
  originalPrompt,
  onChangeOriginalPrompt,
  editPrompt,
  onChangeEditPrompt,
  generateFormat,
  onChangeGenerateFormat,
  isAiBusy,
  lastAiMessage,
  lastAiMode,
  onGenerate,
  onApplyEdit,
  snapshots,
  currentSnapshotId,
  baselineSnapshotId,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRollbackTo,
  onToggleBaseline,
}: LeftSidebarProps) {
  const [actionMode, setActionMode] = useState<PromptActionMode>('edit');
  const [newSitePrompt, setNewSitePrompt] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (actionMode === 'generate') {
      const trimmed = newSitePrompt.trim();
      if (!trimmed) return;
      onGenerate(trimmed, generateFormat);
      return;
    }
    const trimmed = editPrompt.trim();
    if (!trimmed) return;
    onApplyEdit(trimmed);
  };

  return (
    <aside
      aria-label="Prompt and snapshot history"
      className="flex min-h-0 w-76 shrink-0 flex-col border-r border-(--border-subtle) bg-(--bg-panel)"
    >
      <div className="flex flex-col gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 flex items-center gap-1.5 text-xs font-semibold text-(--text-primary)">
            <Sparkles size={13} aria-hidden="true" />
            <span>Prompt</span>
          </h2>
          <div
            role="group"
            aria-label="Prompt mode"
            className="inline-flex rounded border border-(--border-default) bg-(--bg-canvas) p-0.5"
          >
            <button
              type="button"
              onClick={() => setActionMode('edit')}
              aria-pressed={actionMode === 'edit'}
              className={`min-h-6 cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium ${
                actionMode === 'edit'
                  ? 'bg-(--accent-color) text-(--text-inverse)'
                  : 'text-(--text-secondary) hover:text-(--text-primary)'
              }`}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => setActionMode('generate')}
              aria-pressed={actionMode === 'generate'}
              className={`min-h-6 cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium ${
                actionMode === 'generate'
                  ? 'bg-(--accent-color) text-(--text-inverse)'
                  : 'text-(--text-secondary) hover:text-(--text-primary)'
              }`}
            >
              New
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          {actionMode === 'edit' ? (
            <>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="studio-intent-prompt"
                  className="text-[11px] font-medium text-(--text-secondary)"
                >
                  Target Intent
                </label>
                <PdxTextarea
                  id="studio-intent-prompt"
                  rows={2}
                  size="Small"
                  resize="Vertical"
                  value={originalPrompt}
                  onValueChange={onChangeOriginalPrompt}
                  placeholder="Expected page scope..."
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="studio-edit-prompt"
                  className="text-[11px] font-medium text-(--text-secondary)"
                >
                  Edit Request
                </label>
                <PdxTextarea
                  id="studio-edit-prompt"
                  rows={3}
                  size="Small"
                  resize="Vertical"
                  value={editPrompt}
                  onValueChange={onChangeEditPrompt}
                  placeholder='e.g. Change button label to "Read Changelog"'
                />
              </div>

              <PdxButton
                type="submit"
                variant="Primary"
                size="Small"
                loading={isAiBusy}
                loadingText="Applying..."
                disabled={!editPrompt.trim()}
                icon={<Wand2 size={13} />}
              >
                Apply Edit
              </PdxButton>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-(--text-secondary)">
                  Format
                </span>
                <div
                  role="group"
                  aria-label="Output format"
                  className="inline-flex rounded border border-(--border-default) bg-(--bg-canvas) p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => onChangeGenerateFormat('html')}
                    aria-pressed={generateFormat === 'html'}
                    className={`min-h-6 cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium ${
                      generateFormat === 'html'
                        ? 'bg-(--bg-raised) text-(--text-primary)'
                        : 'text-(--text-muted)'
                    }`}
                  >
                    HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeGenerateFormat('react-tsx')}
                    aria-pressed={generateFormat === 'react-tsx'}
                    className={`min-h-6 cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium ${
                      generateFormat === 'react-tsx'
                        ? 'bg-(--bg-raised) text-(--text-primary)'
                        : 'text-(--text-muted)'
                    }`}
                  >
                    TSX
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="studio-generate-prompt"
                  className="text-[11px] font-medium text-(--text-secondary)"
                >
                  Page Brief
                </label>
                <PdxTextarea
                  id="studio-generate-prompt"
                  rows={4}
                  size="Small"
                  resize="Vertical"
                  value={newSitePrompt}
                  onValueChange={setNewSitePrompt}
                  placeholder="Describe the page to generate..."
                />
              </div>

              <PdxButton
                type="submit"
                variant="Primary"
                size="Small"
                loading={isAiBusy}
                loadingText="Generating..."
                disabled={!newSitePrompt.trim()}
                icon={<Sparkles size={13} />}
              >
                Generate Site
              </PdxButton>
            </>
          )}
        </form>

        {lastAiMessage && (
          <div className="flex flex-col gap-1 rounded-md border border-(--border-subtle) bg-(--bg-canvas) p-2 text-[11px] text-(--text-secondary)">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-(--text-primary)">Status</span>
              {lastAiMode && (
                <PdxTag
                  size="Small"
                  variant="Soft"
                  color={lastAiMode === 'llm' ? 'Success' : 'Default'}
                  text={lastAiMode === 'llm' ? 'Model' : 'Demo'}
                />
              )}
            </div>
            <p className="m-0 leading-snug">{lastAiMessage}</p>
          </div>
        )}
      </div>

      <PdxDivider spacing="None" />

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-(--border-subtle) px-3 py-2">
          <h2 className="m-0 flex items-center gap-1.5 text-xs font-semibold text-(--text-primary)">
            <History size={13} aria-hidden="true" />
            <span>Snapshots ({snapshots.length})</span>
          </h2>
          <div className="flex items-center gap-1">
            <PdxButton
              variant="Ghost"
              size="Small"
              iconOnly
              aria-label="Undo snapshot"
              disabled={!canUndo}
              icon={<Undo2 size={13} />}
              onClick={onUndo}
            />
            <PdxButton
              variant="Ghost"
              size="Small"
              iconOnly
              aria-label="Redo snapshot"
              disabled={!canRedo}
              icon={<Redo2 size={13} />}
              onClick={onRedo}
            />
          </div>
        </div>

        <div className="studio-scroll flex flex-1 flex-col gap-1.5 overflow-y-auto p-2">
          {[...snapshots].reverse().map((snap) => {
            const isCurrent = snap.id === currentSnapshotId;
            const isBaseline = snap.id === baselineSnapshotId;
            return (
              <div
                key={snap.id}
                className={`rounded-md border p-2 transition-colors ${
                  isCurrent
                    ? 'border-(--border-strong) bg-(--bg-canvas)'
                    : 'border-(--border-subtle) bg-(--bg-panel) hover:bg-(--bg-canvas)'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-(--text-primary)">
                      {snap.label}
                    </div>
                    <div className="studio-mono text-[10px] text-(--text-muted)">
                      {snap.id} · {formatSnapshotTime(snap.createdAt)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isCurrent && (
                      <PdxTag size="Small" color="Primary" text="Active" />
                    )}
                    {isBaseline && (
                      <PdxTag size="Small" color="Warning" text="Baseline" />
                    )}
                  </div>
                </div>

                {snap.prompt && (
                  <p className="m-0 mt-1 line-clamp-2 text-[11px] text-(--text-secondary)">
                    {snap.prompt}
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => onRollbackTo(snap.id)}
                      className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border border-(--border-default) bg-(--bg-canvas) px-2 py-0.5 text-[11px] font-medium text-(--text-primary) hover:bg-(--bg-raised)"
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      Rollback
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleBaseline(snap.id)}
                    aria-pressed={isBaseline}
                    className={`inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                      isBaseline
                        ? 'border-(--border-strong) bg-(--bg-raised) text-(--text-primary)'
                        : 'border-(--border-subtle) bg-transparent text-(--text-secondary) hover:text-(--text-primary)'
                    }`}
                  >
                    <GitCompareArrows size={11} aria-hidden="true" />
                    {isBaseline ? 'Clear Baseline' : 'Set Before Baseline'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
