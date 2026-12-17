/** 0-based UTF-16 byte/code-unit offsets paired with 1-based line and column coordinates. */
export interface SourceSpan {
  start: number;
  end: number;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface DomRectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PirTailwindTokens {
  layout: string[];
  spacing: string[];
  sizing: string[];
  typography: string[];
  colors: string[];
  effects: string[];
  other: string[];
}

export type PirSemanticRole =
  | 'page'
  | 'header'
  | 'nav'
  | 'main'
  | 'footer'
  | 'section'
  | 'aside'
  | 'heading'
  | 'text'
  | 'cta'
  | 'button'
  | 'link'
  | 'form'
  | 'input'
  | 'media'
  | 'list'
  | 'card'
  | 'badge'
  | 'dialog'
  | 'generic';

export interface PirEventInfo {
  name: string;
  isSuspectedNoop: boolean;
  preview: string;
}

export interface PirBaseNode {
  id: string;
  parentId: string | null;
  children: string[];
  span: SourceSpan;
  role: PirSemanticRole;
  bbox?: DomRectBox;
  visible?: boolean;
  accessibleName?: string;
}

export interface PirElementNode extends PirBaseNode {
  kind: 'element';
  tag: string;
  text?: string;
  textSpan?: SourceSpan;
  className?: string;
  classNameSpan?: SourceSpan;
  tailwind?: PirTailwindTokens;
  style?: Record<string, string | number>;
  props: Record<string, string | number | boolean>;
  dynamicProps: string[];
  events: PirEventInfo[];
}

export interface PirComponentNode extends PirBaseNode {
  kind: 'component';
  componentName: string;
  className?: string;
  classNameSpan?: SourceSpan;
  props: Record<string, string | number | boolean>;
  dynamicProps: string[];
  events: PirEventInfo[];
}

export type PirCodeIslandKind =
  'list' | 'conditional' | 'expression' | 'fragment';

export interface PirCodeIslandNode extends PirBaseNode {
  kind: 'code-island';
  islandKind: PirCodeIslandKind;
  expressionPreview: string;
}

export type PirNode = PirElementNode | PirComponentNode | PirCodeIslandNode;

export interface PirLiftStats {
  totalNodes: number;
  elementCount: number;
  componentCount: number;
  codeIslandCount: number;
  liftCoverageRatio: number;
  interactiveCount: number;
  suspectedNoopHandlerCount: number;
}

export type PirFramework = 'react-tsx' | 'html' | 'astro';

export interface PirDocument {
  version: 1;
  sourcePath: string;
  framework: PirFramework;
  componentName?: string;
  rootIds: string[];
  nodes: Record<string, PirNode>;
  stats: PirLiftStats;
  warnings: string[];
}

export interface DomElementSnapshot {
  tag: string;
  text?: string;
  idAttr?: string;
  className?: string;
  role?: string;
  accessibleName?: string;
  pirId?: string;
  bbox: DomRectBox;
  visible: boolean;
}

export type PirSourcePatch =
  | { kind: 'update-text'; nodeId: string; text: string }
  | { kind: 'update-className'; nodeId: string; className: string }
  | {
      kind: 'update-prop';
      nodeId: string;
      name: string;
      value: string | boolean | null;
    }
  | { kind: 'delete-node'; nodeId: string };

export interface LiftCodeOptions {
  sourcePath?: string;
  framework?: 'react-tsx' | 'html' | 'astro' | 'auto';
}

export interface SerializePirOptions {
  maxNodes?: number;
}
