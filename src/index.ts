export {
  DEFAULT_CATALOG,
  createCatalog,
  catalogDoc,
  type Catalog,
  type CatalogEntry,
} from "./catalog.js";

export {
  compileSchema,
  InvalidSchemaError,
  type ValidationIssue,
} from "./schema.js";

export {
  DANGEROUS_PROP_KEYS,
  RESERVED_COMPONENT_NAMES,
  DEFAULT_VALIDATION_LIMITS,
  DEFAULT_RESOLVE_LIMITS,
  isDangerousPropKey,
  isSafeUrl,
  type ValidationLimits,
  type ResolveLimits,
} from "./security.js";

export {
  VIEW_TYPE_SCHEMA,
  isBindValue,
  isEachNode,
  isIfNode,
  isSpecNode,
  type BindValue,
  type EachNode,
  type IfNode,
  type PropValue,
  type SpecNode,
  type SpecChild,
  type ViewSpec,
} from "./spec.js";

export {
  validateViewSpec,
  jsonataMessage,
  type ValidateOptions,
} from "./validate.js";

export {
  resolveTree,
  type ResolvedNode,
  type ResolveOptions,
} from "./resolve.js";
