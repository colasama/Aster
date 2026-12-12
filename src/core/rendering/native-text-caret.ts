/** Signed advances in layer coordinates. Each interval addresses one UTF-16 grapheme range. */
export interface NativeTextCaretLine {
  readonly start: number;
  readonly end: number;
  readonly x: number;
  readonly y: number;
  readonly spans: readonly (readonly [start: number, end: number, from: number, to: number])[];
}

export interface NativeTextCaretLayout {
  readonly layerId: string;
  readonly text: string;
  readonly lines: readonly NativeTextCaretLine[];
}
