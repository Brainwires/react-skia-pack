/* eslint-disable @typescript-eslint/no-explicit-any */
// Test doubles for src/skia-canvas and src/skia-interactive-canvas. Instead of
// creating a CanvasKit surface they record the props they receive (most
// importantly `onDraw`) so a test can run the draw callback against a real
// (or fake) CanvasKit canvas.
//
// Usage in a test file:
//   vi.mock("../src/skia-canvas", () => import("./helpers/canvas-stubs"))
//   vi.mock("../src/skia-interactive-canvas", () => import("./helpers/canvas-stubs"))
import { createElement, forwardRef } from "react"

export interface CapturedCanvas {
  kind: "SkiaCanvas" | "SkiaInteractiveCanvas"
  props: any
}

export const captured: CapturedCanvas[] = []

export function resetCaptured(): void {
  captured.length = 0
}

/** Most recent props passed to a stubbed canvas of `kind` (default: any). */
export function lastCaptured(kind?: CapturedCanvas["kind"]): CapturedCanvas | undefined {
  for (let i = captured.length - 1; i >= 0; i--) {
    if (!kind || captured[i].kind === kind) return captured[i]
  }
  return undefined
}

export function SkiaCanvas(props: any) {
  captured.push({ kind: "SkiaCanvas", props })
  return createElement("canvas", {
    role: props.role ?? "img",
    "aria-label": props["aria-label"],
    "data-width": props.width,
    "data-height": props.height
  })
}

export function useSkiaRedraw() {
  return { canvasKit: null, registerRedraw: () => () => {}, triggerRedraw: () => {} }
}

export const SkiaInteractiveCanvas = forwardRef(function SkiaInteractiveCanvas(props: any, _ref) {
  captured.push({ kind: "SkiaInteractiveCanvas", props })
  return createElement("canvas", { role: props.role, tabIndex: props.tabIndex })
})
