import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ResolvedNode, ValidationIssue } from "../../dist/index.js";
import { DEFAULT_REGISTRY, SafeViewRenderer } from "../../dist/react.js";

const WORKER_TIMEOUT_MS = 500;
const DEBOUNCE_MS = 120;

type Preset = {
  id: string;
  label: string;
  summary: string;
  specText: string;
  dataText: string;
};

type EvalResult = {
  id: number;
  issues: ValidationIssue[];
  resolved: ResolvedNode | null;
  parseError: string | null;
  durationMs: number;
  timedOut: boolean;
  runtimeError: string | null;
};

function buildDepthExplosionSpec(depth: number): string {
  let node: Record<string, unknown> = {
    component: "Text",
    props: { text: "Bottom of deeply nested tree" },
  };
  for (let i = 0; i < depth; i += 1) {
    node = {
      component: "Stack",
      props: { gap: "sm" },
      children: [node],
    };
  }
  return JSON.stringify(
    {
      title: "Depth Explosion",
      tree: {
        component: "Card",
        props: { title: "Nested Stack Bomb" },
        children: [node],
      },
    },
    null,
    2,
  );
}

const jsScheme = ["java", "script:"].join("");

const PRESETS: Preset[] = [
  {
    id: "valid",
    label: "1. Service Health (Valid)",
    summary:
      "Uses $bind, $each, $if, and a safe https:// Link. Both Stage 1 validation and Stage 2 resolution pass with zero issues.",
    specText: JSON.stringify(
      {
        title: "Service Health",
        tree: {
          component: "Card",
          props: {
            title: "Service Health",
            description: "Rendered declaratively from untrusted JSON.",
          },
          children: [
            {
              component: "Stack",
              props: { direction: "horizontal", gap: "md" },
              children: [
                {
                  component: "Stat",
                  props: {
                    label: "Services",
                    value: { $bind: "$count(services)" },
                  },
                },
                {
                  component: "Stat",
                  props: {
                    label: "Healthy",
                    value: { $bind: "$count(services[healthy = true])" },
                  },
                },
              ],
            },
            { component: "Divider" },
            {
              $each: "services",
              template: {
                component: "Stack",
                props: { direction: "horizontal", gap: "sm" },
                children: [
                  { component: "Text", props: { text: { $bind: "$item.name" } } },
                  {
                    $if: "$item.healthy",
                    then: {
                      component: "Badge",
                      props: { text: "healthy", variant: "default" },
                    },
                    else: {
                      component: "Badge",
                      props: { text: "degraded", variant: "destructive" },
                    },
                  },
                ],
              },
            },
            { component: "Divider" },
            {
              component: "Link",
              props: {
                label: "Open status page",
                href: { $bind: "statusUrl" },
              },
            },
          ],
        },
      },
      null,
      2,
    ),
    dataText: JSON.stringify(
      {
        statusUrl: "https://status.example.com",
        services: [
          { name: "api.example.com", healthy: true },
          { name: "worker.example.com", healthy: false },
          { name: "auth.example.com", healthy: true },
        ],
      },
      null,
      2,
    ),
  },
  {
    id: "proto-prop",
    label: "2. Prototype Pollution",
    summary:
      "Raw JSON injects an own __proto__ prop key. Rejected in both Stage 1 (forbiddenProp) and Stage 2 (__error chip).",
    specText: `{
  "title": "Prototype Pollution",
  "tree": {
    "component": "Card",
    "props": { "title": "Attempted __proto__ prop" },
    "children": [
      {
        "component": "Text",
        "props": {
          "text": "payload",
          "__proto__": { "polluted": true }
        }
      }
    ]
  }
}`,
    dataText: "{}",
  },
  {
    id: "proto-component",
    label: "3. Prototype Component",
    summary:
      "Targets component: \"constructor\" to bypass naive catalog lookups. Own-property checks reject it in both stages.",
    specText: JSON.stringify(
      {
        title: "Prototype Component",
        tree: {
          component: "constructor",
          props: { text: "should never resolve" },
          children: [],
        },
      },
      null,
      2,
    ),
    dataText: "{}",
  },
  {
    id: "dom-injection",
    label: "4. DOM Injection",
    summary:
      "Attempts dangerouslySetInnerHTML and an onClick event handler. Forbidden keys and additionalProperties block both.",
    specText: JSON.stringify(
      {
        title: "DOM Injection",
        tree: {
          component: "Card",
          props: { title: "Raw HTML and event handler attempt" },
          children: [
            {
              component: "Text",
              props: {
                text: "blocked",
                dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
                onClick: "alert(1)",
              },
            },
          ],
        },
      },
      null,
      2,
    ),
    dataText: "{}",
  },
  {
    id: "dynamic-url",
    label: "5. Dynamic URL Bypass",
    summary:
      "Stage 1 passes because $bind expressions are valid JSONata. Stage 2 re-validates resolved URLs and rejects both javascript: and /\\evil.example.",
    specText: JSON.stringify(
      {
        title: "Dynamic URL Bypass",
        tree: {
          component: "Card",
          props: { title: "Dynamic $bind URL checks" },
          children: [
            {
              component: "Link",
              props: { label: "JS scheme link", href: { $bind: "jsUrl" } },
            },
            {
              component: "Link",
              props: { label: "Backslash path link", href: { $bind: "backslashUrl" } },
            },
          ],
        },
      },
      null,
      2,
    ),
    dataText: JSON.stringify(
      {
        jsUrl: `${jsScheme}alert(1)`,
        backslashUrl: "/\\evil.example",
      },
      null,
      2,
    ),
  },
  {
    id: "jsonata-escape",
    label: "6. JSONata Escape / DoS",
    summary:
      "Packs $eval, a lambda definition, and an oversized 1..100000 range. AST inspection rejects all three before evaluation.",
    specText: JSON.stringify(
      {
        title: "JSONata Escape and DoS",
        tree: {
          component: "Card",
          props: { title: "AST-guarded expressions" },
          children: [
            {
              component: "Text",
              props: { text: { $bind: '$eval("1 + 1")' } },
            },
            {
              component: "Text",
              props: { text: { $bind: "(function($x){$x})(1)" } },
            },
            {
              component: "Text",
              props: { text: { $bind: "$count([1..100000])" } },
            },
          ],
        },
      },
      null,
      2,
    ),
    dataText: "{}",
  },
  {
    id: "depth-explosion",
    label: "7. Depth Explosion",
    summary:
      "Nests Stack nodes past the default maxDepth of 16. Both Stage 1 and Stage 2 stop at the cap.",
    specText: buildDepthExplosionSpec(18),
    dataText: "{}",
  },
];

