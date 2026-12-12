import { describe, expect, it } from "vitest";
import { parseGltfAsset } from "./gltf";

describe("bounded glTF mesh import", () => {
  it("keeps accessors inside their declared buffer view", () => {
    const binary = triangleBinary();
    const document = triangleDocument(
      `data:application/octet-stream;base64,${btoa(String.fromCharCode(...binary))}`,
    );
    document.bufferViews[0].byteLength = 8;
    const encoded = new TextEncoder().encode(JSON.stringify(document));

    expect(() => parseGltfAsset(encoded.buffer, "truncated.gltf")).toThrow(
      "glTF accessor exceeds its buffer view bounds",
    );
  });

  it("rejects external and non-zero UV-set material textures", () => {
    const binary = triangleBinary();
    const base = triangleDocument(
      `data:application/octet-stream;base64,${btoa(String.fromCharCode(...binary))}`,
    );
    const document = {
      ...base,
      images: [{ uri: "texture.png" }],
      textures: [{ source: 0 }],
      materials: [
        {
          ...base.materials[0],
          pbrMetallicRoughness: {
            ...base.materials[0].pbrMetallicRoughness,
            baseColorTexture: { index: 0, texCoord: 1 },
          },
        },
      ],
    };
    const encoded = new TextEncoder().encode(JSON.stringify(document));

    expect(() => parseGltfAsset(encoded.buffer, "external.gltf")).toThrow(
      "Only glTF TEXCOORD_0 material textures are supported",
    );
  });
});

function triangleBinary(): Uint8Array {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);
  const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  positions.forEach((value, index) => {
    view.setFloat32(index * 4, value, true);
  });
  [0, 1, 2].forEach((value, index) => {
    view.setUint16(36 + index * 2, value, true);
  });
  return new Uint8Array(buffer);
}

function triangleDocument(uri: string | undefined) {
  return {
    asset: { version: "2.0" },
    buffers: [{ byteLength: 44, ...(uri ? { uri } : {}) }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [0.2, 0.4, 0.8, 0.35],
          metallicFactor: 0.7,
          roughnessFactor: 0.25,
        },
        emissiveFactor: [0.1, 0.3, 0.2],
        alphaMode: "BLEND",
        alphaCutoff: 0.4,
      },
    ],
    meshes: [
      { name: "Triangle", primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] },
    ],
  };
}
