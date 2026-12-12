import { parentPort, workerData } from "node:worker_threads";
import { executeEdit } from "../ai/execute-edit";

await executeEdit(workerData, (message) => parentPort?.postMessage(message));
