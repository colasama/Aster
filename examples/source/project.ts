import { fadeIn, instance, keys, project, scene, shape, text, tween } from "@aster/core";
import { dial } from "./dial";

const main = scene("main", {
  name: "Evening forecast",
  duration: 6,
  fps: 30,
  background: [0.03, 0.04, 0.14, 1],
  layers: [
    text("headline", {
      text: "BLUE HOUR",
      textStyle: { fontSize: 132, fontWeight: 800, tracking: 1 },
      position: [640, tween(580, 510, 0, 0.8)],
      opacity: fadeIn(),
    }),
    text("time", {
      text: "TOKYO    /    18:42",
      textStyle: { fontSize: 38, fontWeight: 500, tracking: 8 },
      position: [640, 650],
      color: [1, 0.86, 0.58, 1],
      opacity: keys([0.25, 0], [0.8, 100], [5.5, 100], [6, 0]),
    }),
    shape("horizon", {
      position: [640, 378],
      size: [740, 3],
      color: [0.62, 0.7, 0.94, 1],
      scale: [tween(0, 100, 0, 0.8), 100],
    }),
    instance("sunset", dial, {
      inPoint: 0.1,
      position: [1460, 540],
      rotation: keys([0, -30], [6, 60]),
    }),
  ],
});

export default project("blue-hour", {
  name: "Blue Hour",
  compositions: [main, dial],
});
