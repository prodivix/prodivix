import ts from 'typescript';
import { isUnsafeObjectKey } from '@prodivix/shared/safety';
import {
  isSuspectedNoopInlineHandler,
  parseInlineCssStyle,
} from './liftHtml.js';
import { inferSemanticRole } from './roles.js';
import {
  SourceLineIndex,
  normalizeWhitespace,
  trimmedRange,
  truncatePreview,
} from './span.js';
import { parseTailwindClasses } from './tailwind.js';
import type {
  PirCodeIslandKind,
  PirCodeIslandNode,
  PirComponentNode,
  PirElementNode,
  PirEventInfo,
  PirNode,
  SourceSpan,
} from './types.js';

export interface TsxLiftResult {
  componentName?: string;
  rootIds: string[];
  nodes: Record<string, PirNode>;
  warnings: string[];
}

export interface TsxLiftOptions {
  /** Original unmasked source used for SourceSpan indexing and text slicing. */
  originalSource?: string;
  /** Offset subtracted from parsed AST positions when source was synthetically wrapped. */
  offsetDelta?: number;
  /** When true, lifts direct children of the outer synthetic fragment as rootIds. */
  unwrapRootFragment?: boolean;
  /** Enables Astro template conventions (`class`, `class:list`, string `style`, inline `on*`). */
  astroMode?: boolean;
}

type FunctionNode =
  ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

interface ComponentCandidate {
  name?: string;
  fn: FunctionNode;
  priority: number;
  returnExpr: ts.Expression;
  spanSize: number;
  order: number;
}

const PREFERRED_COMPONENT_NAMES = new Set([
  'App',
  'Page',
  'Home',
  'HomePage',
  'LandingPage',
  'Index',
  'Main',
  'Root',
]);

const CONSOLE_NOOP_METHODS = new Set(['log', 'warn', 'info', 'debug', 'trace']);

const EVENT_NOOP_METHODS = new Set([
  'preventDefault',
  'stopPropagation',
  'stopImmediatePropagation',
]);

const CLASS_HELPER_NAMES = new Set([
  'cn',
  'clsx',
  'classNames',
  'classnames',
  'cx',
  'twMerge',
]);

const decodeBasicEntities = (value: string): string =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&copy;/g, '©');

const unwrapExpression = (expr: ts.Expression): ts.Expression => {
  let current = expr;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
};

const unwrapComponentWrapper = (expr: ts.Expression): FunctionNode | null => {
  const unwrapped = unwrapExpression(expr);
  if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
    return unwrapped;
  }
  if (ts.isCallExpression(unwrapped) && unwrapped.arguments.length > 0) {
    const callee = unwrapped.expression;
    const calleeName = ts.isIdentifier(callee)
      ? callee.text
      : ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : '';
    if (
      calleeName === 'memo' ||
      calleeName === 'forwardRef' ||
      calleeName === 'observer'
    ) {
      const firstArg = unwrapped.arguments[0];
      if (firstArg) {
        return unwrapComponentWrapper(firstArg);
      }
    }
  }
  return null;
};

const unwrapCallbackExpression = (expr: ts.Expression): ts.Expression => {
  const unwrapped = unwrapExpression(expr);
  if (ts.isCallExpression(unwrapped) && unwrapped.arguments.length > 0) {
    const callee = unwrapped.expression;
    const calleeName = ts.isIdentifier(callee)
      ? callee.text
      : ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : '';
    if (calleeName === 'useCallback') {
      const firstArg = unwrapped.arguments[0];
      if (firstArg) {
        return unwrapExpression(firstArg);
      }
    }
  }
  return unwrapped;
};

const isJsxNode = (
  node: ts.Node
): node is ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment =>
  ts.isJsxElement(node) ||
  ts.isJsxSelfClosingElement(node) ||
  ts.isJsxFragment(node);

