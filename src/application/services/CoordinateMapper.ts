export interface NormalizedPoint {
  x: number;
  y: number;
}

/**
 * Converts a normalized click point (sx, sy) inside the screen bounding box
 * of a CSS-rotated page (0, 90, 180, 270 deg clockwise) back into the page's
 * unrotated local normalized coordinate space (0..1 from top-left).
 */
export function screenToPageNormalized(
  sx: number,
  sy: number,
  rotationDegrees: number
): NormalizedPoint {
  const rot = ((rotationDegrees % 360) + 360) % 360;
  let x: number;
  let y: number;

  if (rot === 90) {
    x = sy;
    y = 1 - sx;
  } else if (rot === 180) {
    x = 1 - sx;
    y = 1 - sy;
  } else if (rot === 270) {
    x = 1 - sy;
    y = sx;
  } else {
    x = sx;
    y = sy;
  }

  return {
    x: Math.max(0.04, Math.min(0.84, x)),
    y: Math.max(0.04, Math.min(0.9, y)),
  };
}
