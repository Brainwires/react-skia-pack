/**
 * Path utilities for Skia
 * Bezier curves, path operations, and path generation
 *
 * Since CanvasKit 0.41, `Path` objects are immutable. Incremental construction
 * goes through a `PathBuilder`; the `create*Path` / `*Path` generators below
 * return finished, immutable `Path` objects that the caller must `delete()`.
 */

import type { CanvasKit, Path, PathBuilder } from "canvaskit-wasm"
import type { Point } from "../utils/geometry"

// Create an empty path builder. Call `.detachAndDelete()` on it to obtain an
// immutable Path (which the caller must delete) and free the builder.
export function createPath(ck: CanvasKit): PathBuilder {
  return new ck.PathBuilder()
}

// Move to a point
export function moveTo(builder: PathBuilder, x: number, y: number): PathBuilder {
  builder.moveTo(x, y)
  return builder
}

// Line to a point
export function lineTo(builder: PathBuilder, x: number, y: number): PathBuilder {
  builder.lineTo(x, y)
  return builder
}

// Quadratic bezier curve
export function quadTo(
  builder: PathBuilder,
  cpx: number,
  cpy: number,
  x: number,
  y: number
): PathBuilder {
  builder.quadTo(cpx, cpy, x, y)
  return builder
}

// Cubic bezier curve
export function cubicTo(
  builder: PathBuilder,
  cp1x: number,
  cp1y: number,
  cp2x: number,
  cp2y: number,
  x: number,
  y: number
): PathBuilder {
  builder.cubicTo(cp1x, cp1y, cp2x, cp2y, x, y)
  return builder
}

// Close the current contour
export function closePath(builder: PathBuilder): PathBuilder {
  builder.close()
  return builder
}

// Create a path from an array of points
export function pathFromPoints(
  ck: CanvasKit,
  points: Point[],
  closed: boolean = false
): Path {
  const builder = new ck.PathBuilder()
  if (points.length === 0) return builder.detachAndDelete()

  builder.moveTo(points[0].x, points[0].y)
  for (let i = 1; i < points.length; i++) {
    builder.lineTo(points[i].x, points[i].y)
  }

  if (closed) builder.close()
  return builder.detachAndDelete()
}

// Create a smooth path through points using Catmull-Rom splines
export function smoothPathFromPoints(
  ck: CanvasKit,
  points: Point[],
  tension: number = 1,
  closed: boolean = false
): Path {
  const builder = new ck.PathBuilder()
  if (points.length < 2) return builder.detachAndDelete()

  if (points.length === 2) {
    builder.moveTo(points[0].x, points[0].y)
    builder.lineTo(points[1].x, points[1].y)
    return builder.detachAndDelete()
  }

  builder.moveTo(points[0].x, points[0].y)

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]

    // Catmull-Rom to Bezier conversion
    const cp1x = p1.x + ((p2.x - p0.x) / 6) * tension
    const cp1y = p1.y + ((p2.y - p0.y) / 6) * tension
    const cp2x = p2.x - ((p3.x - p1.x) / 6) * tension
    const cp2y = p2.y - ((p3.y - p1.y) / 6) * tension

    builder.cubicTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y)
  }

  if (closed) builder.close()
  return builder.detachAndDelete()
}

// Create a rounded polygon path
export function roundedPolygonPath(
  ck: CanvasKit,
  points: Point[],
  radius: number
): Path {
  const builder = new ck.PathBuilder()

  // Drop consecutive duplicate points (including last == first): a zero-length
  // edge would normalize to NaN.
  const pts: Point[] = []
  for (const p of points) {
    const last = pts[pts.length - 1]
    if (!last || last.x !== p.x || last.y !== p.y) pts.push(p)
  }
  while (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) {
    pts.pop()
  }
  points = pts
  if (points.length < 3) return builder.detachAndDelete()

  for (let i = 0; i < points.length; i++) {
    const prev = points[(i - 1 + points.length) % points.length]
    const curr = points[i]
    const next = points[(i + 1) % points.length]

    // Calculate vectors
    const v1 = { x: prev.x - curr.x, y: prev.y - curr.y }
    const v2 = { x: next.x - curr.x, y: next.y - curr.y }

    // Normalize
    const len1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y)
    const len2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y)
    v1.x /= len1
    v1.y /= len1
    v2.x /= len2
    v2.y /= len2

    // Calculate the corner radius (limited by edge lengths)
    const r = Math.max(0, Math.min(radius, len1 / 2, len2 / 2))

    // Start and end points of the arc
    const start = { x: curr.x + v1.x * r, y: curr.y + v1.y * r }
    const end = { x: curr.x + v2.x * r, y: curr.y + v2.y * r }

    if (i === 0) {
      builder.moveTo(start.x, start.y)
    } else {
      builder.lineTo(start.x, start.y)
    }

    // Use arc
    builder.arcToTangent(curr.x, curr.y, end.x, end.y, r)
  }

  builder.close()
  return builder.detachAndDelete()
}