const containsJsx = (node: ts.Node): boolean => {
  if (isJsxNode(node)) {
    return true;
  }
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (isJsxNode(child)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return found;
};

const extractPrimaryReturnJsx = (
  fn: FunctionNode,
  sourceFile: ts.SourceFile
): ts.Expression | null => {
  if (!fn.body) {
    return null;
  }
  if (!ts.isBlock(fn.body)) {
    const expr = unwrapExpression(fn.body);
    return containsJsx(expr) ? expr : null;
  }

  const returnExprs: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isClassExpression(node)
    ) {
      return;
    }
    if (ts.isReturnStatement(node) && node.expression) {
      const expr = unwrapExpression(node.expression);
      if (containsJsx(expr)) {
        returnExprs.push(expr);
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);

  if (returnExprs.length === 0) {
    return null;
  }

  let best = returnExprs[0]!;
  let bestSize = best.getEnd() - best.getStart(sourceFile);
  for (let i = 1; i < returnExprs.length; i += 1) {
    const candidate = returnExprs[i]!;
    const size = candidate.getEnd() - candidate.getStart(sourceFile);
    if (size >= bestSize) {
      best = candidate;
      bestSize = size;
    }
  }
  return best;
};

const hasModifier = (node: ts.HasModifiers, kind: ts.SyntaxKind): boolean => {
  const modifiers = ts.getModifiers(node);
  return modifiers ? modifiers.some((mod) => mod.kind === kind) : false;
};

const collectScopeFunctions = (
  container: ts.SourceFile | ts.Block
): Map<string, FunctionNode> => {
  const map = new Map<string, FunctionNode>();
  for (const stmt of container.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      map.set(stmt.name.text, stmt);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const cb = unwrapCallbackExpression(decl.initializer);
          if (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) {
            map.set(decl.name.text, cb);
          } else {
            const wrapped = unwrapComponentWrapper(decl.initializer);
            if (wrapped) {
              map.set(decl.name.text, wrapped);
            }
          }
        }
      }
    }
  }
  return map;
};

const findPrimaryComponent = (
  sourceFile: ts.SourceFile
): ComponentCandidate | null => {
  const topLevelFunctions = new Map<string, FunctionNode>();
  const candidates: ComponentCandidate[] = [];
  let defaultExportIdentifier: string | null = null;
  let order = 0;

  for (const stmt of sourceFile.statements) {
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      const expr = unwrapExpression(stmt.expression);
      if (ts.isIdentifier(expr)) {
        defaultExportIdentifier = expr.text;
      } else {
        const fn = unwrapComponentWrapper(expr);
        if (fn) {
          const returnExpr = extractPrimaryReturnJsx(fn, sourceFile);
          if (returnExpr) {
            const fnName =
              ts.isFunctionExpression(fn) && fn.name ? fn.name.text : undefined;
            candidates.push({
              name: fnName,
              fn,
              priority: 4,
              returnExpr,
              spanSize: returnExpr.getEnd() - returnExpr.getStart(sourceFile),
              order: order++,
            });
          }
        } else if (ts.isCallExpression(expr) && expr.arguments.length > 0) {
          const callee = expr.expression;
          const calleeName = ts.isIdentifier(callee)
            ? callee.text
            : ts.isPropertyAccessExpression(callee)
              ? callee.name.text
              : '';
          const firstArg = unwrapExpression(expr.arguments[0]!);
          if (
            (calleeName === 'memo' ||
              calleeName === 'forwardRef' ||
              calleeName === 'observer') &&
            ts.isIdentifier(firstArg)
          ) {
            defaultExportIdentifier = firstArg.text;
          }
        }
      }
      continue;
    }

    if (ts.isFunctionDeclaration(stmt)) {
      const name = stmt.name?.text;
      if (name) {
        topLevelFunctions.set(name, stmt);
      }
      const isExport = hasModifier(stmt, ts.SyntaxKind.ExportKeyword);
      const isDefault = hasModifier(stmt, ts.SyntaxKind.DefaultKeyword);
      const returnExpr = extractPrimaryReturnJsx(stmt, sourceFile);
      if (returnExpr) {
        let priority = 1;
        if (isDefault) {
          priority = 4;
        } else if (isExport && name && PREFERRED_COMPONENT_NAMES.has(name)) {
          priority = 3;
        } else if (isExport && (!name || /^[A-Z]/.test(name))) {
          priority = 2;
        }
        candidates.push({
          name,
          fn: stmt,
          priority,
          returnExpr,
          spanSize: returnExpr.getEnd() - returnExpr.getStart(sourceFile),
          order: order++,
        });
      }
      continue;
    }

    if (ts.isVariableStatement(stmt)) {
      const isExport = hasModifier(stmt, ts.SyntaxKind.ExportKeyword);
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const name = decl.name.text;
        const fn = unwrapComponentWrapper(decl.initializer);
        if (!fn) continue;
        topLevelFunctions.set(name, fn);
        const returnExpr = extractPrimaryReturnJsx(fn, sourceFile);
        if (!returnExpr) continue;
        let priority = 1;
        if (isExport && PREFERRED_COMPONENT_NAMES.has(name)) {
          priority = 3;
        } else if (isExport && /^[A-Z]/.test(name)) {
          priority = 2;
        }
        candidates.push({
          name,
          fn,
          priority,
          returnExpr,
          spanSize: returnExpr.getEnd() - returnExpr.getStart(sourceFile),
          order: order++,
        });
      }
    }
  }

  if (defaultExportIdentifier) {
    const matched = candidates.find((c) => c.name === defaultExportIdentifier);
    if (matched) {
      matched.priority = 4;
    } else {
      const fn = topLevelFunctions.get(defaultExportIdentifier);
      if (fn) {
        const returnExpr = extractPrimaryReturnJsx(fn, sourceFile);
        if (returnExpr) {
          candidates.push({
            name: defaultExportIdentifier,
            fn,
            priority: 4,
            returnExpr,
            spanSize: returnExpr.getEnd() - returnExpr.getStart(sourceFile),
            order: order++,
          });
        }
      }
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.spanSize !== a.spanSize) return b.spanSize - a.spanSize;
    return a.order - b.order;
  });

  return candidates[0] ?? null;
};

