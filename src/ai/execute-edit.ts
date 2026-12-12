import { AiCommandBatch } from "./command-normalizer";
import { editErrorData } from "./edit-limits";
import type { EditTask, EditTaskResult } from "./edit-task";
import { executeScript } from "./script-runtime";

export async function executeEdit(data: EditTask, send: (message: unknown) => void) {
  try {
    let value: EditTaskResult;
    if (data.commands) {
      const batch = new AiCommandBatch(data.project, data.currentTime, data.maxOperations);
      for (const command of data.commands) batch.append(command);
      value = { ...batch.finish(), result: null };
    } else {
      if (typeof data.code !== "string") throw new Error("Missing script body");
      value = await executeScript({ ...data, code: data.code }, (value) =>
        send({ type: "progress", value }),
      );
    }
    send({ type: "result", value });
  } catch (error) {
    send({ type: "error", error: editErrorData(error) });
  }
}