// Create a wave path
export function wavePath(
  ck: CanvasKit,
  x: number,
  y: number,
  width: number,
  amplitude: number,
  frequency: number,
  phase: number = 0
): Path {
  const builder = new ck.PathBuilder()
  const steps = Math.ceil(width / 2) // 2 pixels per step

  builder.moveTo(x, y + amplitude * Math.sin(phase))

  for (let i = 1; i <= steps; i++) {
    const px = x + (i / steps) * width
    const py = y + amplitude * Math.sin(phase + (i / steps) * frequency * Math.PI * 2)
    builder.lineTo(px, py)
  }

  return builder.detachAndDelete()
}

// Create a zigzag path
export function zigzagPath(
  ck: CanvasKit,
  x: number,
  y: number,
  width: number,
  amplitude: number,
  segments: number
): Path {
  const builder = new ck.PathBuilder()
  segments = Math.floor(segments)

  builder.moveTo(x, y)
  if (!(segments > 0)) {
    // No segments: a straight line
    builder.lineTo(x + width, y)
    return builder.detachAndDelete()
  }
  const segmentWidth = width / segments

  for (let i = 0; i < segments; i++) {
    const px = x + (i + 0.5) * segmentWidth
    const py = y + (i % 2 === 0 ? amplitude : -amplitude)
    builder.lineTo(px, py)
  }

  builder.lineTo(x + width, y)
  return builder.detachAndDelete()
}

// Create a spiral path
export function spiralPath(
  ck: CanvasKit,
  cx: number,
  cy: number,
  startRadius: number,
  endRadius: number,
  turns: number,
  steps: number = 100
): Path {
  const builder = new ck.PathBuilder()
  steps = Math.max(1, Math.floor(steps) || 1)
  const angleStep = (turns * Math.PI * 2) / steps
  const radiusStep = (endRadius - startRadius) / steps

  for (let i = 0; i <= steps; i++) {
    const angle = i * angleStep
    const radius = startRadius + i * radiusStep
    const px = cx + radius * Math.cos(angle)
    const py = cy + radius * Math.sin(angle)

    if (i === 0) {
      builder.moveTo(px, py)
    } else {
      builder.lineTo(px, py)
    }
  }

  return builder.detachAndDelete()
}

// Create a heart shape path
export function heartPath(
  ck: CanvasKit,
  cx: number,
  cy: number,
  size: number
): Path {
  const builder = new ck.PathBuilder()
  const s = size / 2

  builder.moveTo(cx, cy + s * 0.3)

  // Left curve
  builder.cubicTo(
    cx - s * 0.5, cy - s * 0.3,
    cx - s, cy - s * 0.3,
    cx - s, cy + s * 0.1
  )
  builder.cubicTo(
    cx - s, cy + s * 0.6,
    cx, cy + s,
    cx, cy + s
  )

  // Right curve
  builder.cubicTo(
    cx, cy + s,
    cx + s, cy + s * 0.6,
    cx + s, cy + s * 0.1
  )
  builder.cubicTo(
    cx + s, cy - s * 0.3,
    cx + s * 0.5, cy - s * 0.3,
    cx, cy + s * 0.3
  )

  builder.close()
  return builder.detachAndDelete()
}

// Create an arrow path
export function arrowPath(
  ck: CanvasKit,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  headLength: number = 10,
  headWidth: number = 6
): Path {
  const builder = new ck.PathBuilder()

  // Calculate angle
  const angle = Math.atan2(y2 - y1, x2 - x1)

  // Arrow head: base sits headLength back from the tip, spanning headWidth
  const baseX = x2 - headLength * Math.cos(angle)
  const baseY = y2 - headLength * Math.sin(angle)
  const halfWidth = headWidth / 2
  const perpX = -Math.sin(angle) * halfWidth
  const perpY = Math.cos(angle) * halfWidth

  builder.moveTo(x1, y1)
  builder.lineTo(x2, y2)

  // Arrow head
  builder.moveTo(x2, y2)
  builder.lineTo(baseX + perpX, baseY + perpY)
  builder.moveTo(x2, y2)
  builder.lineTo(baseX - perpX, baseY - perpY)

  return builder.detachAndDelete()
}