const isNoopExpression = (expr: ts.Expression): boolean => {
  const unwrapped = unwrapExpression(expr);

  if (
    unwrapped.kind === ts.SyntaxKind.NullKeyword ||
    unwrapped.kind === ts.SyntaxKind.UndefinedKeyword ||
    unwrapped.kind === ts.SyntaxKind.FalseKeyword ||
    unwrapped.kind === ts.SyntaxKind.TrueKeyword ||
    ts.isStringLiteral(unwrapped) ||
    ts.isNoSubstitutionTemplateLiteral(unwrapped) ||
    ts.isNumericLiteral(unwrapped)
  ) {
    return true;
  }

  if (ts.isIdentifier(unwrapped) && unwrapped.text === 'undefined') {
    return true;
  }

  if (ts.isVoidExpression(unwrapped)) {
    return true;
  }

  if (ts.isCallExpression(unwrapped)) {
    const callee = unwrapExpression(unwrapped.expression);
    if (ts.isPropertyAccessExpression(callee)) {
      const obj = unwrapExpression(callee.expression);
      if (
        ts.isIdentifier(obj) &&
        obj.text === 'console' &&
        CONSOLE_NOOP_METHODS.has(callee.name.text)
      ) {
        return true;
      }
      if (EVENT_NOOP_METHODS.has(callee.name.text)) {
        return true;
      }
    }
  }

  return false;
};

const isNoopStatement = (stmt: ts.Statement): boolean => {
  if (ts.isEmptyStatement(stmt)) {
    return true;
  }
  if (ts.isReturnStatement(stmt)) {
    return !stmt.expression || isNoopExpression(stmt.expression);
  }
  if (ts.isExpressionStatement(stmt)) {
    return isNoopExpression(stmt.expression);
  }
  return false;
};

const isNoopFunction = (fn: FunctionNode): boolean => {
  if (!fn.body) {
    return true;
  }
  if (ts.isBlock(fn.body)) {
    if (fn.body.statements.length === 0) {
      return true;
    }
    return fn.body.statements.every((stmt) => isNoopStatement(stmt));
  }
  return isNoopExpression(fn.body);
};

