import type { Canvas, CanvasKit, Surface } from "canvaskit-wasm"

export type DrawCallback = (
  canvas: Canvas,
  ck: CanvasKit,
  width: number,
  height: number
) => void

/**
 * Draws one frame into `surface`, scaled for the device pixel ratio.
 *
 * The user callback runs between `save()` and `restoreToCount()` so a
 * throwing (or unbalanced) callback cannot leave the canvas matrix / clip
 * stack dirty for the next frame, and the surface is always flushed. Errors
 * are reported through `onError` instead of propagating, so a bad frame never
 * kills an animation loop.
 *
 * Kept free of React so it can be exercised directly against the Node build
 * of CanvasKit.
 */
export function drawFrame(
  ck: CanvasKit,
  surface: Surface,
  dpr: number,
  width: number,
  height: number,
  draw: DrawCallback,
  onError: (stage: "draw" | "flush", error: unknown) => void
): void {
  let canvas: Canvas
  try {
    canvas = surface.getCanvas()
  } catch (error) {
    onError("flush", error)
    return
  }

  let saveCount = -1
  try {
    saveCount = canvas.save()
    canvas.scale(dpr, dpr)
    draw(canvas, ck, width, height)
  } catch (error) {
    onError("draw", error)
  } finally {
    try {
      if (saveCount >= 0) canvas.restoreToCount(saveCount)
      surface.flush()
    } catch (error) {
      onError("flush", error)
    }
  }
}
