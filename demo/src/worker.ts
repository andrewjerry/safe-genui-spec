import {
  resolveTree,
  validateViewSpec,
  type ResolvedNode,
  type SpecNode,
  type ValidationIssue,
} from "../../dist/index.js";

type EvalRequest = {
  id: number;
  specText: string;
  dataText: string;
};

type EvalResponse = {
  id: number;
  issues: ValidationIssue[];
  resolved: ResolvedNode | null;
  parseError: string | null;
  durationMs: number;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

self.onmessage = async (event: MessageEvent<EvalRequest>) => {
  const { id, specText, dataText } = event.data;
  const started = performance.now();

  let spec: unknown;
  try {
    spec = JSON.parse(specText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const response: EvalResponse = {
      id,
      issues: [],
      resolved: null,
      parseError: `Spec JSON parse error: ${message}`,
      durationMs: performance.now() - started,
    };
    self.postMessage(response);
    return;
  }

  let data: unknown;
  try {
    data = JSON.parse(dataText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const response: EvalResponse = {
      id,
      issues: [],
      resolved: null,
      parseError: `Data JSON parse error: ${message}`,
      durationMs: performance.now() - started,
    };
    self.postMessage(response);
    return;
  }

  if (!isPlainObject(data)) {
    const response: EvalResponse = {
      id,
      issues: [],
      resolved: null,
      parseError: "Data JSON must be an object.",
      durationMs: performance.now() - started,
    };
    self.postMessage(response);
    return;
  }

  let issues: ValidationIssue[] = [];
  let resolved: ResolvedNode | null = null;
  let parseError: string | null = null;

  try {
    issues = validateViewSpec(spec);
  } catch (err) {
    parseError = `Validation error: ${err instanceof Error ? err.message : String(err)}`;
  }

  if (isPlainObject(spec) && isPlainObject(spec.tree)) {
    try {
      resolved = await resolveTree(spec.tree as unknown as SpecNode, data);
    } catch (err) {
      resolved = {
        component: "__error",
        props: {},
        children: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const response: EvalResponse = {
    id,
    issues,
    resolved,
    parseError,
    durationMs: performance.now() - started,
  };
  self.postMessage(response);
};