const evaluateEventHandler = (
  attrName: string,
  initializer: ts.JsxAttributeValue | undefined,
  sourceFile: ts.SourceFile,
  localBindings: ReadonlyMap<string, FunctionNode>,
  fileBindings: ReadonlyMap<string, FunctionNode>
): PirEventInfo => {
  if (!initializer) {
    return { name: attrName, isSuspectedNoop: true, preview: '' };
  }
  if (ts.isStringLiteral(initializer)) {
    const trimmed = initializer.text.trim();
    return {
      name: attrName,
      isSuspectedNoop: isSuspectedNoopInlineHandler(trimmed),
      preview: truncatePreview(trimmed, 80),
    };
  }
  if (!ts.isJsxExpression(initializer) || !initializer.expression) {
    return { name: attrName, isSuspectedNoop: true, preview: '' };
  }

  const rawExpr = initializer.expression;
  const preview = truncatePreview(rawExpr.getText(sourceFile), 80);
  const expr = unwrapCallbackExpression(rawExpr);

  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
    return {
      name: attrName,
      isSuspectedNoop: isNoopFunction(expr),
      preview,
    };
  }

  if (
    expr.kind === ts.SyntaxKind.NullKeyword ||
    expr.kind === ts.SyntaxKind.UndefinedKeyword ||
    (ts.isIdentifier(expr) && expr.text === 'undefined')
  ) {
    return {
      name: attrName,
      isSuspectedNoop: true,
      preview,
    };
  }

  if (ts.isIdentifier(expr)) {
    const resolved =
      localBindings.get(expr.text) ?? fileBindings.get(expr.text);
    if (resolved) {
      return {
        name: attrName,
        isSuspectedNoop: isNoopFunction(resolved),
        preview,
      };
    }
  }

  return {
    name: attrName,
    isSuspectedNoop: false,
    preview,
  };
};

