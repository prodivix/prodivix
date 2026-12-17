import type {
  PirDocument,
  PirElementNode,
  PirNode,
  PirSourcePatch,
} from '@prodivix/code-pir';
import {
  PdxButton,
  PdxCard,
  PdxDivider,
  PdxEmpty,
  PdxInput,
  PdxTag,
  PdxTextarea,
} from '@prodivix/ui';
import {
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronRight,
  Code,
  Component,
  Layers,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';

export interface PirInspectorPanelProps {
  pir: PirDocument | null;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  isPatching: boolean;
  onApplyPatch: (patch: PirSourcePatch) => void;
}

const isSuspectedNoopNode = (node: PirNode): boolean => {
  if (node.kind === 'code-island') {
    return false;
  }
  if (node.events.some((evt) => evt.isSuspectedNoop)) {
    return true;
  }
  if (node.kind === 'element' && node.tag === 'a') {
    const href =
      typeof node.props.href === 'string' ? node.props.href.trim() : '';
    if (
      href === '#' ||
      href === '' ||
      href.toLowerCase().startsWith('javascript:')
    ) {
      return true;
    }
  }
  return false;
};

const getNodeLabel = (node: PirNode): string => {
  if (node.kind === 'element') {
    return `<${node.tag}>`;
  }
  if (node.kind === 'component') {
    return `<${node.componentName} />`;
  }
  return `{${node.islandKind}}`;
};

const getNodeSubtitle = (node: PirNode): string | null => {
  if (node.kind === 'element' && node.text) {
    const trimmed = node.text.trim();
    return trimmed.length > 36 ? `${trimmed.slice(0, 36)}…` : trimmed;
  }
  if (node.kind === 'code-island') {
    const trimmed = node.expressionPreview.trim();
    return trimmed.length > 36 ? `${trimmed.slice(0, 36)}…` : trimmed;
  }
  return null;
};

interface TreeRowProps {
  pir: PirDocument;
  nodeId: string;
  depth: number;
  selectedNodeId: string | null;
  collapsedIds: ReadonlySet<string>;
  onToggleCollapse: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
}

function PirTreeNodeRow({
  pir,
  nodeId,
  depth,
  selectedNodeId,
  collapsedIds,
  onToggleCollapse,
  onSelectNode,
}: TreeRowProps) {
  const node = pir.nodes[nodeId];
  if (!node) return null;

  const hasChildren = node.children.length > 0;
  const isCollapsed = collapsedIds.has(nodeId);
  const isSelected = nodeId === selectedNodeId;
  const suspectedNoop = isSuspectedNoopNode(node);
  const subtitle = getNodeSubtitle(node);

  return (
    <li className="list-none">
      <div
        className={`flex min-h-7 items-center gap-1 rounded px-1 py-0.5 text-xs transition-colors ${
          isSelected
            ? 'bg-(--accent-color) text-(--text-inverse)'
            : 'text-(--text-primary) hover:bg-(--bg-raised)'
        }`}
        style={{ paddingLeft: `${depth * 12 + 4}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? `Expand ${nodeId}` : `Collapse ${nodeId}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse(nodeId);
            }}
            className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-inherit opacity-80 hover:opacity-100"
          >
            {isCollapsed ? (
              <ChevronRight size={12} aria-hidden="true" />
            ) : (
              <ChevronDown size={12} aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="w-6 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          onClick={() => onSelectNode(nodeId)}
          aria-current={isSelected ? 'true' : undefined}
          className="flex min-h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-inherit"
        >
          {node.kind === 'element' ? (
            <Box size={12} className="shrink-0 opacity-75" aria-hidden="true" />
          ) : node.kind === 'component' ? (
            <Component
              size={12}
              className="shrink-0 opacity-75"
              aria-hidden="true"
            />
          ) : (
            <Code
              size={12}
              className="shrink-0 opacity-75"
              aria-hidden="true"
            />
          )}

          <span className="studio-mono shrink-0 font-medium">
            {getNodeLabel(node)}
          </span>

          {subtitle && (
            <span
              className={`truncate text-[11px] ${
                isSelected ? 'opacity-90' : 'text-(--text-muted)'
              }`}
            >
              {subtitle}
            </span>
          )}

          <span className="ml-auto flex shrink-0 items-center gap-1 pr-1">
            {suspectedNoop && (
              <span
                title="Suspected dead link or empty handler"
                className={`studio-mono rounded px-1 text-[10px] font-semibold ${
                  isSelected
                    ? 'bg-white/20 text-white'
                    : 'bg-(--warning-subtle) text-(--warning-color)'
                }`}
              >
                NOOP
              </span>
            )}
            <span
              className={`studio-mono text-[10px] ${
                isSelected ? 'opacity-85' : 'text-(--text-muted)'
              }`}
            >
              L{node.span.startLine}
            </span>
          </span>
        </button>
      </div>

      {hasChildren && !isCollapsed && (
        <ul className="m-0 list-none p-0">
          {node.children.map((childId) => (
            <PirTreeNodeRow
              key={childId}
              pir={pir}
              nodeId={childId}
              depth={depth + 1}
              selectedNodeId={selectedNodeId}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              onSelectNode={onSelectNode}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

const isElementNode = (node: PirNode): node is PirElementNode =>
  node.kind === 'element';

export function PirInspectorPanel({
  pir,
  selectedNodeId,
  onSelectNode,
  isPatching,
  onApplyPatch,
}: PirInspectorPanelProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set()
  );
  const selectedNode =
    selectedNodeId && pir?.nodes[selectedNodeId]
      ? pir.nodes[selectedNodeId]
      : null;

  const [draftText, setDraftText] = useState('');
  const [draftClassName, setDraftClassName] = useState('');
  const [propName, setPropName] = useState('');
  const [propValue, setPropValue] = useState('');

  useEffect(() => {
    if (!selectedNode) {
      setDraftText('');
      setDraftClassName('');
      setPropName('');
      setPropValue('');
      return;
    }
    if (selectedNode.kind === 'element') {
      setDraftText(selectedNode.text ?? '');
      setDraftClassName(selectedNode.className ?? '');
    } else if (selectedNode.kind === 'component') {
      setDraftText('');
      setDraftClassName(selectedNode.className ?? '');
    } else {
      setDraftText('');
      setDraftClassName('');
    }
    setPropName('');
    setPropValue('');
  }, [selectedNode]);

  if (!pir) {
    return (
      <div className="p-4">
        <PdxEmpty
          icon={<Layers size={22} />}
          title="No structure loaded"
          description="Load or edit a page to inspect its element tree."
        />
      </div>
    );
  }

  const coveragePct = Math.round(pir.stats.liftCoverageRatio * 100);
  const noopNodesCount = Object.values(pir.nodes).filter(
    isSuspectedNoopNode
  ).length;

  const toggleCollapse = (nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 border-b border-(--border-subtle) p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 text-xs font-semibold text-(--text-primary)">
            Structure
          </h2>
          <div className="flex items-center gap-1">
            <PdxTag
              size="Small"
              color={coveragePct >= 80 ? 'Success' : 'Warning'}
              text={`${coveragePct}% lifted`}
            />
            {noopNodesCount > 0 && (
              <PdxTag
                size="Small"
                color="Warning"
                text={`${noopNodesCount} NOOP`}
              />
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <div className="rounded border border-(--border-subtle) bg-(--bg-canvas) px-2 py-1">
            <div className="text-(--text-muted)">Elements</div>
            <div className="font-semibold text-(--text-primary)">
              {pir.stats.elementCount}
            </div>
          </div>
          <div className="rounded border border-(--border-subtle) bg-(--bg-canvas) px-2 py-1">
            <div className="text-(--text-muted)">Islands</div>
            <div className="font-semibold text-(--text-primary)">
              {pir.stats.codeIslandCount}
            </div>
          </div>
          <div className="rounded border border-(--border-subtle) bg-(--bg-canvas) px-2 py-1">
            <div className="text-(--text-muted)">Interactive</div>
            <div className="font-semibold text-(--text-primary)">
              {pir.stats.interactiveCount}
            </div>
          </div>
        </div>
      </div>

      <nav
        aria-label="Element structure"
        className="studio-scroll min-h-0 flex-1 overflow-y-auto p-2"
      >
        {pir.rootIds.length === 0 ? (
          <PdxEmpty
            size="Small"
            title="Empty tree"
            description="No elements detected."
          />
        ) : (
          <ul className="m-0 list-none p-0">
            {pir.rootIds.map((rootId) => (
              <PirTreeNodeRow
                key={rootId}
                pir={pir}
                nodeId={rootId}
                depth={0}
                selectedNodeId={selectedNodeId}
                collapsedIds={collapsedIds}
                onToggleCollapse={toggleCollapse}
                onSelectNode={onSelectNode}
              />
            ))}
          </ul>
        )}
      </nav>

      <PdxDivider spacing="None" />

      <div className="studio-scroll max-h-[52%] shrink-0 overflow-y-auto bg-(--bg-canvas) p-3">
        {!selectedNode ? (
          <div className="py-3 text-center text-xs text-(--text-muted)">
            Select a node to edit text, classes, or attributes.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="studio-mono text-xs font-semibold text-(--text-primary)">
                    {getNodeLabel(selectedNode)}
                  </span>
                  <PdxTag size="Small" text={selectedNode.role} />
                  <span className="studio-mono text-[10px] text-(--text-muted)">
                    {selectedNode.id} · L{selectedNode.span.startLine}–L
                    {selectedNode.span.endLine}
                  </span>
                </div>
              </div>
              <PdxButton
                variant="Secondary"
                tone="Danger"
                size="Small"
                loading={isPatching}
                icon={<Trash2 size={12} />}
                onClick={() =>
                  onApplyPatch({
                    kind: 'delete-node',
                    nodeId: selectedNode.id,
                  })
                }
              >
                Delete Node
              </PdxButton>
            </div>

            {isSuspectedNoopNode(selectedNode) && (
              <div className="flex items-center gap-1.5 rounded border border-(--border-default) bg-(--warning-subtle) px-2.5 py-1.5 text-[11px] text-(--warning-color)">
                <AlertTriangle
                  size={13}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span>Dead link or empty click handler detected.</span>
              </div>
            )}

            {isElementNode(selectedNode) &&
              (selectedNode.textSpan !== undefined ||
                selectedNode.children.length === 0) && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="pir-node-text-input"
                    className="text-[11px] font-medium text-(--text-secondary)"
                  >
                    Text Content
                  </label>
                  <div className="flex items-center gap-1.5">
                    <PdxInput
                      id="pir-node-text-input"
                      size="Small"
                      className="flex-1"
                      value={draftText}
                      onValueChange={setDraftText}
                      placeholder="Element text..."
                    />
                    <PdxButton
                      variant="Secondary"
                      size="Small"
                      disabled={isPatching}
                      onClick={() =>
                        onApplyPatch({
                          kind: 'update-text',
                          nodeId: selectedNode.id,
                          text: draftText,
                        })
                      }
                    >
                      Apply
                    </PdxButton>
                  </div>
                </div>
              )}

            {selectedNode.kind !== 'code-island' && (
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="pir-node-class-input"
                  className="text-[11px] font-medium text-(--text-secondary)"
                >
                  Classes
                </label>
                <PdxTextarea
                  id="pir-node-class-input"
                  rows={2}
                  size="Small"
                  resize="Vertical"
                  value={draftClassName}
                  onValueChange={setDraftClassName}
                  placeholder="flex items-center gap-4 px-6 py-4"
                />
                <div className="flex justify-end">
                  <PdxButton
                    variant="Secondary"
                    size="Small"
                    disabled={isPatching}
                    onClick={() =>
                      onApplyPatch({
                        kind: 'update-className',
                        nodeId: selectedNode.id,
                        className: draftClassName,
                      })
                    }
                  >
                    Patch Classes
                  </PdxButton>
                </div>
              </div>
            )}

            {selectedNode.kind !== 'code-island' && (
              <PdxCard variant="Flat" padding="Small">
                <div className="mb-1.5 text-[11px] font-medium text-(--text-secondary)">
                  Attributes
                </div>
                {Object.keys(selectedNode.props).length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {Object.entries(selectedNode.props).map(([key, value]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setPropName(key);
                          setPropValue(String(value));
                        }}
                        className="studio-mono inline-flex min-h-6 cursor-pointer items-center rounded border border-(--border-default) bg-(--bg-canvas) px-2 py-0.5 text-[10px] text-(--text-primary) hover:bg-(--bg-raised)"
                      >
                        {key}={JSON.stringify(value)}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <PdxInput
                    size="Small"
                    aria-label="Attribute name"
                    value={propName}
                    onValueChange={setPropName}
                    placeholder="href"
                    className="w-24"
                  />
                  <PdxInput
                    size="Small"
                    aria-label="Attribute value"
                    value={propValue}
                    onValueChange={setPropValue}
                    placeholder="#section"
                    className="flex-1"
                  />
                  <PdxButton
                    variant="Secondary"
                    size="Small"
                    disabled={isPatching || !propName.trim()}
                    onClick={() =>
                      onApplyPatch({
                        kind: 'update-prop',
                        nodeId: selectedNode.id,
                        name: propName.trim(),
                        value: propValue === '' ? null : propValue,
                      })
                    }
                  >
                    Set
                  </PdxButton>
                </div>
              </PdxCard>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
