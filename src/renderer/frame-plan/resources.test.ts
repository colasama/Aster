import { describe, expect, it } from "vitest";
import { contentResourceHash, contentResourceHashSync } from "./resources";

describe("content-addressed transport resources", () => {
  it("reuses only complete validated media content and rejects changed inputs after a cache hit", async () => {
    const content = {
      kind: "media_source" as const,
      descriptor: {
        source_id: "cache-source",
        content_identity: "generation-1",
        media_kind: "image" as const,
        authorization_scope: "job-1",
      },
    };
    const expected = await contentResourceHash(content);
    expect(contentResourceHashSync(content)).toBe(expected);
    expect(contentResourceHashSync(structuredClone(content))).toBe(expected);
    expect(() => contentResourceHashSync(content, Uint8Array.of(1))).toThrow(/must not carry/);
    for (const field of ["source_id", "content_identity", "authorization_scope"] as const) {
      const changed = structuredClone(content);
      changed.descriptor[field] += "-changed";
      expect(contentResourceHashSync(changed)).not.toBe(expected);
      expect(contentResourceHashSync(changed)).toBe(await contentResourceHash(changed));
    }
    const malformed = structuredClone(content);
    Object.assign(malformed.descriptor, { extra: true });
    expect(() => contentResourceHashSync(malformed)).toThrow(/exactly these fields/);
    content.descriptor.content_identity = "invalid\ud800";
    expect(() => contentResourceHashSync(content)).toThrow();
  });

  it("treats an admitted media hash only as a hint and privately owns its validated fields", async () => {
    const content = {
      kind: "media_source" as const,
      descriptor: {
        source_id: "verified-cache-source",
        content_identity: "immutable-generation",
        media_kind: "image" as const,
        authorization_scope: "verified-job",
      },
    };
    const expected = await contentResourceHash(content);
    const message = { ...content, type: "put_resource" as const, hash: expected };
    expect(contentResourceHashSync(message)).toBe(expected);
    expect(contentResourceHashSync(structuredClone(message))).toBe(expected);
    const forged = { ...message, hash: "0".repeat(64) };
    expect(contentResourceHashSync(forged)).toBe(expected);
    const changed = structuredClone(message);
    changed.descriptor.content_identity = "different-generation";
    expect(contentResourceHashSync(changed)).toBe(await contentResourceHash(changed));
    expect(contentResourceHashSync(changed)).not.toBe(expected);
    expect(contentResourceHashSync(message)).toBe(expected);
    Object.assign(changed.descriptor, { unexpected: true });
    expect(() => contentResourceHashSync(changed)).toThrow(/exactly these fields/);
    expect(() => contentResourceHashSync(message, Uint8Array.of(1))).toThrow(/must not carry/);
    message.descriptor.content_identity = "invalid\ud800";
    expect(() => contentResourceHashSync(message)).toThrow();
    const restored = {
      ...message,
      descriptor: { ...message.descriptor, content_identity: "immutable-generation" },
    };
    expect(contentResourceHashSync(restored)).toBe(expected);
    for (let index = 0; index < 160; index++)
      contentResourceHashSync({
        ...content,
        descriptor: {
          ...restored.descriptor,
          content_identity: `eviction-${index}-${"x".repeat(10000)}`,
        },
      });
    expect(contentResourceHashSync(restored)).toBe(expected);
    expect(() => contentResourceHashSync(message)).toThrow();
  });
});
