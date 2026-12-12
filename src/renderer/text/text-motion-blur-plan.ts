export interface TextMotionBlurSample {
  /** Exact layer-source time used by the text animator evaluator. */
  localTime: number;
  /** Fraction of the canonical shutter exposure represented by this unique sample. */
  weight: number;
  /** Deterministic microsecond identity used only for cache/generation keys. */
  timeBucket: number;
}

export interface TextMotionBlurPlan {
  frameTime: number;
  sampleCount: number;
  samples: readonly TextMotionBlurSample[];
  transparentWeight: number;
}
