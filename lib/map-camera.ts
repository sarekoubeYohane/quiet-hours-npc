type Size = { width: number; height: number };
type Point = { x: number; y: number };
type Camera = Point & { scale: number };

export function fitMap(scene: Size, viewport: Size): Camera {
  const scale = Math.min(1, viewport.width / scene.width, viewport.height / scene.height);
  return { scale, x: (viewport.width - scene.width * scale) / 2, y: (viewport.height - scene.height * scale) / 2 };
}

// Keep small maps centered. For a larger map, stop panning when the edge meets the viewport.
function boundedOffset(offset: number, span: number, visible: number) {
  return span <= visible ? (visible - span) / 2 : Math.max(visible - span, Math.min(0, offset));
}

export const maxMapScale = 4;

// The point under the fingers follows their midpoint through both zooming and panning.
export function moveCamera(scene: Size, viewport: Size, camera: Camera, from: Point, to: Point, factor: number): Camera {
  const scale = Math.min(maxMapScale, Math.max(fitMap(scene, viewport).scale, camera.scale * factor));
  const ratio = scale / camera.scale;
  return {
    scale,
    x: boundedOffset(to.x - (from.x - camera.x) * ratio, scene.width * scale, viewport.width),
    y: boundedOffset(to.y - (from.y - camera.y) * ratio, scene.height * scale, viewport.height),
  };
}

