import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { ResolvedNode, ValidationIssue } from "../../dist/index.js";
import { createDefaultRegistry, SafeViewRenderer } from "../../dist/react.js";
import { isSafeUrl } from "../../dist/security.js";
import { Editor, Tree } from "./editor.js";
import { attacks, valid, type Preset } from "./presets.js";
import { useEvaluation, WATCHDOG_MS } from "./use-evaluation.js";

const registry = createDefaultRegistry({
  Link({ props }) {
    const { href, label } = props;
    if (typeof href !== "string" || !isSafeUrl(href) || typeof label !== "string") {
      return <span data-genui-error="true">Blocked link</span>;
    }
    return (
      <a data-genui-component="Link" href={href} target="_blank" rel="noopener noreferrer">
        {label}
        <span className="arrow" aria-hidden="true" />
      </a>
    );
  },
});

const paths = {
  check: "M4 12l5 5L20 6",
  cross: "M5 5l14 14M19 5 5 19",
  reset: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
  clock: "M12 4a9 9 0 1 0 .01 0M9 1h6M12 8v5l3 2",
  code: "m7 6-6 6 6 6M17 6l6 6-6 6M14 3 10 21",
  tree: "M3 2h6v6H3zM14 9h7v5h-7zM14 17h7v5h-7zM6 8v11.5h8M6 11.5h8",
  view: "M2 4h20v16H2zM2 9h20",
  data: "M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0",
  next: "M3 12h18m-7-7 7 7-7 7",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function Presets({ current, load }: { current: Preset; load: (preset: Preset) => void }) {
  const button = (preset: Preset) => (
    <button key={preset.id} aria-pressed={current === preset} onClick={() => load(preset)}>
      {preset === valid && <Icon name="check" />}
      {preset === valid ? "Valid spec" : preset.label}
    </button>
  );
  return (
    <div className="presets" role="group" aria-label="Presets">
      {button(valid)}
      <div className="attacks">
        <span className="mono">Attacks</span>
        {attacks.map(button)}
      </div>
      <select
        name="attack"
        aria-label="Attack preset"
        value={current === valid ? "" : current.id}
        onChange={(event) => load(attacks.find((p) => p.id === event.target.value)!)}
      >
        <option disabled value="">
          Try an attack
        </option>
        {attacks.map((preset) => (
          <option key={preset.id} value={preset.id}>
            {preset.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function Issues({ issues }: { issues: ValidationIssue[] }) {
  return (
    <div className="diagnostic">
      <h3>Spec rejected</h3>
      {issues.map(({ path, keyword, message, params }, i) => (
        <div className="issue" key={i}>
          <code>{keyword}</code>
          <p>
            {typeof params.additionalProperty === "string"
              ? `The schema doesn’t allow the “${params.additionalProperty}” property.`
              : message}
          </p>
          <code className="path">{path || "/"}</code>
        </div>
      ))}
    </div>
  );
}

function countNodes(node: ResolvedNode) {
  let nodes = 0;
  let errors = 0;
  function visit(child: ResolvedNode) {
    if (child.error !== undefined) errors++;
    else nodes++;
    child.children.forEach(visit);
  }
  visit(node);
  return { nodes, errors };
}

const headings = {
  timeout: "Worker timed out",
  input: "Invalid input",
  failure: "Worker error",
};

function Output({ result, tree }: { result: ReturnType<typeof useEvaluation>; tree: boolean }) {
  const outcome = result?.outcome;
  const resolved = outcome?.stage === "resolution" ? outcome.resolved : null;
  const { nodes, errors } = resolved ? countNodes(resolved) : { nodes: 0, errors: 0 };
  const accepted = resolved && errors === 0;
  const status = !outcome
    ? "Checking…"
    : accepted
      ? "Accepted"
      : outcome.stage === "timeout"
        ? "Timed out"
        : outcome.stage === "failure"
          ? "Failed"
          : "Rejected";
  const state = !outcome ? "pending" : accepted ? "accepted" : "rejected";

  return (
    <>
      <div className="verdict mono" data-state={state} role="status">
        {outcome && <Icon name={accepted ? "check" : "cross"} />}
        {status}
      </div>
      {tree && resolved ? (
        <Tree text={JSON.stringify(resolved, null, 2)} />
      ) : (
        <div className="canvas" data-state={state} key={state}>
          {!outcome ? (
            <p className="mono">Checking input…</p>
          ) : outcome.stage === "validation" ? (
            <Issues issues={outcome.issues} />
          ) : outcome.stage === "resolution" ? (
            <div className="preview" translate="no">
              <SafeViewRenderer node={outcome.resolved} registry={registry} />
            </div>
          ) : (
            <div className="diagnostic">
              <h3>{headings[outcome.stage]}</h3>
              <p>{outcome.message}</p>
            </div>
          )}
        </div>
      )}
      <div className="report" data-state={state} aria-live="polite">
        <div className="stages">
          {!outcome ? (
            "Checking input…"
          ) : outcome.stage === "resolution" ? (
            <>
              <span className="passed">
                <Icon name="check" />
                Validated
              </span>
              <Icon name="next" />
              {errors ? (
                <span>
                  {errors} {errors === 1 ? "node" : "nodes"} blocked during resolution
                </span>
              ) : (
                <>
                  <span className="passed">
                    <Icon name="check" />
                    Resolved
                  </span>
                  <Icon name="next" />
                  <span>
                    {nodes} {nodes === 1 ? "node" : "nodes"} {tree ? "in tree" : "rendered"}
                  </span>
                </>
              )}
            </>
          ) : (
            <>
              <span>
                <Icon name="cross" />
                {outcome.stage === "validation" ? "Validation failed" : headings[outcome.stage]}
              </span>
              <Icon name="next" />
              <span>Render skipped</span>
            </>
          )}
        </div>
        <div className="time">
          <Icon name="clock" />
          <span>{result ? result.durationMs.toFixed(1) : "—"} ms</span>
          <span>Web Worker</span>
          <span>{WATCHDOG_MS} ms watchdog</span>
        </div>
      </div>
    </>
  );
}

function App() {
  const [preset, setPreset] = useState(valid);
  const [input, setInput] = useState({ specText: valid.specText, dataText: valid.dataText });
  const [data, setData] = useState(false);
  const [tree, setTree] = useState(false);
  const edited = input.specText !== preset.specText || input.dataText !== preset.dataText;
  const result = useEvaluation(input, edited);

  const hasTree = result?.outcome.stage === "resolution";

  function load(next: Preset) {
    setPreset(next);
    setInput({ specText: next.specText, dataText: next.dataText });
    setData(next.id === "dynamic-url");
    setTree(false);
  }

  return (
    <>
      <Presets current={preset} load={load} />
      <section className="workspace" aria-labelledby="sandbox-title">
        <h2 id="sandbox-title" className="sr">
          Interactive sandbox
        </h2>
        <div className="bar input-bar" role="group" aria-label="JSON inputs">
          <button aria-pressed={!data} onClick={() => setData(false)}>
            <Icon name="code" />
            View spec
          </button>
          <button aria-pressed={data} onClick={() => setData(true)}>
            <Icon name="data" />
            Data
          </button>
          <button className="reset" onClick={() => load(preset)} title="Restore this preset">
            <Icon name="reset" />
            Reset{edited && " edits"}
          </button>
        </div>
        <Editor
          key={preset.id + data}
          label={data ? "Data JSON" : "View Spec JSON"}
          value={data ? input.dataText : input.specText}
          onChange={(text) => setInput({ ...input, [data ? "dataText" : "specText"]: text })}
        />
        <div className="bar output-bar" role="group" aria-label="Output">
          <button aria-pressed={!hasTree || !tree} onClick={() => setTree(false)}>
            <Icon name="view" />
            Live preview
          </button>
          <button
            disabled={!hasTree}
            title={hasTree ? undefined : "No tree to inspect until the spec passes validation"}
            aria-pressed={hasTree && tree}
            onClick={() => setTree(true)}
          >
            <Icon name="tree" />
            Resolved tree
          </button>
        </div>
        <Output result={result} tree={tree} />
      </section>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
