import { parentPort } from "node:worker_threads";
import { SourceService, type WorkerRequest } from "./service";

const service = new SourceService();
parentPort?.on("message", async (request: WorkerRequest) => {
  try {
    parentPort?.postMessage({ result: await service.request(request) });
  } catch (error) {
    parentPort?.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
