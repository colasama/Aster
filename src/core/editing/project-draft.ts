import { activeComposition } from "../project/project";
import type { Composition, Layer, Project } from "../types";
import type { Operation } from "./operation-types";
import { LayerWrites, recordLayerChanges } from "./project-changes";

/** Own each mutable branch once per transaction. Resolve targets in operation order:
 * adding, removing or activating a composition can change the next layer's owner. */
export class ProjectDraft {
  readonly project: Project;
  readonly #owned = new WeakSet<object>();

  #writes?: LayerWrites = new LayerWrites();

  finish() {
    if (this.#writes) recordLayerChanges(this.base, this.project, this.#writes);
    return this.project;
  }

  constructor(readonly base: Project) {
    this.project = { ...base };
  }

  prepare(operation: Operation) {
    const { base, project } = this;
    if (!("layerId" in operation) && operation.type !== "addLayer") this.#writes = undefined;
    switch (operation.type) {
      case "setActiveComposition":
      case "addProjectFont":
      case "removeProjectFont":
        return;
      case "addComposition":
      case "removeComposition":
        if (project.compositions === base.compositions)
          project.compositions = [...base.compositions];
        if (operation.type === "removeComposition") this.#assignments();
        return;
      case "renameProjectItem": {
        const composition = project.compositions.find((item) => item.id === operation.itemId);
        if (composition) this.#composition(composition);
        else if (project.sources.some((item) => item.id === operation.itemId)) this.#sources();
        else this.#folders();
        return;
      }
      case "moveProjectItem":
        this.#assignments();
        return;
      case "addProjectFolder":
      case "moveProjectFolder":
      case "removeProjectFolder":
        this.#folders();
        return;
      case "cleanupOrphanSources":
      case "removeSource":
        this.#assignments();
        this.#sources();
        return;
      case "addSource":
      case "reloadSource":
      case "relinkSource":
      case "interpretSource":
        this.#sources();
        return;
      case "setCompositionSettings":
      case "setCompositionEnvironment":
      case "setCompositionMarkers":
      case "setCompositionWorkArea":
      case "setCompositionBackground":
      case "setCompositionMotionBlur": {
        const composition = project.compositions.find(
          (item) => item.id === operation.compositionId,
        );
        if (composition) this.#composition(composition);
        return;
      }
      case "addLayer":
      case "precomposeLayers":
      case "reorderLayer":
      case "removeLayer": {
        const composition = this.#composition(activeComposition(project));
        this.#writes?.set(composition.id, "order");
        return;
      }
      default: {
        const composition = this.#composition(activeComposition(project));
        const index = composition.layers.findIndex((layer) => layer.id === operation.layerId);
        const layer = composition.layers[index];
        if (layer && !this.#owned.has(layer)) {
          this.#writes?.add(composition.id, layer.id, index);
          const copy = copyEditableLayer(layer);
          this.#owned.add(copy);
          composition.layers[index] = copy;
        }
      }
    }
  }

  #composition(composition: Composition): Composition {
    if (this.#owned.has(composition)) return composition;
    const { base, project } = this;
    if (project.compositions === base.compositions) project.compositions = [...base.compositions];
    const copy = { ...composition, layers: [...composition.layers] };
    this.#owned.add(copy);
    project.compositions[project.compositions.indexOf(composition)] = copy;
    return copy;
  }

  #folders() {
    if (this.project.folders === this.base.folders)
      this.project.folders = this.base.folders.map((folder) => ({ ...folder }));
  }

  #sources() {
    if (this.project.sources === this.base.sources) this.project.sources = [...this.base.sources];
  }

  #assignments() {
    if (this.project.itemFolderIds === this.base.itemFolderIds)
      this.project.itemFolderIds = { ...this.base.itemFolderIds };
  }
}

// Mesh buffers, shape graphs and LUTs are replaced as units, never edited in place.
function copyEditableLayer(layer: Layer): Layer {
  const { mesh: _, shapeGraph: _graph, effects, ...fields } = layer;
  const editable = structuredClone({
    ...fields,
    effects: effects.map(({ resource: _, ...effect }) => effect),
  });
  for (const [index, effect] of effects.entries())
    if (effect.resource) editable.effects[index] = { ...effect, ...editable.effects[index] };
  return { ...layer, ...editable };
}
