import jsonata from "jsonata";
import { DEFAULT_CATALOG, type Catalog, type CatalogEntry } from "./catalog.js";
import { compileSchema } from "./schema.js";
import {
  isDangerousPropKey,
  isSafeUrl,
  isUrlProp,
  resolveLimits,
  safeAssignProp,
  type ResolveLimits,
} from "./security.js";
import {
  isBindValue,
  isEachNode,
  isIfNode,
  isSpecNode,
  type SpecChild,
  type SpecNode,
} from "./spec.js";
import { inspectJsonataAst, jsonataMessage } from "./validate.js";

/** A fully resolved, literal component tree ready for rendering. */
export type ResolvedNode = {
  component: string;
  props: Record<string, unknown>;
  children: ResolvedNode[];
  /** Set when this node or its binding failed; rendered as an error chip. */
  error?: string;
};

export type ResolveOptions = {
  catalog?: Catalog;
  limits?: Partial<ResolveLimits>;
};

type Scope = {
  data: Record<string, unknown>;
  bindings: Record<string, unknown>;
};

type ResolveState = {
  catalog: Catalog;
  limits: ResolveLimits;
  nodeCount: number;
};

function errorNode(message: string): ResolvedNode {
  return { component: "__error", props: {}, children: [], error: message };
}

async function evaluate(
  expr: string,
  scope: Scope,
  limits: ResolveLimits,
): Promise<unknown> {
  if (typeof expr !== "string") {
    throw new Error("Expression must be a string");
  }
  if (expr.length > limits.maxExpressionLength) {
    throw new Error(
      `Expression length ${expr.length} exceeds maxExpressionLength (${limits.maxExpressionLength})`,
    );
  }
  const compiled = jsonata(expr);
  const astError = inspectJsonataAst(compiled.ast(), limits);
  if (astError) {
    throw new Error(astError);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`JSONata expression timed out after ${limits.expressionTimeoutMs}ms`));
    }, limits.expressionTimeoutMs);
  });

  try {
    return await Promise.race([compiled.evaluate(scope.data, scope.bindings), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function validateResolvedProps(
  component: string,
  entry: CatalogEntry,
  resolvedProps: Record<string, unknown>,
): string | null {
  const schema = entry.propsSchema as {
    properties?: Record<string, Record<string, unknown>>;
    required?: string[];
  };
  const properties = schema.properties ?? {};

  for (const key of Object.keys(resolvedProps)) {
    if (isDangerousPropKey(key)) {
      return `${component}.${key}: forbidden prop key`;
    }
    const propSchema = Object.hasOwn(properties, key) ? properties[key] : undefined;
    if (isUrlProp(key, propSchema) && !isSafeUrl(resolvedProps[key])) {
      return `${component}.${key}: unsafe URL rejected after resolution`;
    }
  }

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

  const validator = compileSchema({
    ...entry.propsSchema,
    properties: sanitizedProperties,
  });
  if (!validator(resolvedProps)) {
    const first = validator.errors?.[0];
    return `${component} props: ${first?.instancePath || ""} ${first?.message ?? "invalid"}`.trim();
  }
  return null;
}

async function resolveChild(
  child: SpecChild,
  scope: Scope,
  depth: number,
  state: ResolveState,
): Promise<ResolvedNode[]> {
  if (depth > state.limits.maxDepth) {
    return [errorNode(`Tree depth ${depth} exceeds maxDepth (${state.limits.maxDepth})`)];
  }

  state.nodeCount += 1;
  if (state.nodeCount > state.limits.maxNodes) {
    return [errorNode(`Node count exceeds maxNodes (${state.limits.maxNodes})`)];
  }

  if (isEachNode(child)) {
    let items: unknown;
    try {
      items = await evaluate(child.$each, scope, state.limits);
    } catch (err) {
      return [errorNode(`$each "${child.$each}": ${jsonataMessage(err)}`)];
    }
    const list = items == null ? [] : Array.isArray(items) ? items : [items];
    if (list.length > state.limits.maxEachItems) {
      return [
        errorNode(
          `$each item count ${list.length} exceeds maxEachItems (${state.limits.maxEachItems})`,
        ),
      ];
    }
    const results: ResolvedNode[] = [];
    for (let index = 0; index < list.length; index++) {
      if (state.nodeCount >= state.limits.maxNodes) {
        results.push(errorNode(`Node count exceeds maxNodes (${state.limits.maxNodes})`));
        break;
      }
      const expanded = await resolveChild(
        child.template,
        {
          data: scope.data,
          bindings: { ...scope.bindings, item: list[index], index },
        },
        depth + 1,
        state,
      );
      results.push(...expanded);
    }
    return results;
  }

  if (isIfNode(child)) {
    let condition: unknown;
    try {
      condition = await evaluate(child.$if, scope, state.limits);
    } catch (err) {
      return [errorNode(`$if "${child.$if}": ${jsonataMessage(err)}`)];
    }
    if (condition) return resolveChild(child.then, scope, depth + 1, state);
    return child.else ? resolveChild(child.else, scope, depth + 1, state) : [];
  }

  if (!isSpecNode(child)) return [errorNode("Invalid node in spec")];
  return [await resolveNode(child, scope, depth, state)];
}

async function resolveNode(
  node: SpecNode,
  scope: Scope,
  depth: number,
  state: ResolveState,
): Promise<ResolvedNode> {
  if (!Object.hasOwn(state.catalog, node.component)) {
    return errorNode(`Unknown component "${node.component}"`);
  }
  const entry = state.catalog[node.component]!;

  const props: Record<string, unknown> = {};
  for (const key of Object.keys(node.props ?? {})) {
    if (isDangerousPropKey(key)) {
      return errorNode(`${node.component}.${key}: forbidden prop key`);
    }
    const value = (node.props as Record<string, unknown>)[key];
    if (isBindValue(value)) {
      try {
        const evaluated = await evaluate(value.$bind, scope, state.limits);
        safeAssignProp(props, key, evaluated);
      } catch (err) {
        return errorNode(
          `${node.component}.${key} "${value.$bind}": ${jsonataMessage(err)}`,
        );
      }
    } else {
      safeAssignProp(props, key, value);
    }
  }

  // Re-validate after `$bind` evaluation so dynamic values cannot inject
  // unsafe URLs or wrong-typed props into renderers.
  const propError = validateResolvedProps(node.component, entry, props);
  if (propError) {
    return errorNode(propError);
  }

  const children: ResolvedNode[] = [];
  for (const child of node.children ?? []) {
    if (state.nodeCount >= state.limits.maxNodes) {
      children.push(errorNode(`Node count exceeds maxNodes (${state.limits.maxNodes})`));
      break;
    }
    const resolved = await resolveChild(child, scope, depth + 1, state);
    children.push(...resolved);
  }

  return { component: node.component, props, children };
}

/**
 * Resolve a declarative spec tree against caller-supplied data.
 *
 * Enforces structural caps (`maxDepth`, `maxNodes`, `maxEachItems`,
 * `maxExpressionLength`), rejects dangerous prop keys, and re-validates
 * resolved props against the catalog schema and URL allowlist. Any failing
 * node fails closed as an `__error` node.
 */
export async function resolveTree(
  tree: SpecNode,
  data: Record<string, unknown>,
  options: ResolveOptions = {},
): Promise<ResolvedNode> {
  const state: ResolveState = {
    catalog: options.catalog ?? DEFAULT_CATALOG,
    limits: resolveLimits(options.limits),
    nodeCount: 1,
  };
  return resolveNode(tree, { data, bindings: {} }, 0, state);
}
