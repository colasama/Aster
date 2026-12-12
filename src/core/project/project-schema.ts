export const CURRENT_PROJECT_SCHEMA_VERSION = 10 as const;

export function cloneCurrentProjectDocument(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("project must be an object");
  const source = value as Record<string, unknown>;
  if (source.schemaVersion !== CURRENT_PROJECT_SCHEMA_VERSION)
    throw new Error(
      `Unsupported Aster project schema v${String(source.schemaVersion)}, expected v${CURRENT_PROJECT_SCHEMA_VERSION}`,
    );
  return structuredClone(source);
}
