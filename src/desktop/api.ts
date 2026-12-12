import type {
  AgentHostEvent,
  AgentRunRequest,
  AgentRunResult,
  AgentToolResponse,
  FullAccessActivationRequest,
  FullAccessGrant,
} from "../ai/agent-protocol";
import type { AutomationDesktopApi } from "../ai/automation-protocol";
import type { GpuMemoryDevice } from "../core/rendering/gpu-memory-policy";
import type { DesktopNativePreview } from "../core/rendering/native-preview-protocol";
import type { EnqueueRenderJobInput, RenderQueueViewState } from "../core/rendering/render-queue";
import type { UiScale } from "../ui/ui-scale";
import type { AutomationSettingsApi } from "./automation-settings";
import type { DesktopFonts } from "./fonts";
import type { AppPreferences, UserPreferencePatch } from "./preferences";
import type { SourceDesktopApi } from "./source-protocol";

export interface DesktopFileFilter {
  name: string;
  extensions: string[];
}

export interface DesktopOpenOptions {
  directory?: boolean;
  multiple?: boolean;
  title?: string;
  filters?: DesktopFileFilter[];
}

export interface DesktopSaveOptions {
  title?: string;
  defaultPath?: string;
  filters?: DesktopFileFilter[];
}

export interface DesktopImageSequenceFile {
  path: string;
  name: string;
  size: number;
  lastModified: number;
  type: string;
}

export type DesktopPlatform = "darwin" | "linux" | "win32";
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface DesktopLogEntry {
  level: LogLevel;
  scope: string;
  event: string;
  message?: string;
  data?: Record<string, unknown>;
  error?: Record<string, unknown>;
}

export interface DesktopWindowControls {
  platform: DesktopPlatform;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<boolean>;
  isMaximized(): Promise<boolean>;
  close(): Promise<void>;
  onMaximizedChange(listener: (maximized: boolean) => void): () => void;
}

export interface DesktopDisplayMetrics {
  deviceScaleFactor: number;
  effectiveScaleFactor: number;
  uiScale: UiScale;
  currentDisplayId?: string;
}

export type DesktopRenderQueueCommand =
  | { type: "pause" | "resume" | "cancel" | "retry" | "remove"; jobId: string }
  | { type: "reprioritize"; jobId: string; priority: number };

export interface DesktopRenderQueue {
  snapshot(): Promise<RenderQueueViewState>;
  enqueue(manifest: EnqueueRenderJobInput): Promise<RenderQueueViewState>;
  command(command: DesktopRenderQueueCommand): Promise<RenderQueueViewState>;
  reveal(path: string): Promise<void>;
  onChanged(listener: (queue: RenderQueueViewState) => void): () => void;
}

export interface ProjectOpenRequest {
  path?: string;
  recoverAutosave: boolean;
}

export type UnsavedChangesDecision = "save" | "discard" | "cancel";

export interface DesktopDocumentLifecycle {
  updateState(state: { dirty: boolean; projectName: string }): void;
  confirmReplace(state: { dirty: boolean; projectName: string }): Promise<UnsavedChangesDecision>;
  confirmClose(): Promise<void>;
  hasStartupAutosave(): Promise<boolean>;
  confirmRecovery(projectName: string): Promise<boolean>;
  onCloseRequested(listener: (action: "save" | "discard") => void): () => void;
}