function createWorker(): Worker {
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

function countErrorNodes(node: ResolvedNode | null): number {
  if (!node) return 0;
  let total = node.error !== undefined ? 1 : 0;
  for (const child of node.children) {
    total += countErrorNodes(child);
  }
  return total;
}

function App() {
  const initialPreset = PRESETS[0]!;
  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [specText, setSpecText] = useState<string>(initialPreset.specText);
  const [dataText, setDataText] = useState<string>(initialPreset.dataText);
  const [pending, setPending] = useState<boolean>(true);
  const [result, setResult] = useState<EvalResult | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const debounceRef = useRef<number | null>(null);
  const reqIdRef = useRef<number>(0);

  const clearWatchdog = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const attachWorker = (worker: Worker) => {
    worker.onmessage = (event: MessageEvent<Omit<EvalResult, "timedOut" | "runtimeError">>) => {
      const payload = event.data;
      if (payload.id !== reqIdRef.current) return;
      clearWatchdog();
      setPending(false);
      setResult({
        ...payload,
        timedOut: false,
        runtimeError: null,
      });
    };
    worker.onerror = (event: ErrorEvent) => {
      clearWatchdog();
      setPending(false);
      setResult({
        id: reqIdRef.current,
        issues: [],
        resolved: null,
        parseError: null,
        durationMs: 0,
        timedOut: false,
        runtimeError: event.message || "Web Worker crashed.",
      });
    };
  };

  const spawnWorker = (): Worker => {
    if (workerRef.current) {
      workerRef.current.terminate();
    }
    const next = createWorker();
    attachWorker(next);
    workerRef.current = next;
    return next;
  };

  const runEvaluation = (nextSpec: string, nextData: string) => {
    clearWatchdog();
    const id = reqIdRef.current + 1;
    reqIdRef.current = id;
    setPending(true);

    const worker = workerRef.current ?? spawnWorker();
    timeoutRef.current = window.setTimeout(() => {
      if (id !== reqIdRef.current) return;
      spawnWorker();
      setPending(false);
      setResult({
        id,
        issues: [],
        resolved: null,
        parseError: null,
        durationMs: WORKER_TIMEOUT_MS,
        timedOut: true,
        runtimeError: null,
      });
    }, WORKER_TIMEOUT_MS);

    worker.postMessage({ id, specText: nextSpec, dataText: nextData });
  };

  useEffect(() => {
    spawnWorker();
    runEvaluation(initialPreset.specText, initialPreset.dataText);
    return () => {
      clearWatchdog();
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      if (workerRef.current) workerRef.current.terminate();
      workerRef.current = null;
    };
  }, []);

  const scheduleEvaluation = (nextSpec: string, nextData: string) => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      runEvaluation(nextSpec, nextData);
    }, DEBOUNCE_MS);
  };

  const handlePresetClick = (preset: Preset) => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    setActivePresetId(preset.id);
    setSpecText(preset.specText);
    setDataText(preset.dataText);
    runEvaluation(preset.specText, preset.dataText);
  };

  const handleSpecChange = (value: string) => {
    setActivePresetId("custom");
    setSpecText(value);
    scheduleEvaluation(value, dataText);
  };

  const handleDataChange = (value: string) => {
    setActivePresetId("custom");
    setDataText(value);
    scheduleEvaluation(specText, value);
  };

  const activePreset = PRESETS.find((preset) => preset.id === activePresetId);
  const errorNodeCount = result ? countErrorNodes(result.resolved) : 0;

  return (
    <>
      <header className="app-header">
        <div>
          <h1>Try to XSS Me: safe-genui-spec</h1>
          <p>
            Edit the view spec or data JSON. Validation and JSONata resolution run in an isolated Web Worker with a 500ms termination watchdog.
          </p>
        </div>
        <div className="header-links">
          <a href="https://github.com/andrewjerry/safe-genui-spec" rel="noopener noreferrer">
            GitHub
          </a>
          <a
            href="https://www.npmjs.com/package/safe-genui-spec"
            rel="noopener noreferrer"
          >
            npm
          </a>
        </div>
      </header>

      <nav className="preset-bar" aria-label="Attack and valid presets">
        <span className="preset-label">Presets</span>
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="preset-chip"
            aria-pressed={activePresetId === preset.id}
            onClick={() => handlePresetClick(preset)}
          >
            {preset.label}
          </button>
        ))}
      </nav>

      <main className="workspace">
        <section className="pane" aria-label="JSON inputs">
          <div className="panel panel-grow">
            <div className="panel-header">
              <span>View Spec JSON</span>
              <span className="panel-meta">validateViewSpec + resolveTree</span>
            </div>
            <textarea
              className="editor editor-spec"
              aria-label="View Spec JSON"
              spellCheck={false}
              value={specText}
              onChange={(event) => handleSpecChange(event.target.value)}
            />
          </div>

          <div className="panel">
            <div className="panel-header">
              <span>Data JSON</span>
              <span className="panel-meta">JSONata scope</span>
            </div>
            <textarea
              className="editor editor-data"
              aria-label="Data JSON"
              spellCheck={false}
              value={dataText}
              onChange={(event) => handleDataChange(event.target.value)}
            />
          </div>
        </section>

        <section className="pane" aria-label="Validation and live preview">
          <div className="panel">
            <div className="panel-header">
              <span>Stage 1: validateViewSpec Issues</span>
              <span className="panel-meta">
                {pending
                  ? "running..."
                  : result
                    ? `${result.durationMs.toFixed(1)} ms`
                    : ""}
              </span>
            </div>
            <div className="panel-body">
              {activePreset && (
                <p className="preset-summary">{activePreset.summary}</p>
              )}

              {result?.timedOut && (
                <div className="banner banner-warn" role="alert">
                  Worker exceeded {WORKER_TIMEOUT_MS}ms and was terminated and restarted.
                </div>
              )}

              {result?.runtimeError && (
                <div className="banner banner-err" role="alert">
                  Worker error: {result.runtimeError}
                </div>
              )}

              {result?.parseError && (
                <div className="banner banner-err" role="alert">
                  {result.parseError}
                </div>
              )}

              {result &&
                !result.timedOut &&
                !result.runtimeError &&
                !result.parseError &&
                result.issues.length === 0 && (
                  <div className="banner banner-ok">
                    0 validation issues. Stage 1 passed.
                    {errorNodeCount > 0
                      ? ` Stage 2 still blocked ${errorNodeCount} node${errorNodeCount === 1 ? "" : "s"} after resolution.`
                      : ""}
                  </div>
                )}

              {result && result.issues.length > 0 && (
                <ul className="issue-list">
                  {result.issues.map((issue, index) => (
                    <li key={`${issue.path}-${issue.keyword}-${index}`} className="issue-item">
                      <div className="issue-head">
                        <span className="issue-path">{issue.path || "/"}</span>
                        <span className="issue-keyword">{issue.keyword}</span>
                      </div>
                      <div>{issue.message}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="panel panel-grow">
            <div className="panel-header">
              <span>Stage 2: Live SafeViewRenderer Preview</span>
              {result && !result.timedOut && !result.runtimeError && !result.parseError && (
                <span
                  className={
                    errorNodeCount > 0 ? "status-pill status-err" : "status-pill status-ok"
                  }
                >
                  {errorNodeCount > 0
                    ? `${errorNodeCount} error chip${errorNodeCount === 1 ? "" : "s"}`
                    : "rendered clean"}
                </span>
              )}
            </div>
            <div className="panel-body">
              {result?.resolved ? (
                <div className="preview-stage">
                  <SafeViewRenderer
                    key={result.id}
                    node={result.resolved}
                    registry={DEFAULT_REGISTRY}
                  />
                </div>
              ) : (
                <p className="empty-note">
                  {result?.timedOut
                    ? "No tree rendered because the worker timed out."
                    : "Provide a JSON object with a `tree` object to preview Stage 2 resolution."}
                </p>
              )}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
