import { RESERVED_COMPONENT_NAMES, isDangerousPropKey } from "./security.js";

/**
 * A single allowlisted component entry: description, prop JSON Schema, and
 * admitted children rule. Props are semantic and enumerated — no classNames,
 * inline styles, raw HTML, or event handlers.
 */
export type CatalogEntry = {
  description: string;
  /** JSON Schema for props. Any declared prop's value may instead be `{"$bind": expr}`. */
  propsSchema: Record<string, unknown>;
  /** Admitted children: `"none"`, `"any"`, or an explicit list of component names. */
  children: "none" | "any" | string[];
};

export type Catalog = Readonly<Record<string, CatalogEntry>>;

/**
 * Build a frozen, own-property-safe component catalog. Rejects reserved or
 * prototype-polluting component names and dangerous prop declarations.
 */
export function createCatalog(entries: Record<string, CatalogEntry>): Catalog {
  const catalog: Record<string, CatalogEntry> = Object.create(null);
  for (const name of Object.keys(entries)) {
    if (RESERVED_COMPONENT_NAMES.has(name)) {
      throw new Error(`Reserved component name is not allowed in catalog: "${name}"`);
    }
    const entry = entries[name];
    if (!entry) continue;
    const props = (entry.propsSchema as { properties?: Record<string, unknown> }).properties;
    if (props && typeof props === "object") {
      for (const propKey of Object.keys(props)) {
        if (isDangerousPropKey(propKey)) {
          throw new Error(
            `Dangerous prop key "${propKey}" is not allowed on catalog component "${name}"`,
          );
        }
      }
    }
    catalog[name] = Object.freeze({ ...entry });
  }
  return Object.freeze(catalog);
}

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
const strOrNum = { type: ["string", "number"] } as const;
const anyArray = { type: "array" } as const;
const gap = { type: "string", enum: ["sm", "md", "lg"] } as const;

function props(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

/** Built-in semantic component catalog safe for LLM-authored view specs. */
export const DEFAULT_CATALOG: Catalog = createCatalog({
  Card: {
    description: "Container with optional title and description header.",
    propsSchema: props({ title: str, description: str }),
    children: "any",
  },
  Stack: {
    description: "Linear vertical or horizontal layout container.",
    propsSchema: props({
      direction: { type: "string", enum: ["vertical", "horizontal"] },
      gap,
      align: { type: "string", enum: ["start", "center", "end", "stretch"] },
      wrap: bool,
    }),
    children: "any",
  },
  Text: {
    description: "Plain text paragraph or label with a semantic tone.",
    propsSchema: props(
      {
        text: strOrNum,
        tone: { type: "string", enum: ["default", "muted", "success", "warning", "danger"] },
        size: { type: "string", enum: ["sm", "md", "lg"] },
      },
      ["text"],
    ),
    children: "none",
  },
  Stat: {
    description: "Single headline metric with label, value, and optional hint or trend.",
    propsSchema: props(
      {
        label: str,
        value: strOrNum,
        hint: str,
        trend: { type: "string", enum: ["up", "down", "flat"] },
      },
      ["label", "value"],
    ),
    children: "none",
  },
  Badge: {
    description: "Inline status pill.",
    propsSchema: props(
      {
        text: strOrNum,
        variant: { type: "string", enum: ["default", "secondary", "destructive", "outline"] },
      },
      ["text"],
    ),
    children: "none",
  },
  Alert: {
    description: "Callout banner for notices or warnings.",
    propsSchema: props(
      {
        title: str,
        description: str,
        variant: { type: "string", enum: ["default", "destructive"] },
      },
      ["title"],
    ),
    children: "none",
  },
  Table: {
    description: "Data table over an array of flat row objects.",
    propsSchema: props(
      {
        columns: {
          type: "array",
          items: props(
            {
              key: str,
              header: str,
              align: { type: "string", enum: ["left", "center", "right"] },
              format: { type: "string", enum: ["text", "number", "currency", "percent"] },
            },
            ["key", "header"],
          ),
        },
        rows: anyArray,
        caption: str,
        emptyMessage: str,
      },
      ["columns", "rows"],
    ),
    children: "none",
  },
  Link: {
    description: "Safe hyperlink allowing only https:, http:, mailto:, or relative / paths.",
    propsSchema: props(
      {
        label: str,
        href: { type: "string", format: "uri-reference" },
      },
      ["label", "href"],
    ),
    children: "none",
  },
  Divider: {
    description: "Horizontal separator between sections.",
    propsSchema: props({}),
    children: "none",
  },
});

/** Deterministic summary of a catalog for tool descriptions or system prompts. */
export function catalogDoc(catalog: Catalog = DEFAULT_CATALOG): string {
  const lines: string[] = [];
  for (const name of Object.keys(catalog)) {
    const entry = catalog[name];
    if (!entry) continue;
    const schema = entry.propsSchema as {
      properties?: Record<string, { enum?: unknown[]; type?: unknown }>;
      required?: string[];
    };
    const propDocs = Object.entries(schema.properties ?? {}).map(([key, p]) => {
      const req = schema.required?.includes(key) ? "" : "?";
      const kind = p.enum
        ? p.enum.join("|")
        : Array.isArray(p.type)
          ? p.type.join("|")
          : String(p.type);
      return `${key}${req}: ${kind}`;
    });
    const childRule =
      entry.children === "none"
        ? ""
        : entry.children === "any"
          ? " — children allowed"
          : ` — children: ${entry.children.join(", ")} only`;
    lines.push(`- ${name}(${propDocs.join(", ")})${childRule}: ${entry.description}`);
  }
  return lines.join("\n");
}
