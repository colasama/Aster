import { delay, fadeIn, scene, shape, stagger, tween } from "@aster/core";

const reveal = fadeIn(0, 0.35);

function tick(index: number, start: number) {
  const degrees = index * 7.5;
  const angle = (degrees * Math.PI) / 180;
  const major = degrees % 45 === 0;
  return shape(`tick-${degrees}`, {
    name: `${degrees}°`,
    size: major ? [6, 46] : [3, 20],
    shape: { roundness: 3 },
    position: [320 + Math.sin(angle) * 290, 320 - Math.cos(angle) * 290],
    rotation: degrees,
    color: major ? [1, 0.86, 0.58, 1] : [0.62, 0.7, 0.94, 0.62],
    opacity: delay(reveal, start),
    scale: [100, tween(0, 100, start, 0.55)],
  });
}

export const dial = scene("dial", {
  width: 640,
  height: 640,
  duration: 6,
  background: [0, 0, 0, 0],
  layers: [
    ...stagger(48, 1 / 72, tick, 0.1),
    shape("sun", {
      size: [420, 420],
      shape: {
        kind: "ellipse",
        fillMode: "linear",
        gradientColor: [0.44, 0.21, 0.66, 1],
        gradientAngle: 80,
      },
      color: [1, 0.62, 0.32, 1],
      scale: [tween(0, 100, 0.2, 1.1), tween(0, 100, 0.2, 1.1)],
    }),
  ],
});
