/**
 * Utility for capturing Skia canvas elements as PNG images.
 * Used to generate static preview images for the charts/widgets navigation hubs.
 *
 * WebGL-backed canvases are created with `preserveDrawingBuffer`, so
 * `toDataURL()` returns the last drawn frame instead of a blank image.
 */

import type { RefObject } from "react"

/**
 * What `downloadCanvasAsImage` accepts: a canvas element, any element that
 * contains a canvas, or a React ref to either.
 */
export type CanvasScreenshotTarget =
  | HTMLCanvasElement
  | HTMLElement
  | RefObject<HTMLElement | null>

function resolveCanvas(target: CanvasScreenshotTarget): HTMLCanvasElement | null {
  const element =
    typeof HTMLElement !== "undefined" && target instanceof HTMLElement
      ? target
      : (target as RefObject<HTMLElement | null>).current

  if (!element) return null
  if (typeof HTMLCanvasElement !== "undefined" && element instanceof HTMLCanvasElement) {
    return element
  }
  return element.querySelector("canvas")
}

/**
 * Downloads a canvas as a PNG image.
 *
 * @param target - The canvas element itself, a container element holding the
 *   canvas, or a React ref to either (our chart/widget components don't
 *   expose canvas IDs, so a container ref is the usual choice)
 * @param filename - Name for the downloaded file (without extension)
 */
export function downloadCanvasAsImage(
  target: CanvasScreenshotTarget,
  filename: string
): void {
  const isRef = !(typeof HTMLElement !== "undefined" && target instanceof HTMLElement)
  if (isRef && !(target as RefObject<HTMLElement | null>).current) {
    console.warn("[downloadCanvasAsImage] Container ref is null")
    return
  }

  const canvas = resolveCanvas(target)
  if (!canvas) {
    console.warn("[downloadCanvasAsImage] No canvas found in container")
    return
  }

  try {
    const dataUrl = canvas.toDataURL("image/png")
    const link = document.createElement("a")
    link.download = `${filename}.png`
    link.href = dataUrl
    link.click()
  } catch (error) {
    console.error("[downloadCanvasAsImage] Failed to capture canvas:", error)
  }
}
