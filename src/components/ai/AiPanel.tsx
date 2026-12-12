import {
  ArrowUp,
  Blend,
  ChevronRight,
  Cpu,
  History,
  Layers,
  ListStart,
  Settings2,
  ShieldAlert,
  Sparkles,
  Spline,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentAccessMode, AgentHostEvent, FullAccessGrant } from "../../ai/agent-protocol";
import { AsterAgentApplicationService } from "../../ai/application-service";
import { planLocalAiOperations } from "../../ai/local-planner";
import {
  type AgentProviderSettings,
  loadAgentProviderSettings,
  saveAgentProviderSettings,
} from "../../ai/provider-settings";
import type { Operation } from "../../core/editing/operations";
import { prepareProjectFonts } from "../../core/media/project-font-runtime";
import { activeComposition } from "../../core/project/project";
import {
  activateFullAccess,
  cancelAgent,
  emergencyStopAgent,
  isDesktopRuntime,
  onAgentEvent,
  respondAgentTool,
  revokeFullAccess,
  runAgent,
} from "../../desktop/api";
import { runEditTask } from "../../desktop/edit-task";
import {
  queryAgentScene,
  renderAgentContactSheet,
  renderAgentPreview,
} from "../../desktop/scene-samples";
import { reportUiError } from "../../errors/report-ui-error";
import type { PlainMessageKey } from "../../i18n/core";
import {
  translateUiMessage,
  type UiMessageDescriptor,
  uiError,
  uiMessage,
} from "../../i18n/errors";
import { useI18n } from "../../i18n/react";
import { useEditor } from "../../state/editor-store";
import { AiOperationPreview, type OperationPreview } from "./AiOperationPreview";

const suggestions = [
  { intent: "Make the title spring in", labelKey: "ai.suggestion.springTitle", icon: Spline },
  { intent: "Add a soft glow to the selection", labelKey: "ai.suggestion.softGlow", icon: Blend },
  {
    intent: "Stagger the selected layers by 0.08s",
    labelKey: "ai.suggestion.stagger",
    icon: ListStart,
  },
] as const satisfies readonly { intent: string; labelKey: PlainMessageKey; icon: typeof Spline }[];

