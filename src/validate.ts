import jsonata from "jsonata";
import { DEFAULT_CATALOG, type Catalog } from "./catalog.js";
import { compileSchema, type ValidationIssue } from "./schema.js";
import {
  isDangerousPropKey,
  isSafeUrl,
  isUrlProp,
  resolveLimits,
  safeAssignProp,
  type ValidationLimits,
} from "./security.js";
import {
  VIEW_TYPE_SCHEMA,
  isBindValue,
  isEachNode,
  isIfNode,
  isSpecNode,
  type SpecChild,
} from "./spec.js";

export type ValidateOptions = {
  catalog?: Catalog;
  limits?: Partial<ValidationLimits>;
};

type WalkState = {
  catalog: Catalog;
  limits: ValidationLimits;
  nodeCount: number;
};

/** JSONata throws plain objects ({ code, position, message }), not Error instances. */
export function jsonataMessage(err: unknown): string {
  const message = (err as { message?: string })?.message;
  return typeof message === "string" ? message : String(err);
}

function extractStaticNumber(node: unknown): number | null {
  if (!node || typeof node !== "object") return null;
  const n = node as Record<string, unknown>;
  if (n.type === "number" && typeof n.value === "number" && Number.isFinite(n.value)) {
    return n.value;
  }
  if (n.type === "unary" && n.value === "-") {
    const inner = extractStaticNumber(n.expression);
    return inner !== null ? -inner : null;
  }
  return null;
}

/**
 * Statically inspect a compiled JSONata AST to reject dangerous or unbounded constructs:
 * - `$eval` calls or references
 * - `lambda` / function definitions (prevents recursive CPU DoS)
 * - numeric range (`..`) expressions with dynamic bounds or exceeding `maxEachItems`
 * - AST node counts exceeding `maxAstNodes`
 *
 * Returns an error message string if rejected, or null if safe.
 */
export function inspectJsonataAst(ast: unknown, limits: ValidationLimits): string | null {
  let nodeCount = 0;

  const visit = (node: unknown): string | null => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const err = visit(item);
        if (err) return err;
      }
      return null;
    }

    nodeCount += 1;
    if (nodeCount > limits.maxAstNodes) {
      return `JSONata AST node count exceeds maxAstNodes (${limits.maxAstNodes})`;
    }

    const n = node as Record<string, unknown>;

    if (n.type === "lambda") {
      return "JSONata lambda/function definitions are forbidden";
    }

    if (n.type === "variable" && n.value === "eval") {
      return "JSONata $eval is forbidden";
    }

    if (n.type === "function") {
      const proc = n.procedure as Record<string, unknown> | undefined;
      if (proc && proc.type === "variable" && proc.value === "eval") {
        return "JSONata $eval calls are forbidden";
      }
    }

    if (n.type === "binary" && n.value === "..") {
      const start = extractStaticNumber(n.lhs);
      const end = extractStaticNumber(n.rhs);
      if (start === null || end === null) {
        return "JSONata range operator (..) with dynamic bounds is forbidden";
      }
      const size = Math.abs(end - start) + 1;
      if (size > limits.maxEachItems) {
        return `JSONata range size ${size} exceeds maxEachItems (${limits.maxEachItems})`;
      }
    }

    for (const value of Object.values(n)) {
      if (value && typeof value === "object") {
        const err = visit(value);
        if (err) return err;
      }
    }

    return null;
  };

  return visit(ast);
}

/**
 * Validate a view-spec envelope and recursively validate its component tree
 * against the allowlisted catalog and security limits.
 *
 * Returns an empty array when valid; otherwise structured `ValidationIssue`
 * entries suitable for feeding back into an LLM self-correction loop.
 */
export function validateViewSpec(
  data: unknown,
  options: ValidateOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const catalog = options.catalog ?? DEFAULT_CATALOG;
  const limits = resolveLimits(options.limits);

  const envelope = compileSchema(VIEW_TYPE_SCHEMA);
  if (!envelope(data)) {
    for (const e of envelope.errors ?? []) {
      issues.push({
        path: e.instancePath,
        message: e.message ?? "is invalid",
        keyword: e.keyword,
        params: e.params as Record<string, unknown>,
      });
    }
    return issues;
  }

  const { tree } = data as { tree: SpecChild };
  const state: WalkState = { catalog, limits, nodeCount: 0 };
  validateChild(tree, "/tree", null, 0, state, issues);
  return issues;
}

