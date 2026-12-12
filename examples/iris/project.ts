import { keys, layer, project, scene, shape, text } from "@aster/core";

const duration = 10;
const drift = (from: number, to: number) =>
  keys([0, from, [0.42, 0, 0.58, 1]], [5, to, [0.42, 0, 0.58, 1]], [duration, from]);

const iris = scene("iris", {
  name: "Iris",
  width: 1920,
  height: 1080,
  fps: 60,
  duration,
  background: [0.003, 0.002, 0.008, 1],
  layers: [
    text("wordmark", {
      name: "ASTER",
      text: "ASTER",
      size: [790, 340],
      position: [126, drift(520, 500)],
      anchor: [0, 170],
      color: [0.9, 0.89, 1, 1],
      opacity: drift(100, 91),
      textStyle: {
        fontFamily: "Helvetica Neue, Arial, sans-serif",
        alignment: "left",
        fontWeight: 400,
        fontSize: 178,
        tracking: -6,
        leading: 260,
      },
      effects: [
        {
          id: "pearl",
          name: "Exposure",
          type: "exposure",
          enabled: true,
          parameters: { exposure: 0.12 },
        },
      ],
    }),
    text("edition", {
      name: "Iris · 01",
      text: "IRIS   —   01",
      size: [490, 82],
      anchor: [0, 41],
      position: [139, 656],
      color: [0.66, 0.64, 0.91, 1],
      textStyle: { alignment: "left", fontSize: 25, tracking: 8, leading: 40, fontWeight: 500 },
    }),
    ...Array.from({ length: 4 }, (_, i) =>
      shape(`ray-${i}`, {
        name: `Prism ${i + 1}`,
        position: [1440, 540],
        size: [68, 8],
        scale: [drift(100, 72), drift(100, 72)],
        rotation: keys([0, i * 45], [duration, i * 45 + 360]),
        color: [0.76, 0.69, 1, 1],
        shape: { roundness: 5, fillMode: "linear", gradientColor: [0.99, 0.55, 0.46, 1] },
      }),
    ),
    shape("hairline", {
      name: "Horizon",
      size: [225, 2],
      anchor: [0, 1],
      position: [449, 656],
      color: [0.68, 0.55, 1, 0.9],
      shape: { fillMode: "linear", gradientColor: [0.96, 0.45, 0.52, 0.2] },
      scale: [drift(100, 48), 100],
    }),
    layer("bloom", {
      kind: "solid",
      name: "Iris Silk",
      color: [0.004, 0.003, 0.015, 1],
      effects: [
        {
          type: "iris-silk",
          name: "Iris Silk",
          id: "silk",
          enabled: true,
          parameters: {
            phase: 18,
            scale: 123,
            centerX: 75,
            centerY: 50,
            folds: 100,
            fibers: 100,
            cool: 0x5236ff,
            warm: 0xff734d,
            blend: 100,
          },
          parameterKeyframes: {
            phase: [
              { id: "open", time: 0, value: 18, interpolation: "linear" },
              { id: "close", time: duration, value: 378, interpolation: "linear" },
            ],
          },
        },
      ],
    }),
  ],
});

export default project("aster-iris", { name: "Iris", compositions: [iris] });
