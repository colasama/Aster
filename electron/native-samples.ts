import { Check } from "typebox/value";
import { contactSheetField } from "../src/ai/contact-sheet-spec.js";
import type { SampleRequest, SceneInspection } from "../src/ai/render-preview.js";
import type { NativeResources } from "./author-runtime.js";
import { nativePreview, nativeSheet } from "./native-images.js";
import { validatePreviewDocument } from "./native-preview-snapshot.js";
import { inspectScene } from "./native-scene-query.js";

export async function runSample(
  request: SampleRequest | SceneInspection,
  signal: AbortSignal,
  host: NativeResources & Required<Pick<NativeResources, "runtime">>,
) {
  if ("compositionId" in request) return inspectScene(host.runtime.renderer, request, signal);
  validatePreviewDocument(request);
  const { snapshotScope, projectRevision, runtimeAssets, options } = request;
  const resources = { ...host, snapshotScope, projectRevision, runtimeAssets };
  const project = JSON.parse(request.projectDocument);
  if ("sheet" in request) {
    if (!Check(contactSheetField, request.sheet)) throw new Error("Invalid contact sheet");
    return nativeSheet(project, request.sheet, signal, options, resources);
  }
  if (!Array.isArray(request.times)) throw new Error("Invalid sample times");
  return nativePreview(project, request.times, signal, options, resources);
}