function checkExpression(
  expr: unknown,
  path: string,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): void {
  if (typeof expr !== "string") {
    issues.push({
      path,
      message: "Expression must be a string",
      keyword: "type",
      params: { type: "string" },
    });
    return;
  }
  if (expr.length > limits.maxExpressionLength) {
    issues.push({
      path,
      message: `Expression length ${expr.length} exceeds maxExpressionLength (${limits.maxExpressionLength})`,
      keyword: "maxExpressionLength",
      params: { length: expr.length, limit: limits.maxExpressionLength },
    });
    return;
  }
  try {
    const compiled = jsonata(expr);
    const astError = inspectJsonataAst(compiled.ast(), limits);
    if (astError) {
      issues.push({
        path,
        message: astError,
        keyword: "unsafeExpression",
        params: { expression: expr },
      });
    }
  } catch (err) {
    issues.push({
      path,
      message: `JSONata syntax error: ${jsonataMessage(err)}`,
      keyword: "jsonata",
      params: { expression: expr },
    });
  }
}

function validateChild(
  child: unknown,
  path: string,
  allowedComponents: string[] | null,
  depth: number,
  state: WalkState,
  issues: ValidationIssue[],
): void {
  if (depth > state.limits.maxDepth) {
    issues.push({
      path,
      message: `Tree depth ${depth} exceeds maxDepth (${state.limits.maxDepth})`,
      keyword: "maxDepth",
      params: { depth, limit: state.limits.maxDepth },
    });
    return;
  }

  state.nodeCount += 1;
  if (state.nodeCount > state.limits.maxNodes) {
    issues.push({
      path,
      message: `Node count exceeds maxNodes (${state.limits.maxNodes})`,
      keyword: "maxNodes",
      params: { count: state.nodeCount, limit: state.limits.maxNodes },
    });
    return;
  }

  if (isEachNode(child)) {
    checkExpression(child.$each, `${path}/$each`, state.limits, issues);
    if (!child.template || !isSpecNode(child.template)) {
      issues.push({
        path: `${path}/template`,
        message: "$each requires a `template` component node",
        keyword: "each",
        params: {},
      });
    } else {
      validateChild(child.template, `${path}/template`, allowedComponents, depth + 1, state, issues);
    }
    return;
  }

  if (isIfNode(child)) {
    checkExpression(child.$if, `${path}/$if`, state.limits, issues);
    if (!child.then) {
      issues.push({
        path: `${path}/then`,
        message: "$if requires a `then` node",
        keyword: "if",
        params: {},
      });
    } else {
      validateChild(child.then, `${path}/then`, allowedComponents, depth + 1, state, issues);
    }
    if (child.else !== undefined) {
      validateChild(child.else, `${path}/else`, allowedComponents, depth + 1, state, issues);
    }
    return;
  }

  if (!isSpecNode(child)) {
    issues.push({
      path,
      message: "Expected a component node ({component, props?, children?}), $each, or $if",
      keyword: "node",
      params: {},
    });
    return;
  }

  // Own-property check prevents Object.prototype keys ("constructor",
  // "toString", "__proto__") from matching as valid components.
  if (!Object.hasOwn(state.catalog, child.component)) {
    issues.push({
      path: `${path}/component`,
      message: `Unknown component "${child.component}". Available: ${Object.keys(state.catalog).join(", ")}`,
      keyword: "component",
      params: { component: child.component },
    });
    return;
  }
  const entry = state.catalog[child.component]!;

  if (allowedComponents && !allowedComponents.includes(child.component)) {
    issues.push({
      path,
      message: `Only ${allowedComponents.join(", ")} allowed here, got "${child.component}"`,
      keyword: "children",
      params: {},
    });
  }

  const rawProps = child.props;
  if (rawProps !== undefined && (typeof rawProps !== "object" || rawProps === null || Array.isArray(rawProps))) {
    issues.push({
      path: `${path}/props`,
      message: `${child.component} props must be an object`,
      keyword: "type",
      params: { type: "object" },
    });
    return;
  }

  const schema = entry.propsSchema as {
    properties?: Record<string, Record<string, unknown>>;
    required?: string[];
  };
  const properties = schema.properties ?? {};

  const literalProps: Record<string, unknown> = Object.create(null);
  const literalPropsForAjv: Record<string, unknown> = {};
  const boundKeys = new Set<string>();

  for (const key of Object.keys(rawProps ?? {})) {
    if (isDangerousPropKey(key)) {
      issues.push({
        path: `${path}/props/${key}`,
        message: `Forbidden prop key "${key}"`,
        keyword: "forbiddenProp",
        params: { prop: key },
      });
      continue;
    }

    const value = (rawProps as Record<string, unknown>)[key];
    if (isBindValue(value)) {
      boundKeys.add(key);
      checkExpression(value.$bind, `${path}/props/${key}/$bind`, state.limits, issues);
      if (!Object.hasOwn(properties, key)) {
        issues.push({
          path: `${path}/props/${key}`,
          message: `"${key}" is not a prop of ${child.component}`,
          keyword: "additionalProperties",
          params: { additionalProperty: key },
        });
      }
    } else {
      safeAssignProp(literalProps, key, value);
      safeAssignProp(literalPropsForAjv, key, value);
      const propSchema = Object.hasOwn(properties, key) ? properties[key] : undefined;
      if (isUrlProp(key, propSchema) && !isSafeUrl(value)) {
        issues.push({
          path: `${path}/props/${key}`,
          message: `${child.component}.${key} must be a safe URL (https:, http:, mailto:, or relative /)`,
          keyword: "safeUrl",
          params: { prop: key },
        });
      }
    }
  }

  // Strip Ajv's `uri` / `uri-reference` format on URL props during literal
  // checking because `isSafeUrl` already enforces scheme safety AND permits
  // relative `/path` values that strict RFC 3986 `uri` rejects.
  const sanitizedProperties: Record<string, unknown> = {};
  for (const propKey of Object.keys(properties)) {
    const propDef = properties[propKey]!;
    if (isUrlProp(propKey, propDef) && propDef.format) {
      const { format: _fmt, ...rest } = propDef;
      sanitizedProperties[propKey] = rest;
    } else {
      sanitizedProperties[propKey] = propDef;
    }
  }

  const literalSchema: Record<string, unknown> = {
    ...entry.propsSchema,
    properties: sanitizedProperties,
    required: (schema.required ?? []).filter((k) => !boundKeys.has(k)),
  };

  const validateProps = compileSchema(literalSchema);
  if (!validateProps(literalPropsForAjv)) {
    for (const e of validateProps.errors ?? []) {
      const propName = e.params && typeof (e.params as { additionalProperty?: unknown }).additionalProperty === "string"
        ? (e.params as { additionalProperty: string }).additionalProperty
        : undefined;
      if (e.keyword === "additionalProperties" && propName && isDangerousPropKey(propName)) {
        continue;
      }
      issues.push({
        path: `${path}/props${e.instancePath}`,
        message: `${child.component} props: ${e.message ?? "invalid"}`,
        keyword: e.keyword,
        params: e.params as Record<string, unknown>,
      });
    }
  }

  const children = child.children ?? [];
  if (!Array.isArray(children)) {
    issues.push({
      path: `${path}/children`,
      message: `${child.component} children must be an array`,
      keyword: "type",
      params: { type: "array" },
    });
    return;
  }

  if (children.length > 0 && entry.children === "none") {
    issues.push({
      path: `${path}/children`,
      message: `${child.component} does not accept children`,
      keyword: "children",
      params: {},
    });
    return;
  }

  const allowed = Array.isArray(entry.children) ? entry.children : null;
  for (let i = 0; i < children.length; i++) {
    validateChild(children[i], `${path}/children/${i}`, allowed, depth + 1, state, issues);
  }
}
