# safe-genui-spec

[![CI](https://github.com/andrewjerry/safe-genui-spec/actions/workflows/ci.yml/badge.svg)](https://github.com/andrewjerry/safe-genui-spec/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/safe-genui-spec)](https://www.npmjs.com/package/safe-genui-spec)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-339933.svg)](package.json)

Schema- and JSONata-constrained generative UI sandbox. It validates and resolves declarative component specs from LLM output without allowing raw HTML, inline CSS, event handlers, or unsafe URLs.

Try it in the browser with the [interactive "Try to XSS Me" sandbox](https://andrewjerry.github.io/safe-genui-spec/), which runs validation and JSONata resolution inside a Web Worker with a 500ms termination watchdog.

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

From a repo checkout, run the bundled quickstart (`npm run quickstart`):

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

## Scope

What it handles:
- Validates declarative JSON view specs against an allowlisted component catalog using Ajv Draft 2020-12, rejecting unknown components, disallowed nesting, dangerous prop keys, and unsafe URLs.
- Evaluates `$bind`, `$each`, and `$if` JSONata bindings against caller-supplied data with AST checks, timeouts, and structural caps (`maxDepth`, `maxNodes`, `maxEachItems`, `maxExpressionLength`, `maxAstNodes`, `expressionTimeoutMs`), then re-validates resolved props.
- Ships a built-in semantic component catalog and a headless React renderer (`safe-genui-spec/react`) with inline error chips for failed nodes and an error boundary.

Out of scope:
- Executing arbitrary JavaScript, rendering raw HTML, injecting CSS or class names, or binding DOM event handlers from model output.
- Data fetching, application state, database queries, or styled design-system and charting components.
- Hard process/OS-level CPU isolation for untrusted expressions. Run hostile workloads in a worker or isolate if you need hard preemption beyond `Promise.race` timeouts.

## Design Notes

```mermaid
flowchart LR
  LLM["LLM JSON Spec"] --> Val["validateViewSpec (Ajv + JSONata AST guard)"]
  Val --> Res["resolveTree (bounded JSONata + timeout)"]
  Res --> Recheck["Post-resolution schema + isSafeUrl check"]
  Recheck --> Render["SafeViewRenderer (allowlisted React components)"]
```

- **Own-property and prototype safety:** Catalog lookups, `$bind` prop validation, and React registry lookups use `Object.hasOwn`. Dangerous keys (`__proto__`, `constructor`, `prototype`, `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`) are rejected in both literal and `$bind` positions, and resolved props are assigned via `Object.defineProperty`.
- **Two-stage URL and schema validation:** `isSafeUrl` strips ASCII control characters before checking schemes, allowing only `https:`, `http:`, `mailto:`, and single-slash relative `/` paths (rejecting `//` and `/\` bypasses and confirming relative URLs stay on the same origin). `resolveTree` re-validates resolved props after JSONata evaluation, and `SafeViewRenderer` re-checks `Link.href` as defense in depth.
- **JSONata AST hardening:** Both `validateViewSpec` and `resolveTree` reject `$eval` references/calls, `lambda` function definitions, dynamic or oversized `..` ranges, and ASTs exceeding `maxAstNodes` (`200` by default). Evaluation is wrapped with a configurable `expressionTimeoutMs` (`250ms` by default).

## Status

Pre-1.0 (`v0.x`). APIs may change before `v1.0`.

## License

Licensed under the [Apache License 2.0](LICENSE).