// Create a rounded rectangle path
export function roundedRectPath(
  ck: CanvasKit,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number | [number, number, number, number]
): Path {
  const builder = new ck.PathBuilder()
  const r = typeof radius === "number"
    ? [radius, radius, radius, radius]
    : radius

  const [tl, tr, br, bl] = r

  builder.moveTo(x + tl, y)
  builder.lineTo(x + width - tr, y)
  if (tr > 0) builder.arcToTangent(x + width, y, x + width, y + tr, tr)
  builder.lineTo(x + width, y + height - br)
  if (br > 0) builder.arcToTangent(x + width, y + height, x + width - br, y + height, br)
  builder.lineTo(x + bl, y + height)
  if (bl > 0) builder.arcToTangent(x, y + height, x, y + height - bl, bl)
  builder.lineTo(x, y + tl)
  if (tl > 0) builder.arcToTangent(x, y, x + tl, y, tl)
  builder.close()

  return builder.detachAndDelete()
}

// Get path bounds
export function getPathBounds(path: Path): {
  x: number
  y: number
  width: number
  height: number
} {
  const bounds = path.getBounds()
  return {
    x: bounds[0],
    y: bounds[1],
    width: bounds[2] - bounds[0],
    height: bounds[3] - bounds[1]
  }
}

// Check if a point is inside a path
export function pointInPath(path: Path, x: number, y: number): boolean {
  return path.contains(x, y)
}

// Combine multiple paths (returns a new Path that must be deleted by caller;
// the input paths are not modified)
export function combinePaths(
  ck: CanvasKit,
  paths: Path[],
  operation: "union" | "intersect" | "difference" | "xor" = "union"
): Path {
  if (paths.length === 0) return new ck.Path()
  if (paths.length === 1) return paths[0].copy()

  const ops = {
    union: ck.PathOp.Union,
    intersect: ck.PathOp.Intersect,
    difference: ck.PathOp.Difference,
    xor: ck.PathOp.XOR
  }

  // Start with a copy of the first path
  let result = paths[0].copy()

  for (let i = 1; i < paths.length; i++) {
    // MakeFromOp() returns a new Path, or null if the operation failed.
    // (Path.makeCombined() is declared in the 0.42 typings but is not present
    // in the published canvaskit-wasm 0.42 builds, so use the static factory.)
    const next = ck.Path.MakeFromOp(result, paths[i], ops[operation])
    if (!next) {
      // If operation failed, return what we have so far
      break
    }
    result.delete()
    result = next
  }

  return result
}

// Transform a path (returns a new Path that must be deleted by caller)
export function transformPath(
  ck: CanvasKit,
  path: Path,
  matrix: number[]
): Path {
  const builder = new ck.PathBuilder(path)
  builder.transform(matrix)
  return builder.detachAndDelete()
}

// Dash a path: returns a new Path made of the "on" segments of the dash
// pattern (like PathEffect.MakeDash), which the caller must delete.
// `intervals` alternates on/off lengths and must have an even, non-zero
// length with a positive sum; otherwise an unmodified copy is returned.
export function dashPath(
  ck: CanvasKit,
  path: Path,
  intervals: number[],
  phase: number = 0
): Path {
  const total = intervals.reduce((sum, v) => sum + v, 0)
  if (
    intervals.length === 0 ||
    intervals.length % 2 !== 0 ||
    intervals.some((v) => !(v >= 0) || !Number.isFinite(v)) ||
    !(total > 0)
  ) {
    return path.copy()
  }

  // Native fast path for a simple on/off pattern
  if (intervals.length === 2) {
    return path.makeDashed(intervals[0], intervals[1], phase) ?? path.copy()
  }

  // General pattern: walk each contour and extract the "on" segments.
  // As with Skia's dash effect, the pattern restarts (at `phase`) per contour.
  const builder = new ck.PathBuilder()
  const iter = new ck.ContourMeasureIter(path, false, 1)
  try {
    const startPhase = ((phase % total) + total) % total
    for (let contour = iter.next(); contour; contour = iter.next()) {
      try {
        const length = contour.length()
        // Locate the interval containing startPhase
        let index = 0
        let offset = startPhase
        while (offset >= intervals[index]) {
          offset -= intervals[index]
          index = (index + 1) % intervals.length
        }
        let distance = 0
        let remaining = intervals[index] - offset
        while (distance < length) {
          const end = Math.min(length, distance + remaining)
          if (index % 2 === 0 && end > distance) {
            const segment = contour.getSegment(distance, end, true)
            builder.addPath(segment)
            segment.delete()
          }
          distance = end
          index = (index + 1) % intervals.length
          remaining = intervals[index]
        }
      } finally {
        contour.delete()
      }
    }
  } finally {
    iter.delete()
  }
  return builder.detachAndDelete()
}
