export interface RenderSessionLease {
  close(): void;
}

/** Allows exactly one renderer-resizing session and releases even when restoration throws. */
export class ExclusiveRenderSessionGuard {
  #active = false;

  get active(): boolean {
    return this.#active;
  }

  acquire(restore: () => void): RenderSessionLease {
    if (this.#active) throw new Error("A production render session is already active");
    this.#active = true;
    let closed = false;
    return {
      close: () => {
        if (closed) return;
        closed = true;
        try {
          restore();
        } finally {
          this.#active = false;
        }
      },
    };
  }
}
