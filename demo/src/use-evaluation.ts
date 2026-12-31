import { useEffect, useRef, useState } from "react";
import type { EvalRequest, EvalResponse } from "./worker.js";

export const WATCHDOG_MS = 500;

type Result =
  | EvalResponse
  | {
      durationMs: number;
      outcome: { stage: "timeout" | "failure"; message: string };
    };

export function useEvaluation(input: EvalRequest, edited: boolean) {
  const ref = useRef<Worker | null>(null);
  const [last, setLast] = useState<{ input: EvalRequest; result: Result }>();

  useEffect(() => () => ref.current?.terminate(), []);

  useEffect(() => {
    let watchdog: number | undefined;
    function stop() {
      ref.current?.terminate();
      ref.current = null;
    }

    function run() {
      const worker = (ref.current ??= new Worker(new URL("./worker.js", import.meta.url), {
        type: "module",
      }));
      function finish(result: Result) {
        window.clearTimeout(watchdog);
        watchdog = undefined;
        worker.onmessage = worker.onerror = null;
        setLast({ input, result });
      }

      worker.onmessage = (event: MessageEvent<EvalResponse>) => finish(event.data);
      worker.onerror = (event) => {
        stop();
        finish({
          durationMs: 0,
          outcome: { stage: "failure", message: event.message || "Worker failed." },
        });
      };
      watchdog = window.setTimeout(() => {
        stop();
        finish({
          durationMs: WATCHDOG_MS,
          outcome: {
            stage: "timeout",
            message:
              "The watchdog terminated the worker. Shorten the expression or reduce the input size.",
          },
        });
      }, WATCHDOG_MS);
      worker.postMessage(input);
    }

    const debounce = edited ? window.setTimeout(run, 120) : undefined;
    if (!edited) run();
    return () => {
      window.clearTimeout(debounce);
      // Never queue new work behind a stalled evaluation or extend its deadline.
      if (watchdog !== undefined) {
        window.clearTimeout(watchdog);
        stop();
      }
    };
  }, [input, edited]);

  return last?.input === input ? last.result : undefined;
}
