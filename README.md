# safe-genui-spec

[![CI](https://github.com/andrewjerry/safe-genui-spec/actions/workflows/ci.yml/badge.svg)](https://github.com/andrewjerry/safe-genui-spec/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/andrewjerry/safe-genui-spec)](https://github.com/andrewjerry/safe-genui-spec/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](package.json)

Schema- and JSONata-constrained generative UI sandbox that validates and resolves declarative component specs without allowing raw HTML, inline CSS, event handlers, or unsafe URLs from LLM outputs.

## Quickstart

```sh
npm install safe-genui-spec
```

```js
import { validateViewSpec, resolveTree } from "safe-genui-spec";

const spec = {
  title: "Service Health",
  tree: {
    component: "Card",
    props: { title: "Service Health" },
    children: [
      { component: "Stat", props: { label: "Services", value: { $bind: "$count(services)" } } },
    ],
  },
};

const issues = validateViewSpec(spec); // [] when valid
const resolved = await resolveTree(spec.tree, { services: [{ name: "api.example.com" }, { name: "worker.example.com" }] });
console.log(issues.length, resolved.children[0].props.value);
```

Run the bundled quickstart (`npm run quickstart`):

```text
Valid spec resolved children: 3
Stat value: 2
First service badge: healthy
Second service badge: degraded
Adversarial component rejected: component
Prototype prop rejected: forbiddenProp
Dynamic unsafe URL resolved to: __error - Link.href: unsafe URL rejected after resolution
```

For React rendering, import `SafeViewRenderer` and `DEFAULT_REGISTRY` from `safe-genui-spec/react` (`react >=18` optional peer dependency).

## Scope & Non-Goals

**Does:**
- Validate declarative JSON view specs against an allowlisted component catalog using Ajv Draft 2020-12, rejecting unknown components, disallowed nesting, dangerous prop keys, and unsafe URLs.
- Evaluate closed `$bind`, `$each`, and `$if` JSONata bindings against caller-supplied data with configurable depth, node-count, iteration, and expression-length caps, re-validating resolved props.
- Provide a built-in semantic component catalog and a headless React renderer (`safe-genui-spec/react`) with no raw HTML sinks, inline error chips for failed nodes, and an error boundary.

**Does not:**
- Execute arbitrary JavaScript, render raw HTML, inject CSS or class names, or bind DOM event handlers from model output.
- Fetch data, manage application state, execute database queries, or ship styled design-system or charting components.
- Enforce a hard wall-clock CPU sandbox for adversarial JSONata expressions beyond structural limits and expression-length caps; bound untrusted evaluation at the host or worker layer if required.

## Design Notes

- **Own-property and prototype safety:** Catalog lookups, `$bind` prop validation, and React registry lookups use `Object.hasOwn`. Dangerous keys (`__proto__`, `constructor`, `prototype`, `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`) are rejected in both literal and `$bind` positions, and resolved props are assigned via `Object.defineProperty`.
- **Two-stage URL and schema validation:** `isSafeUrl` strips ASCII control characters before checking schemes, allowing only `https:`, `http:`, `mailto:`, and single-slash relative `/` paths. `resolveTree` re-validates resolved props after JSONata evaluation so dynamic bindings cannot inject `javascript:` URLs or invalid prop types, and `SafeViewRenderer` re-checks `Link.href` as defense in depth.
- **Bounded failure modes:** Default limits (`maxDepth: 16`, `maxNodes: 500`, `maxEachItems: 200`, `maxExpressionLength: 1024`) are enforced during both validation and resolution, failing closed with structured `ValidationIssue` entries or `__error` nodes.

## Status

Active v0.x — APIs may shift before v1.0.

## License

Licensed under the [Apache License 2.0](LICENSE).
