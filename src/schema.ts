import { Ajv2020 } from "ajv/dist/2020.js";
import type { ValidateFunction } from "ajv";
import _addFormats from "ajv-formats";

/** A single validation failure formatted from an Ajv ErrorObject or DSL check. */
export type ValidationIssue = {
  /** JSON Pointer into the offending data, e.g. "/tree/children/0/props/href". */
  path: string;
  message: string;
  keyword: string;
  params: Record<string, unknown>;
};

/** Thrown when a catalog JSON Schema itself fails to compile. */
export class InvalidSchemaError extends Error {
  constructor(public readonly detail: string) {
    super(`JSON Schema is invalid: ${detail}`);
    this.name = "InvalidSchemaError";
  }
}

// Draft 2020-12 with `strict: false` tolerates unknown annotation keywords in
// custom catalog schemas while keeping data validation strict.
const ajv = new Ajv2020({ strict: false, allErrors: true });
const addFormats = _addFormats as unknown as (instance: typeof ajv) => void;
addFormats(ajv);

const compiledCache = new WeakMap<object, ValidateFunction>();

/** Compile a JSON Schema (Draft 2020-12), dropping any conflicting `$schema` tag. */
export function compileSchema(
  jsonSchema: Record<string, unknown>,
): ValidateFunction {
  const cached = compiledCache.get(jsonSchema);
  if (cached) return cached;

  const { $schema: _ignored, ...schema } = jsonSchema;
  try {
    const fn = ajv.compile(schema);
    compiledCache.set(jsonSchema, fn);
    return fn;
  } catch (err) {
    throw new InvalidSchemaError(err instanceof Error ? err.message : String(err));
  }
}
