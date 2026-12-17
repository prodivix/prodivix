import { useMemo } from 'react';
import type React from 'react';
import { type PdxComponent } from '@prodivix/shared';
import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import { getDataAttributes } from '../foundation/component';
import './PdxRoute.scss';

export interface WorkspaceRouteOutletBinding {
  outletNodeId: string;
  pageDocId?: string;
}

export interface WorkspaceRouteCodeReference {
  artifactId: string;
  exportName?: string;
  symbolId?: string;
}

export interface WorkspaceRouteRuntime {
  loaderRef?: WorkspaceRouteCodeReference;
  actionRef?: WorkspaceRouteCodeReference;
  guardRef?: WorkspaceRouteCodeReference;
}

export interface WorkspaceRouteNode {
  id: string;
  segment?: string;
  index?: boolean;
  layoutDocId?: string;
  pageDocId?: string;
  outletNodeId?: string;
  outletBindings?: Record<string, WorkspaceRouteOutletBinding>;
  runtime?: WorkspaceRouteRuntime;
  children?: WorkspaceRouteNode[];
}

export interface RouteModule {
  moduleId: string;
  version: string;
  root: WorkspaceRouteNode;
}

export interface RouteModuleMount {
  mountId: string;
  moduleRef: string;
  mountPath?: string;
  parentRouteNodeId?: string;
}

export interface WorkspaceRouteManifest {
  version: string;
  root: WorkspaceRouteNode;
  modules?: Record<string, RouteModule>;
  mounts?: RouteModuleMount[];
}

type SegmentMatcher = {
  kind: 'static' | 'dynamic' | 'wildcard';
  value: string;
};

type FlattenedRouteItem = {
  id: string;
  path: string;
  depth: number;
  node: WorkspaceRouteNode;
  parentId?: string;
};

const trimSlashes = (value: string): string =>
  value.replace(/^\/+/, '').replace(/\/+$/, '');

const normalizeRoutePath = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) return '/';
  const withoutHash = trimmed.split('#')[0] ?? trimmed;
  const withoutQuery = withoutHash.split('?')[0] ?? withoutHash;
  const pieces = withoutQuery
    .split('/')
    .map((piece) => piece.trim())
    .filter(Boolean);
  return pieces.length ? `/${pieces.join('/')}` : '/';
};

const splitRoutePath = (value: string): string[] => {
  const normalized = normalizeRoutePath(value);
  return normalized === '/' ? [] : normalized.slice(1).split('/');
};

const isIndexRouteNode = (node: WorkspaceRouteNode): boolean =>
  node.index === true;

const buildRoutePath = (
  parentPath: string,
  node: WorkspaceRouteNode
): string => {
  const normalizedParent = normalizeRoutePath(parentPath);
  if (isIndexRouteNode(node)) return normalizedParent;
  const segment = trimSlashes(node.segment ?? '');
  if (!segment) return normalizedParent;
  return normalizeRoutePath(
    normalizedParent === '/' ? segment : `${normalizedParent}/${segment}`
  );
};

const flattenRouteManifest = (
  manifestOrNode: WorkspaceRouteManifest | WorkspaceRouteNode,
  parentPath = '/',
  depth = 0,
  parentId?: string
): FlattenedRouteItem[] => {
  const node = 'root' in manifestOrNode ? manifestOrNode.root : manifestOrNode;
  const currentPath = buildRoutePath(parentPath, node);
  const items: FlattenedRouteItem[] = [];
  if (node.id !== 'root') {
    items.push({
      id: node.id,
      path: currentPath,
      depth,
      node,
      parentId,
    });
  }
  for (const child of node.children ?? []) {
    items.push(...flattenRouteManifest(child, currentPath, depth + 1, node.id));
  }
  return items;
};

