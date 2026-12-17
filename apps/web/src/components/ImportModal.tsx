import { PdxButton, PdxInput, PdxModal, PdxTextarea } from '@prodivix/ui';
import { FileUp, FolderOpen } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';

export interface ImportSubmission {
  fileName: string;
  source: string;
  prompt: string;
}

export interface ProjectImportSubmission {
  kind: 'directory' | 'url';
  target: string;
  prompt: string;
}

export interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (payload: ImportSubmission) => void;
  onImportProject: (payload: ProjectImportSubmission) => Promise<void>;
  isImportingProject?: boolean;
  importError?: string | null;
}

type ImportTab = 'file' | 'project';

const inferDefaultFileName = (code: string): string => {
  const trimmed = code.trimStart();
  if (/^---[\r\n]/.test(trimmed)) {
    return 'index.astro';
  }
  if (/^<!doctype\s+html\b|^<html\b/i.test(trimmed)) {
    return 'index.html';
  }
  return 'App.tsx';
};

export function ImportModal({
  open,
  onClose,
  onImport,
  onImportProject,
  isImportingProject = false,
  importError = null,
}: ImportModalProps) {
  const [activeTab, setActiveTab] = useState<ImportTab>('file');
  const [fileName, setFileName] = useState('App.tsx');
  const [source, setSource] = useState('');
  const [prompt, setPrompt] = useState('');
  const [projectTarget, setProjectTarget] = useState('');
  const [projectPrompt, setProjectPrompt] = useState('');
  const [readError, setReadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetFileForm = () => {
    setFileName('App.tsx');
    setSource('');
    setPrompt('');
    setReadError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    setReadError(null);
    onClose();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setReadError(null);
    try {
      const text = await file.text();
      setFileName(file.name);
      setSource(text);
    } catch {
      setReadError('Could not read the selected file.');
    }
  };

  const handleFileSubmit = () => {
    const trimmedSource = source.trim();
    if (!trimmedSource) return;
    const resolvedName = fileName.trim() || inferDefaultFileName(trimmedSource);
    onImport({
      fileName: resolvedName,
      source,
      prompt: prompt.trim(),
    });
    resetFileForm();
  };

  const handleProjectSubmit = async () => {
    const trimmedTarget = projectTarget.trim();
    if (!trimmedTarget) return;
    const kind: 'url' | 'directory' = /^https?:\/\//i.test(trimmedTarget)
      ? 'url'
      : 'directory';
    await onImportProject({
      kind,
      target: trimmedTarget,
      prompt: projectPrompt.trim(),
    });
  };

  const canSubmit =
    activeTab === 'file'
      ? Boolean(source.trim())
      : Boolean(projectTarget.trim()) && !isImportingProject;

  return (
    <PdxModal
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) handleClose();
      }}
      onClose={handleClose}
      size="Medium"
      title="Import"
      description="Open a single file, a local project folder, or a live URL."
      footer={
        <div className="flex items-center justify-end gap-2">
          <PdxButton variant="Ghost" size="Small" onClick={handleClose}>
            Cancel
          </PdxButton>
          <PdxButton
            variant="Primary"
            size="Small"
            loading={activeTab === 'project' && isImportingProject}
            loadingText="Importing..."
            disabled={!canSubmit}
            onClick={() => {
              if (activeTab === 'file') {
                handleFileSubmit();
              } else {
                void handleProjectSubmit();
              }
            }}
          >
            Import
          </PdxButton>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div
          role="tablist"
          aria-label="Import source"
          className="inline-flex rounded-md border border-(--border-default) bg-(--bg-panel) p-0.5"
        >
          <button
            id="import-tab-file"
            type="button"
            role="tab"
            aria-selected={activeTab === 'file'}
            aria-controls="import-panel-file"
            onClick={() => setActiveTab('file')}
            className={`inline-flex min-h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border-0 px-3 text-xs font-medium transition-colors ${
              activeTab === 'file'
                ? 'bg-(--accent-color) text-(--text-inverse)'
                : 'bg-transparent text-(--text-secondary) hover:text-(--text-primary)'
            }`}
          >
            <FileUp size={13} aria-hidden="true" />
            <span>File / Paste</span>
          </button>
          <button
            id="import-tab-project"
            type="button"
            role="tab"
            aria-selected={activeTab === 'project'}
            aria-controls="import-panel-project"
            onClick={() => setActiveTab('project')}
            className={`inline-flex min-h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded border-0 px-3 text-xs font-medium transition-colors ${
              activeTab === 'project'
                ? 'bg-(--accent-color) text-(--text-inverse)'
                : 'bg-transparent text-(--text-secondary) hover:text-(--text-primary)'
            }`}
          >
            <FolderOpen size={13} aria-hidden="true" />
            <span>Project / URL</span>
          </button>
        </div>

        {(readError || importError) && (
          <div
            role="alert"
            className="rounded border border-(--border-default) bg-(--danger-subtle) px-2.5 py-1.5 text-xs text-(--danger-color)"
          >
            {readError ?? importError}
          </div>
        )}

        {activeTab === 'file' ? (
          <div
            id="import-panel-file"
            role="tabpanel"
            aria-labelledby="import-tab-file"
            className="flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between gap-3 rounded-md border border-(--border-subtle) bg-(--bg-panel) p-2.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-(--text-primary)">
                  Upload File
                </div>
                <div className="truncate text-[11px] text-(--text-secondary)">
                  .html, .htm, .tsx, .jsx, or .astro
                </div>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  id="studio-import-file"
                  type="file"
                  accept=".html,.htm,.tsx,.jsx,.astro"
                  aria-label="Choose HTML, TSX, or Astro file"
                  onChange={(event) => void handleFileChange(event)}
                  className="sr-only"
                />
                <PdxButton
                  variant="Secondary"
                  size="Small"
                  icon={<FileUp size={13} />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose File
                </PdxButton>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="studio-import-filename"
                  className="text-xs font-medium text-(--text-secondary)"
                >
                  File Name
                </label>
                <PdxInput
                  id="studio-import-filename"
                  size="Small"
                  value={fileName}
                  onValueChange={setFileName}
                  placeholder="App.tsx or index.html"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="studio-import-prompt"
                  className="text-xs font-medium text-(--text-secondary)"
                >
                  Original Prompt (Optional)
                </label>
                <PdxInput
                  id="studio-import-prompt"
                  size="Small"
                  value={prompt}
                  onValueChange={setPrompt}
                  placeholder="Expected page goal..."
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="studio-import-code"
                className="text-xs font-medium text-(--text-secondary)"
              >
                Source Code
              </label>
              <PdxTextarea
                id="studio-import-code"
                rows={10}
                size="Small"
                resize="Vertical"
                className="studio-mono text-xs"
                value={source}
                onValueChange={(next) => {
                  setSource(next);
                  if (!fileName.trim()) {
                    setFileName(inferDefaultFileName(next));
                  }
                }}
                placeholder="Paste HTML, React TSX, or Astro..."
              />
            </div>
          </div>
        ) : (
          <div
            id="import-panel-project"
            role="tabpanel"
            aria-labelledby="import-tab-project"
            className="flex flex-col gap-3.5"
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="studio-import-project-target"
                className="text-xs font-medium text-(--text-secondary)"
              >
                Folder Path or Live URL
              </label>
              <PdxInput
                id="studio-import-project-target"
                size="Small"
                value={projectTarget}
                onValueChange={setProjectTarget}
                placeholder="D:\Projects\MyApp or http://localhost:4321"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="studio-import-project-prompt"
                className="text-xs font-medium text-(--text-secondary)"
              >
                Original Prompt (Optional)
              </label>
              <PdxTextarea
                id="studio-import-project-prompt"
                rows={3}
                size="Small"
                resize="Vertical"
                value={projectPrompt}
                onValueChange={setProjectPrompt}
                placeholder="Describe what the site is intended to do..."
              />
            </div>
          </div>
        )}
      </div>
    </PdxModal>
  );
}
