import type { Project } from "../core/types";
import type { NormalizedCommandBatch } from "./command-normalizer";
import { EDIT_LIMITS, EditError } from "./edit-limits";

export interface EditTask {
  project: Project;
  currentTime: number;
  maxOperations: number;
  code?: string;
  commands?: unknown[];
  /** Session script modules available to aster.require(). */
  modules?: Record<string, string>;
}
export interface EditTaskResult extends NormalizedCommandBatch {
  result: unknown;
}
export interface EditProgress {
  fraction: number;
  message: string;
  operations: number;
}
export type EditTaskRunner = (
  task: EditTask,
  signal: AbortSignal,
  progress: (value: EditProgress) => void,
) => Promise<EditTaskResult>;

/** One disposable worker per execution makes cancellation independent of guest cooperation. */
interface ExecutionWorker {
  start(
    task: EditTask,
    receive: (message: EditMessage) => void,
    fail: (error: Error) => void,
  ): void;
  terminate(): void;
}
type EditMessage =
  | { type: "progress"; value: EditProgress }
  | { type: "result"; value: EditTaskResult }
  | { type: "error"; error: { code: string; message: string; details: Record<string, unknown> } };

export function editTaskRunner(create: () => ExecutionWorker): EditTaskRunner {
  return (task, signal, progress) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new EditError("cancelled", "Execution cancelled"));
        return;
      }
      const worker = create();
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        worker.terminate();
      };
      const cancel = () => {
        finish();
        reject(new EditError("cancelled", "Execution cancelled"));
      };
      const timer = setTimeout(() => {
        finish();
        reject(new EditError("execution_timeout", "Execution exceeded 30 seconds"));
      }, EDIT_LIMITS.executionMs);
      signal.addEventListener("abort", cancel, { once: true });
      const fail = (event: Error) => {
        finish();
        reject(new EditError("worker_failed", event.message || "Editing worker failed"));
      };
      const receive = (data: EditMessage) => {
        if (data.type === "progress") {
          progress(data.value);
          return;
        }
        finish();
        if (data.type === "result") resolve(data.value as EditTaskResult);
        else reject(new EditError(data.error.code, data.error.message, data.error.details));
      };
      try {
        worker.start(task, receive, fail);
      } catch (error) {
        finish();
        reject(error);
      }
    });
}
