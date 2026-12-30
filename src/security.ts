/**
 * Structural and security limits enforced during both validation and resolution
 * to prevent unbounded recursion, node expansion bombs, and oversized JSONata
 * expressions from untrusted specs.
 */
export type ValidationLimits = {
  maxDepth: number;
  maxNodes: number;
  maxEachItems: number;
  maxExpressionLength: number;
  maxAstNodes: number;
  expressionTimeoutMs: number;
};

export type ResolveLimits = ValidationLimits;

export const DEFAULT_VALIDATION_LIMITS: Readonly<ValidationLimits> = Object.freeze({
  maxDepth: 16,
  maxNodes: 500,
  maxEachItems: 200,
  maxExpressionLength: 1024,
  maxAstNodes: 200,
  expressionTimeoutMs: 250,
});

export const DEFAULT_RESOLVE_LIMITS: Readonly<ResolveLimits> = DEFAULT_VALIDATION_LIMITS;

/**
 * Prop keys rejected in both literal and `$bind` positions to block prototype
 * pollution and raw HTML injection sinks.
 */
export const DANGEROUS_PROP_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "dangerouslySetInnerHTML",
  "innerHTML",
  "outerHTML",
]);

/** Component names reserved internally or inherited from Object.prototype. */
export const RESERVED_COMPONENT_NAMES: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "__error",
  "toString",
  "valueOf",
  "hasOwnProperty",
]);

const URL_PROP_NAMES: ReadonlySet<string> = new Set(["href", "url", "src"]);
const ALLOWED_URL_SCHEMES: ReadonlySet<string> = new Set(["https:", "http:", "mailto:"]);

export function isDangerousPropKey(key: string): boolean {
  return DANGEROUS_PROP_KEYS.has(key);
}

/**
 * True when a prop key conventionally holds a URL or its schema declares a URI
 * format (`uri` or `uri-reference`).
 */
export function isUrlProp(
  key: string,
  propSchema?: Record<string, unknown>,
): boolean {
  if (URL_PROP_NAMES.has(key.toLowerCase())) return true;
  const fmt = propSchema?.format;
  return fmt === "uri" || fmt === "uri-reference";
}

/**
 * Validates that a URL value uses an allowlisted scheme (`https:`, `http:`,
 * `mailto:`) or a single-slash relative path (`/...`). Rejects `javascript:`,
 * `vbscript:`, `data:`, protocol-relative `//`, and control-character obfuscation.
 */
export function isSafeUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  // Strip ASCII control characters and whitespace so obfuscated schemes like
  // "java\tscript:" cannot slip past scheme detection.
  const normalized = value.replace(/[\u0000-\u001F\u007F]+/g, "").trim();
  if (normalized.length === 0) return false;

  if (normalized.startsWith("/")) {
    if (/^\/[/\\]/.test(normalized)) return false;
    try {
      return new URL(normalized, "https://safe.invalid").origin === "https://safe.invalid";
    } catch {
      return false;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return false;
  }
  return ALLOWED_URL_SCHEMES.has(parsed.protocol.toLowerCase());
}

/**
 * Define an own enumerable property without triggering prototype setters.
 */
export function safeAssignProp(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export function resolveLimits(
  overrides?: Partial<ValidationLimits>,
): ValidationLimits {
  return {
    maxDepth: overrides?.maxDepth ?? DEFAULT_VALIDATION_LIMITS.maxDepth,
    maxNodes: overrides?.maxNodes ?? DEFAULT_VALIDATION_LIMITS.maxNodes,
    maxEachItems: overrides?.maxEachItems ?? DEFAULT_VALIDATION_LIMITS.maxEachItems,
    maxExpressionLength:
      overrides?.maxExpressionLength ?? DEFAULT_VALIDATION_LIMITS.maxExpressionLength,
    maxAstNodes: overrides?.maxAstNodes ?? DEFAULT_VALIDATION_LIMITS.maxAstNodes,
    expressionTimeoutMs:
      overrides?.expressionTimeoutMs ?? DEFAULT_VALIDATION_LIMITS.expressionTimeoutMs,
  };
}
