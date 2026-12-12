/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CanvasKit, Typeface } from "canvaskit-wasm"
import { createTracker, instrumentCanvas, instrumentCanvasKit, type CanvasCall, type FactoryCall } from "./instrument"

export interface DrawResult {
  error: unknown
  /** Non-finite numeric arguments seen (deduplicated). */
  violations: string[]
  /** CanvasKit objects created during the frame and never deleted, by kind. */
  leaks: Record<string, number>
  /** Number of CanvasKit objects created during the frame. */
  created: number
  calls: CanvasCall[]
  factoryCalls: FactoryCall[]
  /** Text of every TextBlob created during the frame. */
  texts: string[]
  width: number
  height: number
}

/**
 * Runs a captured `onDraw` once on a real CanvasKit raster surface sized like
 * the canvas, with instrumentation. Extra arguments (e.g. an interaction
 * state) are passed after the typeface.
 */
export function runDraw(
  ck: CanvasKit,
  props: any,
  typeface: Typeface | null,
  ...extra: unknown[]
): DrawResult {
  const width = props.width ?? 400
  const height = props.height ?? 300
  const surface = ck.MakeSurface(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)))
  if (!surface) throw new Error(`MakeSurface(${width}, ${height}) failed`)
  const tracker = createTracker()
  const calls: CanvasCall[] = []
  let error: unknown = null
  try {
    const canvas = instrumentCanvas(surface.getCanvas(), tracker, calls)
    props.onDraw(canvas, instrumentCanvasKit(ck, tracker), width, height, typeface, ...extra)
    surface.flush()
  } catch (e) {
    error = e
  }
  const result: DrawResult = {
    error,
    violations: [...new Set(tracker.violations)],
    leaks: tracker.leaks(),
    created: Object.values(tracker.counts).reduce((a, b) => a + b, 0),
    calls,
    factoryCalls: tracker.factoryCalls,
    texts: tracker.factoryCalls
      .filter((c) => c.kind === "TextBlob" && c.method === "MakeFromText")
      .map((c) => String(c.args[0])),
    width,
    height
  }
  tracker.cleanup()
  surface.delete()
  return result
}