const extractStaticLiteral = (
  expr: ts.Expression
): string | number | boolean | undefined => {
  const unwrapped = unwrapExpression(expr);
  if (
    ts.isStringLiteral(unwrapped) ||
    ts.isNoSubstitutionTemplateLiteral(unwrapped)
  ) {
    return unwrapped.text;
  }
  if (ts.isNumericLiteral(unwrapped)) {
    return Number(unwrapped.text);
  }
  if (
    ts.isPrefixUnaryExpression(unwrapped) &&
    (unwrapped.operator === ts.SyntaxKind.MinusToken ||
      unwrapped.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(unwrapped.operand)
  ) {
    const value = Number(unwrapped.operand.text);
    return unwrapped.operator === ts.SyntaxKind.MinusToken ? -value : value;
  }
  if (unwrapped.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (unwrapped.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  return undefined;
};

const extractStaticStringsFromDynamicClassName = (
  expr: ts.Expression
): string => {
  const parts: string[] = [];
  const unwrapped = unwrapExpression(expr);

  if (ts.isTemplateExpression(unwrapped)) {
    if (unwrapped.head.text.trim()) {
      parts.push(unwrapped.head.text.trim());
    }
    for (const span of unwrapped.templateSpans) {
      const inner = extractStaticStringsFromDynamicClassName(span.expression);
      if (inner) parts.push(inner);
      if (span.literal.text.trim()) {
        parts.push(span.literal.text.trim());
      }
    }
    return normalizeWhitespace(parts.join(' '));
  }

  if (ts.isCallExpression(unwrapped)) {
    const callee = unwrapped.expression;
    const name = ts.isIdentifier(callee) ? callee.text : '';
    if (CLASS_HELPER_NAMES.has(name)) {
      for (const arg of unwrapped.arguments) {
        const lit = extractStaticLiteral(arg);
        if (typeof lit === 'string' && lit.trim()) {
          parts.push(lit.trim());
        }
      }
      return normalizeWhitespace(parts.join(' '));
    }
  }

  if (ts.isArrayLiteralExpression(unwrapped)) {
    for (const elem of unwrapped.elements) {
      const lit = extractStaticLiteral(elem);
      if (typeof lit === 'string' && lit.trim()) {
        parts.push(lit.trim());
      }
    }
    return normalizeWhitespace(parts.join(' '));
  }

  return '';
};

const extractLiteralStyleObject = (
  expr: ts.Expression
): { style: Record<string, string | number>; isPartialDynamic: boolean } => {
  const unwrapped = unwrapExpression(expr);
  const style: Record<string, string | number> = {};
  if (!ts.isObjectLiteralExpression(unwrapped)) {
    return { style, isPartialDynamic: true };
  }

  let isPartialDynamic = false;
  for (const prop of unwrapped.properties) {
    if (!ts.isPropertyAssignment(prop)) {
      isPartialDynamic = true;
      continue;
    }
    let key: string | null = null;
    if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) {
      key = prop.name.text;
    } else if (ts.isNumericLiteral(prop.name)) {
      key = prop.name.text;
    }
    if (!key || isUnsafeObjectKey(key)) {
      isPartialDynamic = true;
      continue;
    }
    const literal = extractStaticLiteral(prop.initializer);
    if (typeof literal === 'string' || typeof literal === 'number') {
      style[key] = literal;
    } else {
      isPartialDynamic = true;
    }
  }

  return { style, isPartialDynamic };
};

const classifyIslandKind = (expr: ts.Expression): PirCodeIslandKind => {
  const unwrapped = unwrapExpression(expr);

  if (ts.isCallExpression(unwrapped)) {
    const callee = unwrapExpression(unwrapped.expression);
    if (
      ts.isPropertyAccessExpression(callee) &&
      (callee.name.text === 'map' || callee.name.text === 'flatMap')
    ) {
      return 'list';
    }
  }

  if (ts.isConditionalExpression(unwrapped)) {
    return 'conditional';
  }

  if (
    ts.isBinaryExpression(unwrapped) &&
    (unwrapped.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      unwrapped.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      unwrapped.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  ) {
    return 'conditional';
  }

  return 'expression';
};

const collectNestedJsxNodes = (
  expr: ts.Expression
): Array<ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment> => {
  const results: Array<
    ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment
  > = [];

  const visit = (node: ts.Node): void => {
    if (isJsxNode(node)) {
      results.push(node);
      return;
    }
    ts.forEachChild(node, visit);
  };

  visit(expr);
  return results;
};

const collectTopLevelSnippetJsx = (
  sourceFile: ts.SourceFile
): Array<ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment> => {
  const results: Array<
    ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment
  > = [];
  const visit = (node: ts.Node): void => {
    if (isJsxNode(node)) {
      results.push(node);
      return;
    }
    ts.forEachChild(node, visit);
  };
  for (const stmt of sourceFile.statements) {
    visit(stmt);
  }
  return results;
};

/**
 * Progressively lifts arbitrary real-world React/TSX source into a lossless
 * PIR node map with exact source spans, Tailwind token breakdown, event no-op
 * detection, and nested code-island template lifting. Never fails closed.
 */
export const liftTsxToPir = (
  source: string,
  sourcePath: string,
  options?: TsxLiftOptions
): TsxLiftResult => {
  const originalSource = options?.originalSource ?? source;
  const offsetDelta = options?.offsetDelta ?? 0;
  const astroMode = options?.astroMode ?? false;
  const unwrapRootFragment = options?.unwrapRootFragment ?? false;

  const sourceFile = ts.createSourceFile(
    sourcePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const lineIndex = new SourceLineIndex(originalSource);
  const spanOfNode = (node: ts.Node): SourceSpan =>
    lineIndex.spanOf(
      node.getStart(sourceFile) - offsetDelta,
      node.getEnd() - offsetDelta
    );
  const nodes: Record<string, PirNode> = {};
  const warnings: string[] = [];
  const rootIds: string[] = [];
  let nextId = 1;

  const allocId = (): string => `pir_${nextId++}`;

  const fileBindings = unwrapRootFragment
    ? new Map<string, FunctionNode>()
    : collectScopeFunctions(sourceFile);
  const primary = unwrapRootFragment ? null : findPrimaryComponent(sourceFile);
  const localBindings =
    primary && primary.fn.body && ts.isBlock(primary.fn.body)
      ? collectScopeFunctions(primary.fn.body)
      : new Map<string, FunctionNode>();

  const liftJsxElementLike = (
    jsxNode: ts.JsxElement | ts.JsxSelfClosingElement,
    parentId: string | null,
    isRoot: boolean
  ): string => {
    const id = allocId();
    const opening = ts.isJsxElement(jsxNode) ? jsxNode.openingElement : jsxNode;
    const tagNameNode = opening.tagName;
    const tagNameText = tagNameNode.getText(sourceFile);
    const isHtmlElement =
      ts.isIdentifier(tagNameNode) && /^[a-z]/.test(tagNameText);
    const span = spanOfNode(jsxNode);

    const props: Record<string, string | number | boolean> = {};
    const dynamicProps: string[] = [];
    const events: PirEventInfo[] = [];
    let className: string | undefined;
    let classNameSpan: SourceSpan | undefined;
    let style: Record<string, string | number> | undefined;

    for (const attr of opening.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attr)) {
        dynamicProps.push(
          `...${truncatePreview(attr.expression.getText(sourceFile), 40)}`
        );
        continue;
      }
      const attrName = attr.name.getText(sourceFile);

      if (
        /^on[A-Z]/.test(attrName) ||
        (astroMode && /^on[a-z]+$/.test(attrName))
      ) {
        events.push(
          evaluateEventHandler(
            attrName,
            attr.initializer,
            sourceFile,
            localBindings,
            fileBindings
          )
        );
        continue;
      }

      if (attrName === 'className' || (astroMode && attrName === 'class')) {
        if (!attr.initializer) {
          continue;
        }
        if (ts.isStringLiteral(attr.initializer)) {
          className = attr.initializer.text;
          classNameSpan = spanOfNode(attr.initializer);
        } else if (
          ts.isJsxExpression(attr.initializer) &&
          attr.initializer.expression
        ) {
          const lit = extractStaticLiteral(attr.initializer.expression);
          if (typeof lit === 'string') {
            className = lit;
            classNameSpan = spanOfNode(attr.initializer);
          } else {
            dynamicProps.push(attrName);
            const staticFallback = extractStaticStringsFromDynamicClassName(
              attr.initializer.expression
            );
            if (staticFallback) {
              className = staticFallback;
            }
          }
        }
        continue;
      }

      if (astroMode && attrName === 'class:list') {
        dynamicProps.push('class:list');
        if (
          className === undefined &&
          attr.initializer &&
          ts.isJsxExpression(attr.initializer) &&
          attr.initializer.expression
        ) {
          const staticFallback = extractStaticStringsFromDynamicClassName(
            attr.initializer.expression
          );
          if (staticFallback) {
            className = staticFallback;
          }
        }
        continue;
      }

      if (attrName === 'style' && isHtmlElement) {
        if (
          astroMode &&
          attr.initializer &&
          ts.isStringLiteral(attr.initializer)
        ) {
          const parsedInline = parseInlineCssStyle(attr.initializer.text);
          if (parsedInline) {
            style = parsedInline;
          }
        } else if (
          attr.initializer &&
          ts.isJsxExpression(attr.initializer) &&
          attr.initializer.expression
        ) {
          const parsedStyle = extractLiteralStyleObject(
            attr.initializer.expression
          );
          if (Object.keys(parsedStyle.style).length > 0) {
            style = parsedStyle.style;
          }
          if (parsedStyle.isPartialDynamic) {
            dynamicProps.push('style');
          }
        } else {
          dynamicProps.push('style');
        }
        continue;
      }

      if (isUnsafeObjectKey(attrName)) {
        continue;
      }

      if (!attr.initializer) {
        props[attrName] = true;
      } else if (ts.isStringLiteral(attr.initializer)) {
        props[attrName] = attr.initializer.text;
      } else if (
        ts.isJsxExpression(attr.initializer) &&
        attr.initializer.expression
      ) {
        const literal = extractStaticLiteral(attr.initializer.expression);
        if (literal !== undefined) {
          props[attrName] = literal;
        } else {
          dynamicProps.push(attrName);
        }
      } else {
        dynamicProps.push(attrName);
      }
    }

    const children: string[] = [];
    const textSegments: Array<{ text: string; span: SourceSpan }> = [];

    if (ts.isJsxElement(jsxNode)) {
      for (const child of jsxNode.children) {
        if (ts.isJsxText(child)) {
          if (child.containsOnlyTriviaWhiteSpaces) {
            continue;
          }
          const range = trimmedRange(
            originalSource,
            child.getStart(sourceFile) - offsetDelta,
            child.getEnd() - offsetDelta
          );
          if (!range) continue;
          const rawText = originalSource.slice(range.start, range.end);
          const cleaned = normalizeWhitespace(decodeBasicEntities(rawText));
          if (cleaned) {
            textSegments.push({
              text: cleaned,
              span: lineIndex.spanOf(range.start, range.end),
            });
          }
          continue;
        }

        if (ts.isJsxExpression(child)) {
          if (!child.expression) {
            continue;
          }
          const staticLiteral = extractStaticLiteral(child.expression);
          if (typeof staticLiteral === 'string') {
            const cleaned = normalizeWhitespace(staticLiteral);
            if (cleaned) {
              textSegments.push({
                text: cleaned,
                span: spanOfNode(child),
              });
            }
            continue;
          }
          const islandId = liftJsxExpressionIsland(child, id);
          children.push(islandId);
          continue;
        }

        if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) {
          children.push(liftJsxElementLike(child, id, false));
          continue;
        }

        if (ts.isJsxFragment(child)) {
          children.push(liftJsxFragment(child, id));
        }
      }
    }

    const combinedText =
      textSegments.length > 0
        ? textSegments.map((segment) => segment.text).join(' ')
        : undefined;
    const singleTextSpan =
      textSegments.length === 1 ? textSegments[0]!.span : undefined;

    if (isHtmlElement) {
      const role = inferSemanticRole({
        kind: 'element',
        tag: tagNameText,
        className,
        props,
        text: combinedText,
        isRoot,
        hasInteractiveHandler: events.length > 0,
      });

      const accessibleName =
        typeof props['aria-label'] === 'string' && props['aria-label'].trim()
          ? props['aria-label'].trim()
          : tagNameText.toLowerCase() === 'img' &&
              typeof props.alt === 'string' &&
              props.alt.trim()
            ? props.alt.trim()
            : undefined;

      const elementNode: PirElementNode = {
        id,
        kind: 'element',
        parentId,
        children,
        span,
        role,
        tag: tagNameText,
        props,
        dynamicProps,
        events,
      };
      if (accessibleName !== undefined) {
        elementNode.accessibleName = accessibleName;
      }
      if (combinedText !== undefined) {
        elementNode.text = combinedText;
      }
      if (singleTextSpan !== undefined) {
        elementNode.textSpan = singleTextSpan;
      }
      if (className !== undefined) {
        elementNode.className = className;
        elementNode.tailwind = parseTailwindClasses(className);
      }
      if (classNameSpan !== undefined) {
        elementNode.classNameSpan = classNameSpan;
      }
      if (style !== undefined) {
        elementNode.style = style;
      }
      nodes[id] = elementNode;
    } else {
      const role = inferSemanticRole({
        kind: 'component',
        componentName: tagNameText,
        className,
        props,
        text: combinedText,
        isRoot,
        hasInteractiveHandler: events.length > 0,
      });

      const componentNode: PirComponentNode = {
        id,
        kind: 'component',
        parentId,
        children,
        span,
        role,
        componentName: tagNameText,
        props,
        dynamicProps,
        events,
      };
      if (className !== undefined) {
        componentNode.className = className;
      }
      if (classNameSpan !== undefined) {
        componentNode.classNameSpan = classNameSpan;
      }
      nodes[id] = componentNode;
    }

    return id;
  };

  const liftJsxFragment = (
    fragment: ts.JsxFragment,
    parentId: string | null
  ): string => {
    const id = allocId();
    const span = spanOfNode(fragment);
    const children: string[] = [];

    for (const child of fragment.children) {
      if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) {
        children.push(liftJsxElementLike(child, id, false));
      } else if (ts.isJsxFragment(child)) {
        children.push(liftJsxFragment(child, id));
      } else if (ts.isJsxExpression(child) && child.expression) {
        const staticLiteral = extractStaticLiteral(child.expression);
        if (typeof staticLiteral === 'string' && !staticLiteral.trim()) {
          continue;
        }
        children.push(liftJsxExpressionIsland(child, id));
      }
    }

    const islandNode: PirCodeIslandNode = {
      id,
      kind: 'code-island',
      parentId,
      children,
      span,
      role: inferSemanticRole({ kind: 'code-island', islandKind: 'fragment' }),
      islandKind: 'fragment',
      expressionPreview: '<>...</>',
    };
    nodes[id] = islandNode;
    return id;
  };

  const liftExpressionNode = (
    expr: ts.Expression,
    spanNode: ts.Node,
    parentId: string | null
  ): string => {
    const id = allocId();
    const span = spanOfNode(spanNode);
    const islandKind = classifyIslandKind(expr);
    const nestedJsx = collectNestedJsxNodes(expr);
    const children: string[] = [];

    for (const jsx of nestedJsx) {
      if (ts.isJsxFragment(jsx)) {
        children.push(liftJsxFragment(jsx, id));
      } else {
        children.push(liftJsxElementLike(jsx, id, false));
      }
    }

    const islandNode: PirCodeIslandNode = {
      id,
      kind: 'code-island',
      parentId,
      children,
      span,
      role: inferSemanticRole({ kind: 'code-island', islandKind }),
      islandKind,
      expressionPreview: truncatePreview(expr.getText(sourceFile), 80),
    };
    nodes[id] = islandNode;
    return id;
  };

  const liftJsxExpressionIsland = (
    jsxExpr: ts.JsxExpression,
    parentId: string | null
  ): string => {
    const expr = jsxExpr.expression!;
    return liftExpressionNode(expr, jsxExpr, parentId);
  };

  const liftRootExpression = (expr: ts.Expression): void => {
    const unwrapped = unwrapExpression(expr);
    if (ts.isJsxElement(unwrapped) || ts.isJsxSelfClosingElement(unwrapped)) {
      rootIds.push(liftJsxElementLike(unwrapped, null, true));
    } else if (ts.isJsxFragment(unwrapped)) {
      rootIds.push(liftJsxFragment(unwrapped, null));
    } else {
      rootIds.push(liftExpressionNode(unwrapped, unwrapped, null));
    }
  };

  if (unwrapRootFragment) {
    const snippetRoots = collectTopLevelSnippetJsx(sourceFile);
    const syntheticFragment = snippetRoots.find((root) =>
      ts.isJsxFragment(root)
    );
    if (syntheticFragment) {
      for (const child of syntheticFragment.children) {
        if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) {
          rootIds.push(liftJsxElementLike(child, null, true));
        } else if (ts.isJsxFragment(child)) {
          rootIds.push(liftJsxFragment(child, null));
        } else if (ts.isJsxExpression(child) && child.expression) {
          const staticLiteral = extractStaticLiteral(child.expression);
          if (typeof staticLiteral === 'string' && !staticLiteral.trim()) {
            continue;
          }
          rootIds.push(liftJsxExpressionIsland(child, null));
        }
      }
    }
    if (rootIds.length === 0) {
      warnings.push('No renderable template elements found in Astro source.');
    }
  } else if (primary) {
    liftRootExpression(primary.returnExpr);
  } else {
    const snippetRoots = collectTopLevelSnippetJsx(sourceFile);
    if (snippetRoots.length === 0) {
      warnings.push('No JSX elements found in TSX source.');
    } else {
      for (const root of snippetRoots) {
        if (ts.isJsxFragment(root)) {
          rootIds.push(liftJsxFragment(root, null));
        } else {
          rootIds.push(liftJsxElementLike(root, null, true));
        }
      }
    }
  }

  return {
    componentName: primary?.name,
    rootIds,
    nodes,
    warnings,
  };
};