export interface AsterDesktopApi {
  readonly backgroundAutomation?: boolean;
  readonly referenceRenderer?: boolean;
  source?: SourceDesktopApi;
  nativePreview?: DesktopNativePreview;
  getGpuMemoryDevices?(): Promise<GpuMemoryDevice[]>;
  automation?: AutomationDesktopApi;
  automationSettings?: AutomationSettingsApi;
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  runAgent(request: AgentRunRequest): Promise<AgentRunResult>;
  respondAgentTool(response: AgentToolResponse): Promise<void>;
  cancelAgent(sessionId: string): Promise<void>;
  onAgentEvent(listener: (event: AgentHostEvent) => void): () => void;
  activateFullAccess(request: FullAccessActivationRequest): Promise<FullAccessGrant>;
  revokeFullAccess(grantId: string): Promise<void>;
  emergencyStopAgent(sessionId: string, grantId?: string): Promise<void>;
  open(options: DesktopOpenOptions): Promise<string | string[] | null>;
  discoverImageSequence(path: string): Promise<DesktopImageSequenceFile[]>;
  fonts?: DesktopFonts;
  save(options: DesktopSaveOptions): Promise<string | null>;
  convertFileSrc(path: string): string;
  getPreferences(): Promise<AppPreferences>;
  updatePreferences(preferences: UserPreferencePatch): Promise<AppPreferences>;
  migrateLegacyPreferences(preferences: UserPreferencePatch): Promise<AppPreferences>;
  renderQueue: DesktopRenderQueue;
  onDisplayMetricsChanged(listener: (metrics: DesktopDisplayMetrics) => void): () => void;
  authorizeRecentProject(path: string): Promise<boolean>;
  rememberProject(path: string): Promise<AppPreferences>;
  forgetActiveProject(): Promise<void>;
  takeNextProjectOpen(): Promise<ProjectOpenRequest | undefined>;
  onProjectOpenAvailable(listener: () => void): () => void;
  documentLifecycle: DesktopDocumentLifecycle;
  exportDiagnostics(): Promise<string | undefined>;
  log(entry: DesktopLogEntry): void;
  windowControls: DesktopWindowControls;
}

export function isDesktopRuntime(): boolean {
  return typeof window !== "undefined" && window.asterDesktop !== undefined;
}

export function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return desktopApi().invoke<T>(command, args);
}

export function runAgent(request: AgentRunRequest): Promise<AgentRunResult> {
  return desktopApi().runAgent(request);
}

export function respondAgentTool(response: AgentToolResponse): Promise<void> {
  return desktopApi().respondAgentTool(response);
}

export function cancelAgent(sessionId: string): Promise<void> {
  return desktopApi().cancelAgent(sessionId);
}

export function onAgentEvent(listener: (event: AgentHostEvent) => void): () => void {
  return desktopApi().onAgentEvent(listener);
}

export function activateFullAccess(request: FullAccessActivationRequest): Promise<FullAccessGrant> {
  return desktopApi().activateFullAccess(request);
}

export function revokeFullAccess(grantId: string): Promise<void> {
  return desktopApi().revokeFullAccess(grantId);
}

export function emergencyStopAgent(sessionId: string, grantId?: string): Promise<void> {
  return desktopApi().emergencyStopAgent(sessionId, grantId);
}

export function open(options: DesktopOpenOptions): Promise<string | string[] | null> {
  return desktopApi().open(options);
}

export function discoverImageSequence(path: string): Promise<DesktopImageSequenceFile[]> {
  return desktopApi().discoverImageSequence(path);
}

export function save(options: DesktopSaveOptions): Promise<string | null> {
  return desktopApi().save(options);
}

export function convertFileSrc(path: string): string {
  return desktopApi().convertFileSrc(path);
}

export function getPreferences(): Promise<AppPreferences> {
  return desktopApi().getPreferences();
}

export function updatePreferences(preferences: UserPreferencePatch): Promise<AppPreferences> {
  return desktopApi().updatePreferences(preferences);
}

export function migrateLegacyPreferences(
  preferences: UserPreferencePatch,
): Promise<AppPreferences> {
  return desktopApi().migrateLegacyPreferences(preferences);
}

export function onDisplayMetricsChanged(
  listener: (metrics: DesktopDisplayMetrics) => void,
): () => void {
  return desktopApi().onDisplayMetricsChanged(listener);
}

export function desktopRenderQueue(): DesktopRenderQueue {
  return desktopApi().renderQueue;
}

export function authorizeRecentProject(path: string): Promise<boolean> {
  return desktopApi().authorizeRecentProject(path);
}

export function rememberProject(path: string): Promise<AppPreferences> {
  return desktopApi().rememberProject(path);
}

export function forgetActiveProject(): Promise<void> {
  return desktopApi().forgetActiveProject();
}

export function takeNextProjectOpen(): Promise<ProjectOpenRequest | undefined> {
  return desktopApi().takeNextProjectOpen();
}

export function onProjectOpenAvailable(listener: () => void): () => void {
  return desktopApi().onProjectOpenAvailable(listener);
}

export function documentLifecycle(): DesktopDocumentLifecycle {
  return desktopApi().documentLifecycle;
}

export function exportDiagnostics(): Promise<string | undefined> {
  return desktopApi().exportDiagnostics();
}

function desktopApi(): AsterDesktopApi {
  if (!window.asterDesktop) throw new Error("Aster desktop API is unavailable");
  return window.asterDesktop;
}
