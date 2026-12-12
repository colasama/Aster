import { useEffect, useRef } from "react";
import { desktopAutomation } from "../desktop/automation-context";
import { useEditor } from "../state/editor-store";
import { AutomationApplicationService } from "./automation-service";
import { editErrorData } from "./edit-limits";

export function AutomationConnection() {
  const { state, session } = useEditor();
  const live = useRef(state);
  live.current = state;
  useEffect(() => {
    const api = window.asterDesktop?.automation;
    if (!api) return;
    const service = new AutomationApplicationService(
      desktopAutomation(session, () => live.current),
    );
    const unsubscribe = api.onRequest((request) => {
      void service
        .execute(request)
        .then(
          (result) => api.respond({ requestId: request.requestId, result }),
          (error: unknown) =>
            api.respond({
              requestId: request.requestId,
              errorDetails: editErrorData(error),
              error: error instanceof Error ? error.message : String(error),
            }),
        )
        .catch(() => undefined);
    });
    const cancel = api.onCancel((clientId, discard) =>
      discard ? service.cancel(clientId) : service.interrupt(clientId),
    );
    return () => {
      unsubscribe();
      cancel();
      service.close();
    };
  }, [session]);
  return null;
}
