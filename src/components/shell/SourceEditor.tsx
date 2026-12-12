import { CodeXml, LocateFixed, RefreshCw, Save, X } from "lucide-react";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type { SourceFile, SourceLocation, SourceSummary } from "../../desktop/source-protocol";
import { sourceSession } from "../../desktop/source-session";
import { useI18n } from "../../i18n/react";
import { useEditorDocument } from "../../state/editor-store";
import "../../styles/source-editor.css";

export const SourceEditor = memo(function SourceEditor() {
  const session = useSyncExternalStore(sourceSession.subscribe, sourceSession.getSnapshot);
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!session.summary) return null;
  const close = () => {
    if (sourceSession.guardDraft && !sourceSession.guardDraft()) return;
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        className={open ? "active" : ""}
        type="button"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        title={t("topbar.source.title")}
      >
        <CodeXml size={16} />
        {t("topbar.source.title")}
        {session.error && <span className="source-alert" />}
      </button>
      {open &&
        createPortal(
          <SourcePanel
            key={session.summary.root}
            summary={session.summary}
            error={session.error}
            busy={session.status === "saving" || session.status === "pending"}
            close={close}
          />,
          document.body,
        )}
    </>
  );
});

interface BufferState extends SourceFile {
  revision: string;
  target?: SourceLocation;
}

