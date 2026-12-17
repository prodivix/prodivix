export type {
  DomElementSnapshot,
  DomRectBox,
  LiftCodeOptions,
  PirBaseNode,
  PirCodeIslandKind,
  PirCodeIslandNode,
  PirComponentNode,
  PirDocument,
  PirElementNode,
  PirEventInfo,
  PirFramework,
  PirLiftStats,
  PirNode,
  PirSemanticRole,
  PirSourcePatch,
  PirTailwindTokens,
  SerializePirOptions,
  SourceSpan,
} from './types.js';

export { computePirLiftStats, liftCodeToPir } from './lift.js';
export {
  liftTsxToPir,
  type TsxLiftOptions,
  type TsxLiftResult,
} from './liftTsx.js';
export { liftHtmlToPir, type HtmlLiftResult } from './liftHtml.js';
export {
  hasAstroFrontmatter,
  liftAstroToPir,
  maskAstroNonMarkup,
} from './liftAstro.js';
export { parseTailwindClasses } from './tailwind.js';
export { inferSemanticRole, type RoleInferenceInput } from './roles.js';
export { instrumentSourceWithPirIds } from './instrument.js';
export { hydratePirWithDom } from './hydrate.js';
export { applyPirPatchesToSource, applyPirPatchToSource } from './patch.js';
export { serializePirForLlm } from './serialize.js';
