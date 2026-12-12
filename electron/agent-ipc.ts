import { BrowserWindow, dialog } from "electron";
import type {
  AgentRunRequest,
  AgentToolResponse,
  FullAccessActivationRequest,
} from "../src/ai/agent-protocol.js";
import type { FullAccessGrantManager } from "./agent-grants.js";
import type { PiAgentHost } from "./agent-host.js";
import { type EditorIpc, isRecord } from "./editor-ipc.js";
import type { FullAccessToolService } from "./full-access-tools.js";
import type { AsterLogger } from "./logger.js";

function parseAgentRequest(value: unknown): AgentRunRequest {
  if (!isRecord(value)) throw new Error("Agent request must be an object");
  const provider = value.provider;
  if (!isRecord(provider)) throw new Error("Agent provider config must be an object");
  const accessMode = value.accessMode;
  if (!(["review", "agent", "full_access"] as const).some((mode) => mode === accessMode))
    throw new Error("Agent access mode is invalid");
  if (
    typeof value.prompt !== "string" ||
    typeof value.projectId !== "string" ||
    typeof value.projectName !== "string" ||
    typeof value.projectRevision !== "number" ||
    typeof provider.baseUrl !== "string" ||
    typeof provider.model !== "string" ||
    typeof provider.supportsImages !== "boolean" ||
    !(
      provider.apiKey === null ||
      provider.apiKey === undefined ||
      typeof provider.apiKey === "string"
    ) ||
    !(value.sessionId === undefined || typeof value.sessionId === "string") ||
    !(value.grantId === undefined || typeof value.grantId === "string")
  )
    throw new Error("Agent request fields are invalid");
  if (
    value.prompt.length > 32_000 ||
    value.projectId.length > 256 ||
    value.projectName.length > 512 ||
    provider.baseUrl.length > 2_048 ||
    provider.model.length > 256 ||
    (typeof provider.apiKey === "string" && provider.apiKey.length > 16_384) ||
    (typeof value.sessionId === "string" && value.sessionId.length > 256) ||
    (typeof value.grantId === "string" && value.grantId.length > 256)
  )
    throw new Error("Agent request exceeds its protocol bounds");
  return {
    prompt: value.prompt,
    projectId: value.projectId,
    projectName: value.projectName,
    projectRevision: value.projectRevision,
    accessMode: accessMode as AgentRunRequest["accessMode"],
    provider: {
      baseUrl: provider.baseUrl,
      model: provider.model,
      apiKey: provider.apiKey ?? null,
      supportsImages: provider.supportsImages,
    },
    ...(value.sessionId ? { sessionId: value.sessionId } : {}),
    ...(value.grantId ? { grantId: value.grantId } : {}),
  };
}

function parseFullAccessActivation(value: unknown): FullAccessActivationRequest {
  if (!isRecord(value)) throw new Error("Full Access activation must be an object");
  for (const field of [
    "projectId",
    "projectName",
    "model",
    "providerBaseUrl",
    "confirmation",
  ] as const)
    if (typeof value[field] !== "string") throw new Error(`Full Access ${field} is invalid`);
  return {
    projectId: value.projectId as string,
    projectName: value.projectName as string,
    model: value.model as string,
    providerBaseUrl: value.providerBaseUrl as string,
    confirmation: value.confirmation as string,
  };
}

function parseAgentToolResponse(value: unknown): AgentToolResponse {
  if (!isRecord(value) || typeof value.requestId !== "string")
    throw new Error("Agent tool response is invalid");
  if (!(value.error === undefined || typeof value.error === "string"))
    throw new Error("Agent tool response error is invalid");
  if (typeof value.error === "string" && value.error.length > 2_000)
    throw new Error("Agent tool response error is too long");
  if (Buffer.byteLength(JSON.stringify(value.result ?? null)) > 16 * 1024 * 1024)
    throw new Error("Agent tool response exceeded its protocol budget");
  return {
    requestId: value.requestId,
    ...(value.error ? { error: value.error.slice(0, 1000) } : { result: value.result }),
  };
}

export function registerAgentIpc(
  editor: EditorIpc,
  logger: AsterLogger,
  piAgentHost: PiAgentHost,
  fullAccessGrants: FullAccessGrantManager,
  fullAccessTools: FullAccessToolService,
) {
  editor.handle("aster:agent-run", (event, value: unknown) => {
    const request = parseAgentRequest(value);
    if (request.accessMode === "full_access")
      fullAccessGrants.require(
        event.sender.id,
        request.grantId,
        request.projectId,
        request.provider.model,
        request.provider.baseUrl,
      );
    return piAgentHost.run(event.sender, request);
  });

  editor.handle("aster:full-access-activate", async (event, value: unknown) => {
    const request = parseFullAccessActivation(value);
    const owner = BrowserWindow.fromWebContents(event.sender);
    const grant = await fullAccessGrants.activate(event.sender.id, request, async () => {
      const options = {
        type: "warning" as const,
        title: "Activate Full Access",
        message: `Grant Full Access to ${request.model} for ${request.projectName}?`,
        detail:
          "Full Access allows the AI to modify or delete project content, read and write files, run programs, access the network, install plugins, overwrite exports, and send project data or preview images to the configured model provider without asking for each action. Some actions cannot be undone and may cause data loss, cost, or disclosure of private information.",
        buttons: ["Cancel", "Activate Full Access"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      };
      const result = owner
        ? await dialog.showMessageBox(owner, options)
        : await dialog.showMessageBox(options);
      return result.response === 1;
    });
    logger.warn("agent", "full_access_activated", {
      grantId: grant.id,
      projectId: grant.projectId,
      model: grant.model,
      providerHost: grant.providerHost,
      expiresAt: grant.expiresAt,
    });
    return grant;
  });

  editor.handle("aster:full-access-revoke", (event, grantId: unknown) => {
    if (typeof grantId !== "string" || !fullAccessGrants.revoke(event.sender.id, grantId))
      throw new Error("Full Access grant is not active");
    piAgentHost.cancelOwner(event.sender.id);
    fullAccessTools.abortOwner(event.sender.id);
    logger.warn("agent", "full_access_revoked", { grantId });
  });

  editor.handle("aster:agent-emergency-stop", (event, sessionId: unknown, grantId: unknown) => {
    if (typeof sessionId !== "string") throw new Error("Agent session id is required");
    if (typeof grantId === "string") fullAccessGrants.revoke(event.sender.id, grantId);
    piAgentHost.cancelOwner(event.sender.id);
    fullAccessTools.abortOwner(event.sender.id);
    logger.warn("agent", "emergency_stop", { sessionId, rendererId: event.sender.id });
  });

  editor.handle("aster:agent-tool-response", (event, value: unknown) => {
    piAgentHost.respond(event.sender, parseAgentToolResponse(value));
  });

  editor.handle("aster:agent-cancel", (event, sessionId: unknown) => {
    if (typeof sessionId !== "string" || !sessionId.trim())
      throw new Error("Agent session id is required");
    piAgentHost.cancel(event.sender, sessionId);
    fullAccessTools.abortSession(sessionId);
  });
}
