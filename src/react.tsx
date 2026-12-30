import * as React from "react";
import type { ResolvedNode } from "./resolve.js";
import { isSafeUrl } from "./security.js";

export type ComponentRenderer = React.ComponentType<{
  props: Record<string, unknown>;
  children?: React.ReactNode;
}>;

export type ComponentRegistry = Readonly<Record<string, ComponentRenderer>>;

function formatCellValue(value: unknown, format?: string): string {
  if (value == null) return "";
  if (typeof value === "number") {
    if (format === "currency") {
      return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
    }
    if (format === "percent") {
      return `${(value * 100).toFixed(1)}%`;
    }
    if (format === "number") {
      return new Intl.NumberFormat("en-US").format(value);
    }
  }
  return String(value);
}

/**
 * Create a frozen, own-property-safe component registry for `SafeViewRenderer`.
 */
export function createDefaultRegistry(
  overrides: Record<string, ComponentRenderer> = {},
): ComponentRegistry {
  const base: Record<string, ComponentRenderer> = Object.create(null);

  base.Card = ({ props, children }) => (
    <section data-genui-component="Card">
      {typeof props.title === "string" && <h3>{props.title}</h3>}
      {typeof props.description === "string" && <p>{props.description}</p>}
      {children}
    </section>
  );

  base.Stack = ({ props, children }) => (
    <div
      data-genui-component="Stack"
      data-direction={typeof props.direction === "string" ? props.direction : "vertical"}
      data-gap={typeof props.gap === "string" ? props.gap : "md"}
    >
      {children}
    </div>
  );

  base.Text = ({ props }) => (
    <p
      data-genui-component="Text"
      data-tone={typeof props.tone === "string" ? props.tone : "default"}
      data-size={typeof props.size === "string" ? props.size : "md"}
    >
      {props.text != null ? String(props.text) : ""}
    </p>
  );

  base.Stat = ({ props }) => (
    <div
      data-genui-component="Stat"
      data-trend={typeof props.trend === "string" ? props.trend : undefined}
    >
      <span data-genui-slot="label">{String(props.label ?? "")}</span>
      <strong data-genui-slot="value">{String(props.value ?? "")}</strong>
      {typeof props.hint === "string" && <small data-genui-slot="hint">{props.hint}</small>}
    </div>
  );

  base.Badge = ({ props }) => (
    <span
      data-genui-component="Badge"
      data-variant={typeof props.variant === "string" ? props.variant : "default"}
    >
      {props.text != null ? String(props.text) : ""}
    </span>
  );

  base.Alert = ({ props }) => (
    <div
      role="alert"
      data-genui-component="Alert"
      data-variant={typeof props.variant === "string" ? props.variant : "default"}
    >
      <strong>{String(props.title ?? "")}</strong>
      {typeof props.description === "string" && <p>{props.description}</p>}
    </div>
  );

  base.Table = ({ props }) => {
    const columns = Array.isArray(props.columns)
      ? (props.columns as Array<{ key: string; header: string; align?: string; format?: string }>)
      : [];
    const rows = Array.isArray(props.rows)
      ? (props.rows as Array<Record<string, unknown>>)
      : [];
    return (
      <table data-genui-component="Table">
        {typeof props.caption === "string" && <caption>{props.caption}</caption>}
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} data-align={col.align}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={Math.max(columns.length, 1)}>
                {typeof props.emptyMessage === "string" ? props.emptyMessage : "No rows"}
              </td>
            </tr>
          ) : (
            rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {columns.map((col) => {
                  const val =
                    row && typeof row === "object" && Object.hasOwn(row, col.key)
                      ? row[col.key]
                      : undefined;
                  return (
                    <td key={col.key} data-align={col.align}>
                      {formatCellValue(val, col.format)}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    );
  };

  base.Link = ({ props }) => {
    const label = typeof props.label === "string" ? props.label : "";
    const href = props.href;
    // Defense-in-depth: re-verify URL scheme at render time even if callers
    // construct ResolvedNode objects directly.
    if (!isSafeUrl(href)) {
      return (
        <span data-genui-component="Link" data-blocked="unsafe-url">
          {label}
        </span>
      );
    }
    return (
      <a
        data-genui-component="Link"
        href={href as string}
        rel="noopener noreferrer"
      >
        {label}
      </a>
    );
  };

  base.Divider = () => <hr data-genui-component="Divider" />;

  for (const name of Object.keys(overrides)) {
    const renderer = overrides[name];
    if (renderer) base[name] = renderer;
  }

  return Object.freeze(base);
}

/** Default headless semantic component registry matching `DEFAULT_CATALOG`. */
export const DEFAULT_REGISTRY: ComponentRegistry = createDefaultRegistry();

function RenderNode({
  node,
  registry,
}: {
  node: ResolvedNode;
  registry: ComponentRegistry;
}) {
  if (node.error !== undefined) {
    return (
      <div role="alert" data-genui-error="true">
        <strong>View error:</strong> {node.error}
      </div>
    );
  }
  if (!Object.hasOwn(registry, node.component)) {
    return (
      <div role="alert" data-genui-error="true">
        <strong>Unknown component:</strong> {node.component}
      </div>
    );
  }
  const Component = registry[node.component]!;
  return (
    <Component props={node.props}>
      {node.children.length > 0
        ? node.children.map((child, index) => (
            <RenderNode key={index} node={child} registry={registry} />
          ))
        : undefined}
    </Component>
  );
}

class ViewErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error?: Error }
> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div role="alert" data-genui-error="true">
          <strong>View failed to render:</strong> {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}

export type SafeViewRendererProps = {
  node: ResolvedNode;
  registry?: ComponentRegistry;
};

/**
 * Headless React renderer for resolved `safe-genui-spec` trees.
 * Renders plain React elements with zero raw HTML sinks, wraps output in an
 * error boundary, and displays inline alert chips for failed/unknown nodes.
 */
export function SafeViewRenderer({
  node,
  registry = DEFAULT_REGISTRY,
}: SafeViewRendererProps) {
  return (
    <ViewErrorBoundary>
      <RenderNode node={node} registry={registry} />
    </ViewErrorBoundary>
  );
}