function SourcePanel({
  summary,
  error,
  busy,
  close,
}: {
  summary: SourceSummary;
  error?: string;
  busy: boolean;
  close: () => void;
}) {
  const { state, dispatch } = useEditorDocument();
  const { t } = useI18n();
  const compositionId = state.project.activeCompositionId;
  const layerId = state.selection[0];
  const [choice, setChoice] = useState<{ compositionId: string; layerId?: string; name: string }>();
  const file =
    choice?.compositionId === compositionId &&
    choice.layerId === layerId &&
    summary.files.includes(choice.name)
      ? choice.name
      : undefined;
  const [buffer, setBuffer] = useState<BufferState>();
  const [draft, setDraft] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cursor, setCursor] = useState(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const dirty = draft !== undefined;
  const stale = buffer && buffer.revision !== summary.revision;
  const canSave = dirty && !busy && !saving && !stale;
  const original = useMemo(() => buffer?.text.replaceAll("\r\n", "\n") ?? "", [buffer]);
  const text = draft ?? original;
  const lines = useMemo(() => (text.match(/\n/g)?.length ?? 0) + 1, [text]);
  const numbers = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1).join("\n"), [lines]);

  useLayoutEffect(() => {
    if (!dirty) return;
    sourceSession.guardDraft = () => window.confirm(t("topbar.source.discard"));
    return () => {
      sourceSession.guardDraft = undefined;
    };
  }, [dirty, t]);

  useLayoutEffect(() => {
    editor.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (dirty) return;
    let active = true;
    setLoading(true);
    setProblem(undefined);
    sourceSession
      .read(file ? { file } : { compositionId, layerId })
      .then(({ source, revision }) => {
        if (!active || !source || summary.revision !== revision) return;
        const target = source.locations.find(
          (location) =>
            !location.path &&
            location.compositionId === compositionId &&
            location.layerId === layerId,
        );
        setBuffer({ ...source, revision, target });
      })
      .catch((reason: Error) => {
        if (active) setProblem(reason.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [file, compositionId, layerId, dirty, summary]);

  useLayoutEffect(() => {
    const field = editor.current;
    if (!field || !buffer) return;
    const start = buffer.target?.start ?? 0;
    const offset = buffer.text.slice(0, start).replaceAll("\r\n", "\n").length;
    field.setSelectionRange(offset, offset);
    setCursor(offset);
    field.scrollTop = Math.max(
      0,
      ((buffer.target?.line ?? 1) - 4) * parseFloat(getComputedStyle(field).lineHeight),
    );
  }, [buffer]);

  const save = useCallback(async () => {
    if (!buffer || draft === undefined || !canSave) return false;
    setSaving(true);
    setProblem(undefined);
    try {
      await sourceSession.edit(
        buffer.file,
        buffer.text.includes("\r\n") ? draft.replaceAll("\n", "\r\n") : draft,
        buffer.revision,
      );
      setDraft(undefined);
      return true;
    } catch (reason) {
      setProblem(String(reason));
      return false;
    } finally {
      setSaving(false);
    }
  }, [buffer, draft, canSave]);

  useLayoutEffect(() => {
    if (!dirty) return;
    sourceSession.saveDraft = save;
    return () => {
      sourceSession.saveDraft = undefined;
    };
  }, [dirty, save]);

  async function reload() {
    if (sourceSession.guardDraft && !sourceSession.guardDraft()) return;
    const discard = sourceSession.hasConflict;
    if (discard && !window.confirm(t("topbar.source.discardLocal"))) return;
    setSaving(true);
    try {
      await sourceSession.refresh(discard);
      setProblem(undefined);
      setDraft(undefined);
      setChoice(undefined);
    } catch (reason) {
      setProblem(String(reason));
    } finally {
      setSaving(false);
    }
  }

  const offset = buffer?.text.includes("\r\n")
    ? cursor + (text.slice(0, cursor).match(/\n/g)?.length ?? 0)
    : cursor;
  const target =
    !dirty && !stale
      ? buffer?.locations.find(
          (location) =>
            location.layerId && !location.path && location.start <= offset && offset < location.end,
        )
      : undefined;
  const layer =
    target &&
    state.project.compositions
      .find((c) => c.id === target.compositionId)
      ?.layers.find((l) => l.id === target.layerId);
  const message = problem ?? error ?? (dirty && stale ? t("topbar.source.changed") : undefined);

  return (
    <dialog
      open
      className="source-editor"
      aria-label={t("topbar.source.title")}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") close();
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void save();
        }
      }}
    >
      <header>
        <CodeXml size={16} />
        <select
          aria-label={t("topbar.source.file")}
          value={loading ? (file ?? buffer?.file ?? "project.ts") : (buffer?.file ?? "project.ts")}
          disabled={dirty || saving}
          onChange={(event) => setChoice({ compositionId, layerId, name: event.target.value })}
        >
          {summary.files.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        {dirty && <span className="unsaved-dot" />}
        <button
          type="button"
          className="control-button"
          disabled={saving || busy}
          title={t("topbar.source.reload")}
          aria-label={t("topbar.source.reload")}
          onClick={reload}
        >
          <RefreshCw size={13} />
        </button>
        <button
          type="button"
          className="control-button source-save"
          disabled={!canSave}
          onClick={save}
        >
          <Save size={13} />
          {t("common.save")}
        </button>
        <button
          type="button"
          className="control-button"
          aria-label={t("common.close")}
          onClick={close}
        >
          <X size={14} />
        </button>
      </header>
      <div className="source-text">
        <pre ref={gutter} aria-hidden="true">
          {numbers}
        </pre>
        <textarea
          ref={editor}
          aria-label={buffer?.file ?? t("topbar.source.file")}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          readOnly={!buffer || loading || saving}
          style={
            buffer?.target && !dirty
              ? {
                  backgroundImage: "linear-gradient(var(--selection-bg), var(--selection-bg))",
                  backgroundSize: "100% 1lh",
                  backgroundPosition: `left 0 top calc(10px + ${buffer.target.line - 1}lh)`,
                  backgroundRepeat: "no-repeat",
                }
              : undefined
          }
          value={text}
          onScroll={(event) => {
            if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop;
          }}
          onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
          onChange={(event) => {
            setDraft(event.target.value === original ? undefined : event.target.value);
            setProblem(undefined);
          }}
        />
      </div>
      {message && <output>{message}</output>}
      <footer>
        {layer && target && (
          <button
            type="button"
            title={t("topbar.source.reveal")}
            onClick={() => {
              dispatch({ type: "setActiveComposition", compositionId: target.compositionId });
              dispatch({ type: "select", ids: [layer.id] });
            }}
          >
            <LocateFixed size={13} />
            {layer.name}
          </button>
        )}
        {summary.overrides > 0 && (
          <span>{t("topbar.source.overrides", { count: summary.overrides })}</span>
        )}
        <span>{buffer?.file.endsWith(".json") ? "JSON" : "TypeScript"}</span>
      </footer>
    </dialog>
  );
}
