import { SourceSession } from "../core/session/source-session";

class DesktopSourceSession extends SourceSession {
  #guardDraft?: () => boolean;
  saveDraft?: () => Promise<boolean>;
  hasDraft = () => Boolean(this.#guardDraft);

  get guardDraft() {
    return this.#guardDraft;
  }
  set guardDraft(guard: (() => boolean) | undefined) {
    this.#guardDraft = guard;
    this.notify();
  }
}
export const sourceSession = new DesktopSourceSession();