const resolveRouteMatchChain = (
  manifest: WorkspaceRouteManifest,
  routeNodeId: string
): WorkspaceRouteNode[] => {
  const walk = (
    node: WorkspaceRouteNode,
    chain: WorkspaceRouteNode[]
  ): WorkspaceRouteNode[] | null => {
    const nextChain = [...chain, node];
    if (node.id === routeNodeId) return nextChain;
    for (const child of node.children ?? []) {
      const matched = walk(child, nextChain);
      if (matched) return matched;
    }
    return null;
  };
  return walk(manifest.root, []) ?? [];
};

const createSegmentMatchers = (node: WorkspaceRouteNode): SegmentMatcher[] => {
  if (isIndexRouteNode(node)) return [];
  const segment = trimSlashes((node.segment ?? '').trim());
  if (!segment) return [];
  const pieces = segment.split('/');
  const matchers: SegmentMatcher[] = [];
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index];
    if (!piece) return [];
    if (piece === '*' || piece.startsWith('*')) {
      if (index !== pieces.length - 1) return [];
      matchers.push({ kind: 'wildcard', value: piece });
      continue;
    }
    if (piece.startsWith('[...') && piece.endsWith(']')) {
      const name = piece.slice(4, -1);
      if (!name || index !== pieces.length - 1) return [];
      matchers.push({ kind: 'wildcard', value: name });
      continue;
    }
    if (piece.startsWith(':')) {
      const name = piece.slice(1);
      if (!name) return [];
      matchers.push({ kind: 'dynamic', value: name });
      continue;
    }
    if (piece.startsWith('[') && piece.endsWith(']')) {
      const name = piece.slice(1, -1);
      if (!name) return [];
      matchers.push({ kind: 'dynamic', value: name });
      continue;
    }
    matchers.push({ kind: 'static', value: piece });
  }
  return matchers;
};

const matchNodeSegments = (
  node: WorkspaceRouteNode,
  segments: string[]
): { matched: boolean; consumed: number } => {
  if (isIndexRouteNode(node)) {
    return { matched: segments.length === 0, consumed: 0 };
  }
  const matchers = createSegmentMatchers(node);
  if (!matchers.length) return { matched: true, consumed: 0 };
  let consumed = 0;
  for (const matcher of matchers) {
    if (matcher.kind === 'wildcard') {
      return { matched: true, consumed: segments.length };
    }
    const current = segments[consumed];
    if (!current) return { matched: false, consumed: 0 };
    if (matcher.kind === 'static' && matcher.value !== current) {
      return { matched: false, consumed: 0 };
    }
    consumed += 1;
  }
  return { matched: true, consumed };
};

const completeEmptyRouteChain = (
  parent: WorkspaceRouteNode,
  chain: WorkspaceRouteNode[],
  visited = new Set<string>()
): WorkspaceRouteNode[] => {
  if (visited.has(parent.id)) return chain;
  const nextVisited = new Set(visited).add(parent.id);
  const children = parent.children ?? [];
  const indexChild = children.find((candidate) => isIndexRouteNode(candidate));
  if (indexChild) return [...chain, indexChild];
  const pathlessChild = [...children]
    .filter(
      (candidate) =>
        !isIndexRouteNode(candidate) &&
        createSegmentMatchers(candidate).length === 0
    )
    .sort((left, right) => compareUnicodeCodePoints(left.id, right.id))[0];
  return pathlessChild
    ? completeEmptyRouteChain(
        pathlessChild,
        [...chain, pathlessChild],
        nextVisited
      )
    : chain;
};

