import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { automationToolDefinitions } from "../src/ai/automation-protocol.js";
import { editErrorData } from "../src/ai/edit-limits.js";
import {
  AUTOMATION_TIMEOUT_MS,
  type AutomationCall,
  encodeAutomationResult,
  MAX_AUTOMATION_REQUEST_BYTES,
  validateAutomationCall,
} from "./automation-server.js";

interface LocalSession {
  execute(call: AutomationCall, signal: AbortSignal): Promise<unknown>;
  close(): Promise<void>;
}
async function openIndependentSession(): Promise<LocalSession> {
  const { openHeadless } = await import(new URL("../headless/index.js", import.meta.url).href);
  return openHeadless();
}

export function mediaToolResult(value: unknown): CallToolResult {
  const content: CallToolResult["content"] = [];
  const metadata = JSON.stringify(value, (_key, child: unknown) => {
    if (
      child &&
      typeof child === "object" &&
      "mimeType" in child &&
      "data" in child &&
      typeof child.mimeType === "string" &&
      typeof child.data === "string"
    ) {
      if (child.mimeType.startsWith("image/"))
        content.push({ type: "image", mimeType: child.mimeType, data: child.data });
      else if (child.mimeType.startsWith("audio/"))
        content.push({ type: "audio", mimeType: child.mimeType, data: child.data });
      else return child;
      return { ...child, data: undefined, contentIndex: content.length };
    }
    return child;
  });
  return { content: [{ type: "text", text: metadata ?? "null" }, ...content] };
}

export async function startAsterMcp(
  environment = process.env,
  options: {
    background?: boolean;
    onClose?: () => void;
  } = {},
) {
  const port = Number(environment.ASTER_AUTOMATION_PORT ?? 48765);
  if (!options.background && (!Number.isSafeInteger(port) || port < 1 || port > 65535))
    throw new Error("Invalid ASTER_AUTOMATION_PORT");
  const local = options.background ? await openIndependentSession() : undefined;
  const definitions = automationToolDefinitions();
  const base = `http://127.0.0.1:${port}`;
  const clientId = randomUUID();
  const headers = { "Content-Type": "application/json" };
  const server = new Server(
    { name: "aster", version: "0.3.5" },
    {
      capabilities: { tools: {} },
      instructions: [
        "Operate the connected Aster project. Typical loop: get_editor_context -> describe {topic:'script'} (once) -> execute_aster_code with baseRevision -> render_preview -> commit_workspace.",
        "execute_aster_code runs code (JavaScript with the aster API) or commands (typed batches), waits for completion and returns state, workspaceRevision, result and warnings; get_execution is only needed when a result still says running (cancel:true stops it). Add commit:true to submit and commit in the same call.",
        "commit_workspace submits automatically; submit_workspace only reviews a compact diff. Each commit is one undo step; continue in this connection from the returned projectRevision.",
        "describe finds commands (synonyms work; no query lists all), exact schemas (names) and effect types. script_modules stores helper libraries once for aster.require(name).",
        "query_project kind 'compositions' lists every composition, 'markers' reads beat/section markers, 'workspace' reports budgets. import_assets imports many files at once; relink_source swaps footage. render {action:'export'} then {action:'wait'} renders and flags black output. reference studies local media (contactSheet for overviews); analyze_beats gives BPM/beat grid and writes markers; fonts lists, checks and embeds fonts; diagnostics inspects projects and frames.",
        "render_preview contactSheet reviews a whole span in one image. Read warnings in results: a video layer whose time mapping points outside its source renders black; setLayerTimeMapping offset is the source time shown at inPoint.",
        "Call get_editor_context {reset:true} after external user edits. Use a stable requestId on editing calls and commits for retry deduplication. Idle workspaces keep staged edits until a new workspace needs the slot.",
        "Reference samples return actual timestamps; use those times for motion comparisons.",
      ].join(" "),
    },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    if (local)
      return {
        tools: definitions.map(({ name, description, parameters }) => ({
          name,
          description,
          inputSchema: parameters,
        })),
      };
    const response = await fetch(`${base}/tools`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Aster connection failed (${response.status})`);
    return (await response.json()) as { tools: Tool[] };
  });
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const cancel = () => {
      void fetch(`${base}/cancel`, {
        method: "POST",
        headers,
        body: JSON.stringify({ clientId }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
    };
    if (!local) extra.signal.addEventListener("abort", cancel, { once: true });
    try {
      extra.signal.throwIfAborted();
      if (local) {
        const call = {
          clientId,
          name: request.params.name,
          arguments: request.params.arguments ?? {},
        };
        if (Buffer.byteLength(JSON.stringify(call)) > MAX_AUTOMATION_REQUEST_BYTES)
          throw new Error("Automation request exceeds 1 MiB");
        validateAutomationCall(call, definitions);
        const result = await local.execute(
          call,
          AbortSignal.any([extra.signal, AbortSignal.timeout(AUTOMATION_TIMEOUT_MS)]),
        );
        encodeAutomationResult(result);
        return mediaToolResult(result);
      }
      const response = await fetch(`${base}/call`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          clientId,
          name: request.params.name,
          arguments: request.params.arguments ?? {},
        }),
        signal: AbortSignal.any([extra.signal, AbortSignal.timeout(125_000)]),
      });
      const body = (await response.json()) as {
        result?: unknown;
        error?: string;
        errorDetails?: unknown;
      };
      if (!response.ok)
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                body.errorDetails ?? {
                  code: "transport_error",
                  message: body.error ?? `Aster request failed (${response.status})`,
                },
              ),
            },
          ],
        };
      return mediaToolResult(body.result);
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(editErrorData(error)) }],
      };
    } finally {
      extra.signal.removeEventListener("abort", cancel);
    }
  });
  const shutdown = () => {
    void server.close();
  };
  process.stdin.once("end", shutdown);
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  server.onclose = () => {
    process.stdin.off("end", shutdown);
    process.off("SIGTERM", shutdown);
    process.off("SIGINT", shutdown);
    void (
      local
        ? local.close()
        : fetch(`${base}/disconnect`, {
            method: "POST",
            headers,
            body: JSON.stringify({ clientId }),
            signal: AbortSignal.timeout(3000),
          }).catch(() => undefined)
    )
      .finally(() => {
        options.onClose?.();
      })
      .catch((error: unknown) => {
        process.stderr.write(`MCP shutdown failed: ${String(error)}\n`);
        process.exitCode = 1;
      });
  };
  try {
    await server.connect(new StdioServerTransport());
  } catch (error) {
    await local?.close();
    throw error;
  }
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  void startAsterMcp(process.env, {
    background: process.argv.includes("--background"),
  }).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
