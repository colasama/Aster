import { editTaskRunner } from "../ai/edit-task";
export const runEditTask = editTaskRunner(() => {
  const worker = new Worker(new URL("../ai/edit-worker.ts", import.meta.url), { type: "module" });
  return {
    start(task, receive, fail) {
      worker.onmessage = (event) => receive(event.data);
      worker.onerror = (event) => fail(new Error(event.message));
      worker.postMessage(task);
    },
    terminate: () => worker.terminate(),
  };
});