const matchChildren = (
  parent: WorkspaceRouteNode,
  segments: string[],
  chain: WorkspaceRouteNode[]
): WorkspaceRouteNode[] | null => {
  const children = parent.children ?? [];
  const rankedChildren = [...children].sort((left, right) => {
    const leftIsIndex = isIndexRouteNode(left);
    const rightIsIndex = isIndexRouteNode(right);
    if (leftIsIndex !== rightIsIndex) return leftIsIndex ? 1 : -1;
    const rank = (node: WorkspaceRouteNode) => {
      const matchers = createSegmentMatchers(node);
      return {
        kinds: matchers.map((matcher) =>
          matcher.kind === 'static' ? 3 : matcher.kind === 'dynamic' ? 2 : 1
        ),
        length: matchers.length,
      };
    };
    const leftRank = rank(left);
    const rightRank = rank(right);
    const maximumLength = Math.max(
      leftRank.kinds.length,
      rightRank.kinds.length
    );
    for (let index = 0; index < maximumLength; index += 1) {
      const difference =
        (rightRank.kinds[index] ?? 0) - (leftRank.kinds[index] ?? 0);
      if (difference !== 0) return difference;
    }
    return (
      rightRank.length - leftRank.length ||
      compareUnicodeCodePoints(left.id, right.id)
    );
  });

  for (const child of rankedChildren) {
    const result = matchNodeSegments(child, segments);
    if (!result.matched) continue;
    const remaining = segments.slice(result.consumed);
    const nextChain = [...chain, child];
    if (!remaining.length) {
      return completeEmptyRouteChain(child, nextChain);
    }
    const nested = matchChildren(child, remaining, nextChain);
    if (nested) return nested;
  }

  return null;
};

const matchRouteManifest = (
  manifest: WorkspaceRouteManifest,
  path: string
): WorkspaceRouteNode[] => {
  const segments = splitRoutePath(path);
  if (!segments.length) {
    return completeEmptyRouteChain(manifest.root, [manifest.root]);
  }
  return matchChildren(manifest.root, segments, [manifest.root]) ?? [];
};

type PdxRouteScope = 'workspace' | 'module';

interface PdxRouteSpecificProps {
  routeScope?: PdxRouteScope;
  moduleScope?: string;
  routeManifest?: WorkspaceRouteManifest;
  routeModule?: RouteModule;
  activeRouteNodeId?: string;
  debugPath?: string;
  emptyText?: string;
  children?: React.ReactNode;
}

export interface PdxRouteProps extends PdxComponent, PdxRouteSpecificProps {}

const toRouteModuleManifest = (
  routeModule: RouteModule | undefined
): WorkspaceRouteManifest | null =>
  routeModule
    ? {
        version: routeModule.version,
        root: routeModule.root,
      }
    : null;

function PdxRoute({
  routeScope = 'workspace',
  moduleScope,
  routeManifest: routeManifestProp,
  routeModule,
  activeRouteNodeId,
  debugPath,
  emptyText = 'No route module selected.',
  children,
  className,
  style,
  id,
  dataAttributes = {},
}: PdxRouteProps) {
  const routeManifest = useMemo(
    () => routeManifestProp ?? toRouteModuleManifest(routeModule),
    [routeManifestProp, routeModule]
  );
  const projection = useMemo(() => {
    if (!routeManifest) return null;
    const matchChain = activeRouteNodeId?.trim()
      ? resolveRouteMatchChain(routeManifest, activeRouteNodeId)
      : matchRouteManifest(routeManifest, normalizeRoutePath(debugPath ?? '/'));
    const activeRouteNode =
      matchChain.filter((node) => node.id !== routeManifest.root.id).at(-1) ??
      null;
    if (!activeRouteNode) return null;
    const activeRoutePath =
      flattenRouteManifest(routeManifest).find(
        (item) => item.id === activeRouteNode.id
      )?.path ?? normalizeRoutePath(debugPath ?? '/');
    return {
      routeNodeId: activeRouteNode.id,
      path: activeRoutePath,
    };
  }, [activeRouteNodeId, debugPath, routeManifest]);

  const content =
    children ??
    (projection ? (
      <div className="PdxRouteEmpty">{projection.path}</div>
    ) : (
      <div className="PdxRouteEmpty">{emptyText}</div>
    ));

  return (
    <div
      className={`PdxRoute ${className ?? ''}`.trim()}
      style={style as React.CSSProperties | undefined}
      id={id}
      {...getDataAttributes(dataAttributes)}
      data-route-scope={routeScope}
      data-route-module-id={routeModule?.moduleId ?? moduleScope}
      data-route-node-id={projection?.routeNodeId}
      data-route-projected-path={projection?.path}
    >
      {content}
    </div>
  );
}

export default PdxRoute;