export function AiPanel() {
  const { state, dispatch } = useEditor();
  const { t } = useI18n();
  const [prompt, setPrompt] = useState("");
  const [preview, setPreview] = useState<OperationPreview>();
  const [providerOpen, setProviderOpen] = useState(false);
  const [provider, setProvider] = useState<AgentProviderSettings>(loadAgentProviderSettings);
  const [loading, setLoading] = useState(false);
  const [accessMode, setAccessMode] = useState<AgentAccessMode>("agent");
  const [agentOutput, setAgentOutput] = useState("");
  const [activeTool, setActiveTool] = useState<string>();
  const [messages, setMessages] = useState<
    { id: string; role: "user" | "assistant"; text: string }[]
  >([]);
  const [fullAccessConfirmation, setFullAccessConfirmation] = useState("");
  const [fullAccessGrant, setFullAccessGrant] = useState<FullAccessGrant>();
  const [error, setError] = useState<UiMessageDescriptor>();
  const sessionId = useRef(crypto.randomUUID());
  const agentService = useRef<AsterAgentApplicationService | undefined>(undefined);
  const cancelled = useRef(false);
  const running = useRef(false);
  const history = useRef<string[]>([]);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const activationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (providerOpen && accessMode === "full_access" && !fullAccessGrant) {
      activationRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [providerOpen, accessMode, fullAccessGrant]);
  useEffect(() => {
    saveAgentProviderSettings(provider);
  }, [provider]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Streamed text, tool state, and preview transitions all schedule a scroll-to-bottom.
  useEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [messages, agentOutput, activeTool, preview?.operations]);
  useEffect(
    // Panel tabs are demand-mounted: cancelling here frees the orphaned worker run so a
    // remounted panel never inherits a stale "already running" state.
    () => () => {
      cancelled.current = true;
      agentService.current?.abort();
      if (running.current) void cancelAgent(sessionId.current).catch(() => undefined);
    },
    [],
  );
  useEffect(() => {
    if (!isDesktopRuntime()) return;
    return onAgentEvent((event: AgentHostEvent) => {
      if (event.sessionId !== sessionId.current) return;
      if (event.type === "text_delta") setAgentOutput((value) => `${value}${event.delta}`);
      else if (event.type === "tool_started") setActiveTool(event.toolName);
      else if (event.type === "tool_finished") setActiveTool(undefined);
      else if (event.type === "tool_request") {
        const service = agentService.current;
        if (!service) {
          void respondAgentTool({
            requestId: event.requestId,
            error: "Aster agent application service is unavailable",
          });
          return;
        }
        void service
          .executeTool(event.toolName, event.arguments)
          .then((result) => respondAgentTool({ requestId: event.requestId, result }))
          .catch((toolError: unknown) =>
            respondAgentTool({
              requestId: event.requestId,
              error: toolError instanceof Error ? toolError.message : String(toolError),
            }),
          );
      }
    });
  }, []);
  useEffect(() => {
    if (!fullAccessGrant) return;
    let providerHost = "";
    try {
      providerHost = new URL(provider.baseUrl).host;
    } catch {
      // An invalid provider URL cannot retain a scoped Full Access grant.
    }
    const expiresIn = Date.parse(fullAccessGrant.expiresAt) - Date.now();
    const scopeChanged =
      fullAccessGrant.projectId !== state.project.id ||
      fullAccessGrant.model !== provider.model ||
      fullAccessGrant.providerHost !== providerHost;
    const revoke = () => {
      void revokeFullAccess(fullAccessGrant.id).catch(() => undefined);
      setFullAccessGrant(undefined);
      setAccessMode("agent");
    };
    if (scopeChanged || expiresIn <= 0) {
      revoke();
      return;
    }
    const expiryTimer = window.setTimeout(revoke, Math.min(expiresIn, 2_147_483_647));
    return () => window.clearTimeout(expiryTimer);
  }, [fullAccessGrant, provider.baseUrl, provider.model, state.project.id]);
  const cancelRun = () => {
    cancelled.current = true;
    agentService.current?.abort();
    if (running.current && isDesktopRuntime())
      void cancelAgent(sessionId.current).catch(() => undefined);
  };
  const pushMessage = (role: "user" | "assistant", text: string) =>
    setMessages((current) => [...current, { id: crypto.randomUUID(), role, text }]);
  const createPreview = async (intent: string, label?: string) => {
    const request = intent.trim();
    if (!request) return;
    cancelled.current = false;
    setError(undefined);
    setAgentOutput("");
    setPrompt("");
    history.current.push(request);
    if (history.current.length > 50) history.current.shift();
    pushMessage("user", label ?? request);
    if (isDesktopRuntime()) {
      if (accessMode === "full_access" && !fullAccessGrant) {
        setError(uiMessage("ai.fullAccessRequired"));
        return;
      }
      setLoading(true);
      const service = new AsterAgentApplicationService({
        project: state.project,
        projectRevision: state.projectRevision,
        selection: state.selection,
        currentTime: state.currentTime,
        accessMode,
        primaryModelSupportsImages: provider.supportsImages,
        runEditTask,
        validateFonts: prepareProjectFonts,
        inspectScene: queryAgentScene,
        renderPreview: renderAgentPreview,
        renderContactSheet: renderAgentContactSheet,
      });
      agentService.current = service;
      running.current = true;
      try {
        const result = await runAgent({
          sessionId: sessionId.current,
          prompt: intent,
          projectId: state.project.id,
          projectName: state.project.name,
          projectRevision: state.projectRevision,
          accessMode,
          ...(fullAccessGrant ? { grantId: fullAccessGrant.id } : {}),
          provider: {
            apiKey: provider.apiKey || null,
            baseUrl: provider.baseUrl,
            model: provider.model,
            supportsImages: provider.supportsImages,
          },
        });
        const submitted = service.submittedWorkspace();
        if (!submitted || result.submittedWorkspaceId !== submitted.workspaceId)
          throw new Error("The agent did not submit a valid edit workspace");
        setAgentOutput("");
        if (result.text) pushMessage("assistant", result.text);
        if (accessMode === "full_access") {
          if (state.projectRevision !== submitted.baseRevision)
            throw new Error("The live project changed while the agent was working");
          dispatch({
            type: "operation",
            operations: submitted.operations,
            metadata: { source: "ai", summary: submitted.summary },
          });
          agentService.current = undefined;
          return;
        }
        setPreview({
          summary: submitted.summary,
          operations: submitted.operations,
          included: submitted.operations.map(() => true),
          baseRevision: submitted.baseRevision,
          verification: submitted.verification,
        });
        return;
      } catch (error) {
        service.abort();
        if (cancelled.current) return;
        setError(uiError("aiRequest"));
        reportUiError(t, "aiRequest", error, {
          scope: {
            area: "composition",
            projectId: state.project.id,
            compositionId: composition.id,
          },
        });
      } finally {
        running.current = false;
        setLoading(false);
      }
    }
    const local = planLocalAiOperations(request, composition, state.selection, state.currentTime);
    if (local.operations.length === 0) {
      setError(uiMessage("ai.localSelectionError"));
      return;
    }
    setPreview({
      summary: local.summary,
      operations: local.operations,
      included: local.operations.map(() => true),
      baseRevision: state.projectRevision,
      verification: "not_verified",
    });
  };
  const commitPreview = (operations: Operation[], summary: string, baseRevision: number) => {
    if (state.projectRevision !== baseRevision) {
      setPreview(undefined);
      setError(uiError("aiRequest"));
      return;
    }
    dispatch({ type: "operation", operations, metadata: { source: "ai", summary } });
    agentService.current = undefined;
    setPreview(undefined);
  };
  const composition = activeComposition(state.project);
  const modeLabel = {
    review: t("ai.access.review"),
    agent: t("ai.access.agent"),
    full_access: t("ai.access.full"),
  }[accessMode];
  return (
    <div className="ai-panel">
      <div className="ai-intro">
        <Sparkles size={16} />
        <strong>{t("ai.title")}</strong>
        <button
          aria-label={t("ai.providerSettings")}
          aria-expanded={providerOpen}
          onClick={() => setProviderOpen(!providerOpen)}
          title={t("ai.providerSettings")}
          type="button"
        >
          <Settings2 size={15} />
        </button>
      </div>
      {fullAccessGrant && (
        <div className="full-access-indicator">
          <ShieldAlert size={13} />
          <span>{t("ai.fullAccessActive")}</span>
          <button
            onClick={() => {
              void emergencyStopAgent(sessionId.current, fullAccessGrant.id);
              cancelled.current = true;
              running.current = false;
              agentService.current?.abort();
              setFullAccessGrant(undefined);
              setAccessMode("agent");
              setLoading(false);
            }}
            type="button"
          >
            {t("ai.emergencyStop")}
          </button>
        </div>
      )}
      {providerOpen && (
        <div className="provider-settings">
          <label>
            {t("ai.endpoint")}
            <input
              onChange={(event) => setProvider({ ...provider, baseUrl: event.target.value })}
              value={provider.baseUrl}
            />
          </label>
          <label>
            {t("ai.model")}
            <input
              onChange={(event) => setProvider({ ...provider, model: event.target.value })}
              value={provider.model}
            />
          </label>
          <label>
            {t("ai.apiKey")} <small>{t("ai.persistedLocally")}</small>
            <input
              autoComplete="off"
              onChange={(event) => setProvider({ ...provider, apiKey: event.target.value })}
              placeholder={t("ai.apiKeyPlaceholder")}
              type="password"
              value={provider.apiKey}
            />
          </label>
          <label className="provider-capability">
            <input
              checked={provider.supportsImages}
              onChange={(event) =>
                setProvider({ ...provider, supportsImages: event.target.checked })
              }
              type="checkbox"
            />
            {t("ai.supportsImages")}
          </label>
          <label>
            {t("ai.accessMode")}
            <select
              onChange={(event) => setAccessMode(event.target.value as AgentAccessMode)}
              value={accessMode}
            >
              <option value="review">{t("ai.access.review")}</option>
              <option value="agent">{t("ai.access.agent")}</option>
              <option value="full_access">{t("ai.access.full")}</option>
            </select>
          </label>
          {accessMode === "full_access" && !fullAccessGrant && (
            <div className="full-access-activation" ref={activationRef}>
              <small>{t("ai.fullAccessHint", { project: state.project.name })}</small>
              <input
                autoComplete="off"
                onChange={(event) => setFullAccessConfirmation(event.target.value)}
                placeholder={state.project.name}
                value={fullAccessConfirmation}
              />
              <button
                disabled={
                  fullAccessConfirmation !== state.project.name &&
                  fullAccessConfirmation !== "FULL ACCESS"
                }
                onClick={() => {
                  void activateFullAccess({
                    projectId: state.project.id,
                    projectName: state.project.name,
                    model: provider.model,
                    providerBaseUrl: provider.baseUrl,
                    confirmation: fullAccessConfirmation,
                  })
                    .then((grant) => {
                      setFullAccessGrant(grant);
                      setFullAccessConfirmation("");
                    })
                    .catch((error: unknown) => {
                      setError(uiMessage("ai.fullAccessRequired"));
                      reportUiError(t, "aiRequest", error, {
                        scope: { area: "project", projectId: state.project.id },
                      });
                    });
                }}
                type="button"
              >
                {t("ai.activateFullAccess")}
              </button>
            </div>
          )}
        </div>
      )}
      {error && (
        <div className="ai-error" role="alert">
          {translateUiMessage(t, error)} · {t("ai.errorFallback")}
        </div>
      )}
      <div className="ai-transcript" ref={transcriptRef}>
        {messages.map((message) => (
          <div className={`ai-message ${message.role}`} key={message.id}>
            <p>{message.text}</p>
          </div>
        ))}
        {(activeTool || agentOutput) && !preview && (
          <div className="ai-agent-status">
            {activeTool && <small>{t("ai.agentRunning", { tool: activeTool })}</small>}
            {agentOutput && <p>{agentOutput}</p>}
          </div>
        )}
        {!messages.length && !agentOutput && !activeTool && !preview && (
          <>
            <div className="ai-suggestions">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.intent}
                  onClick={() => void createPreview(suggestion.intent, t(suggestion.labelKey))}
                  type="button"
                >
                  <suggestion.icon size={15} />
                  <span>{t(suggestion.labelKey)}</span>
                  <ChevronRight size={13} />
                </button>
              ))}
            </div>
            {state.auditLog.length > 0 && (
              <div className="ai-audit-log">
                <strong>
                  <History size={13} />
                  {t("ai.recentPlans")}
                </strong>
                {state.auditLog
                  .slice(-3)
                  .reverse()
                  .map((entry) => (
                    <span key={entry.id}>
                      {entry.summary} ·{" "}
                      {t("ai.operationCount", { count: entry.operationTypes.length })}
                    </span>
                  ))}
              </div>
            )}
          </>
        )}
        {preview && (
          <AiOperationPreview
            preview={preview}
            composition={composition}
            showSummary={isDesktopRuntime() && preview.summary !== messages.at(-1)?.text}
            onToggle={(index) =>
              setPreview({
                ...preview,
                included: preview.included.map((included, candidate) =>
                  candidate === index ? !included : included,
                ),
              })
            }
            onReject={() => {
              cancelled.current = true;
              agentService.current?.abort();
              agentService.current = undefined;
              setPreview(undefined);
            }}
            onAccept={(operations) =>
              commitPreview(operations, preview.summary, preview.baseRevision)
            }
          />
        )}
      </div>
      <form
        className="ai-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void createPreview(prompt);
        }}
      >
        <div className="ai-context">
          <Layers size={13} />
          <span title={composition.name}>{composition.name}</span>
          <span>{t("ai.selection", { count: state.selection.length })}</span>
        </div>
        <textarea
          aria-label={t("ai.prompt")}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (!loading && prompt.trim()) void createPreview(prompt);
            } else if (event.key === "Escape" && loading) {
              event.preventDefault();
              cancelRun();
            } else if (event.key === "ArrowUp" && !prompt) {
              const last = history.current[history.current.length - 1];
              if (!last) return;
              event.preventDefault();
              setPrompt(last);
            }
          }}
          placeholder={t("ai.prompt")}
          rows={3}
          value={prompt}
        />
        <div className="ai-composer-tools">
          <Cpu size={13} />
          {isDesktopRuntime() ? (
            <span title={provider.model}>
              {modeLabel} · {provider.model}
            </span>
          ) : (
            <span>{t("ai.localPlanner")}</span>
          )}
          {loading ? (
            <button
              aria-label={t("ai.cancel")}
              onClick={cancelRun}
              title={t("ai.cancel")}
              type="button"
            >
              <Square size={12} />
            </button>
          ) : (
            <button
              aria-label={t("ai.send")}
              disabled={!prompt.trim()}
              title={t("ai.send")}
              type="submit"
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
