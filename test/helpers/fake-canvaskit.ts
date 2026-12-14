/* eslint-disable @typescript-eslint/no-explicit-any */
// Minimal stand-ins for running draw callbacks under jsdom, where the real
// CanvasKit is not loaded. Every CanvasKit member is a callable / constructible
// no-op; the canvas records its calls so tests can inspect what was drawn.
import type { Canvas, CanvasKit } from "canvaskit-wasm"
import type { CanvasCall } from "./instrument"

function deepNoop(): any {
  const fn = function () {}
  return new Proxy(fn, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => 0
      if (prop === "isDeleted") return () => false
      if (prop === "then") return undefined // not a thenable
      return deepNoop()
    },
    apply: () => deepNoop(),
    construct: () => deepNoop()
  })
}

export function createFakeCanvasKit(): CanvasKit {
  return deepNoop() as CanvasKit
}

export function createRecordingCanvas(calls: CanvasCall[] = []): { canvas: Canvas; calls: CanvasCall[] } {
  const canvas = new Proxy({} as any, {
    get(_t, prop) {
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), args })
        return prop === "save" || prop === "getSaveCount" ? 1 : undefined
      }
    }
  })
  return { canvas, calls }
}
