import {
  isSpecNode,
  resolveTree,
  validateViewSpec,
  type ResolvedNode,
  type ValidationIssue,
} from "../../dist/index.js";

export type EvalRequest = { specText: string; dataText: string };
export type EvalResponse = {
  durationMs: number;
  outcome:
    | { stage: "input"; message: string }
    | { stage: "validation"; issues: ValidationIssue[] }
    | { stage: "resolution"; resolved: ResolvedNode };
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function evaluate({ specText, dataText }: EvalRequest): Promise<EvalResponse["outcome"]> {
  let spec: unknown;
  let data: unknown;
  try {
    spec = JSON.parse(specText);
  } catch (err) {
    return { stage: "input", message: `View spec: ${String(err)}` };
  }
  try {
    data = JSON.parse(dataText);
  } catch (err) {
    return { stage: "input", message: `Data: ${String(err)}` };
  }
  if (!isObject(data)) {
    return { stage: "input", message: "Data must be a JSON object." };
  }

  const issues = validateViewSpec(spec);
  if (issues.length) return { stage: "validation", issues };
  if (!isObject(spec) || !isSpecNode(spec.tree)) {
    return { stage: "input", message: "Use a component node at the root of the view spec." };
  }

  return { stage: "resolution", resolved: await resolveTree(spec.tree, data) };
}

self.onmessage = async (event: MessageEvent<EvalRequest>) => {
  const started = performance.now();
  try {
    const outcome = await evaluate(event.data);
    self.postMessage({ outcome, durationMs: performance.now() - started } satisfies EvalResponse);
  } catch (err) {
    self.postMessage({
      outcome: { stage: "input", message: String(err) },
      durationMs: performance.now() - started,
    } satisfies EvalResponse);
  }
};
