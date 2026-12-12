import {
  ArrowUpRight,
  ChevronRight,
  FileVideo,
  FolderOpen,
  History,
  PackageOpen,
  Plus,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isDesktopRuntime } from "../../desktop/api";
import { useI18n } from "../../i18n/react";
import { useDialogFocus } from "../use-dialog-focus";
import "../../styles/start-dialog.css";

export type ProjectEntry = "newProject" | "open" | "openPacked" | "demo" | { recent: string };

interface StartDialogProps {
  recentProjects: readonly string[];
  onChoose(entry: ProjectEntry): Promise<void>;
  onClose(): void;
}

export function StartDialog({ recentProjects, onChoose, onClose }: StartDialogProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const dialog = useDialogFocus<HTMLDivElement>({
    initialFocusRef,
    onClose: () => {
      if (!busy) onClose();
    },
  });
  const choose = (entry: ProjectEntry) => {
    if (busy) return;
    setBusy(true);
    void onChoose(entry).finally(() => setBusy(false));
  };
  const hasRecent = recentProjects.length > 0;
  const mac = window.asterDesktop?.windowControls?.platform === "darwin";
  return createPortal(
    <div className="start-backdrop">
      <div
        className={hasRecent ? "start-dialog has-recent" : "start-dialog"}
        role="dialog"
        aria-label={t("start.title")}
        aria-modal="true"
        aria-busy={busy}
        ref={dialog}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (
            !(event.metaKey || event.ctrlKey) ||
            event.shiftKey ||
            event.altKey ||
            event.nativeEvent.isComposing
          )
            return;
          const key = event.key.toLowerCase();
          if (key !== "n" && key !== "o") return;
          event.preventDefault();
          choose(key === "n" ? "newProject" : "open");
        }}
      >
        <div className="start-content">
          <div className="start-brand">
            <img alt="" width="44" height="44" src="./aster-mark.png" />
            <h1>Aster</h1>
            <span title={__APP_VERSION__}>{__APP_VERSION__.split("+")[0]}</span>
          </div>
          <div className="start-actions">
            <button
              className="start-new"
              type="button"
              ref={initialFocusRef}
              disabled={busy}
              onClick={() => choose("newProject")}
            >
              <Plus size={19} />
              {t("topbar.item.newProject")}
              {!hasRecent && <kbd>{mac ? "⌘ N" : "Ctrl N"}</kbd>}
            </button>
            <button
              className="start-open"
              type="button"
              disabled={busy}
              onClick={() => choose("open")}
            >
              <FolderOpen size={18} />
              {t("start.open")}
              {!hasRecent && <kbd>{mac ? "⌘ O" : "Ctrl O"}</kbd>}
            </button>
          </div>
          {hasRecent && (
            <section className="start-recent">
              <h2>
                <History size={15} />
                {t("start.recent")}
              </h2>
              <div className="start-files">
                {recentProjects.map((path) => {
                  const parts = path.split(/[\\/]/).filter(Boolean);
                  const name = parts.at(-1) ?? path;
                  return (
                    <button
                      type="button"
                      key={path}
                      title={path}
                      disabled={busy}
                      onClick={() => choose({ recent: path })}
                    >
                      <FileVideo size={19} />
                      <span>
                        <strong>{name}</strong>
                        <span className="start-path">
                          <bdi dir="ltr">{path}</bdi>
                        </span>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {isDesktopRuntime() && (
            <button
              className="start-packed"
              type="button"
              disabled={busy}
              onClick={() => choose("openPacked")}
            >
              <PackageOpen size={16} />
              {t("topbar.item.openPacked")}
            </button>
          )}
          <button
            aria-label={t("common.close")}
            className="start-close"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <button
          className="start-sample"
          type="button"
          disabled={busy}
          onClick={() => choose("demo")}
        >
          <img alt="" src="./iris.webp" />
          <span className="start-sample-name">Iris</span>
          <span className="start-sample-action">
            {t("start.sample")} <ArrowUpRight size={17} />
          </span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
