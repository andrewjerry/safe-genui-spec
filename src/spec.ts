/**
 * Declarative view-spec format: a semantic component tree over an allowlisted
 * Component Catalog using a closed `$bind` / `$each` / `$if` JSONata DSL.
 * No executable code, raw HTML, CSS, or event handlers are representable.
 */

export type BindValue = { $bind: string };
export type EachNode = { $each: string; template: SpecNode };
export type IfNode = { $if: string; then: SpecChild; else?: SpecChild };

export type PropValue = unknown | BindValue;

export type SpecNode = {
  component: string;
  props?: Record<string, PropValue>;
  children?: SpecChild[];
};

export type SpecChild = SpecNode | EachNode | IfNode;

/** Top-level envelope for a validated view specification. */
export type ViewSpec = {
  title: string;
  queries?: Record<string, Record<string, unknown>>;
  tree: SpecNode;
};

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isBindValue(v: unknown): v is BindValue {
  return (
    isPlainRecord(v) &&
    Object.hasOwn(v, "$bind") &&
    typeof v.$bind === "string"
  );
}

export function isEachNode(v: unknown): v is EachNode {
  return isPlainRecord(v) && Object.hasOwn(v, "$each");
}

export function isIfNode(v: unknown): v is IfNode {
  return isPlainRecord(v) && Object.hasOwn(v, "$if");
}

export function isSpecNode(v: unknown): v is SpecNode {
  return (
    isPlainRecord(v) &&
    Object.hasOwn(v, "component") &&
    typeof v.component === "string"
  );
}

/**
 * JSON Schema (Draft 2020-12) for the view-spec envelope. Deep tree validation
 * against the component catalog runs in `validateViewSpec`.
 */
export const VIEW_TYPE_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["title", "tree"],
  properties: {
    title: { type: "string", minLength: 1 },
    queries: {
      type: "object",
      additionalProperties: { type: "object" },
    },
    tree: { type: "object" },
  },
  additionalProperties: false,
};
