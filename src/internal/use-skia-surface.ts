"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import type { CanvasKit, GrDirectContext, Surface } from "canvaskit-wasm"
import type { SkiaRenderer } from "../skia-provider"
import { acquireWebGL, liveWebGLCount } from "./webgl-budget"
import { useDevicePixelRatio } from "./use-device-pixel-ratio"
import { drawFrame, type DrawCallback } from "./draw-frame"

export type SurfaceBackend = "webgl" | "software"

export interface UseSkiaSurfaceOptions {
  canvasKit: CanvasKit | null
  /** Logical (CSS pixel) width of the canvas. */
  width: number
  /** Logical (CSS pixel) height of the canvas. */
  height: number
  /** Run a continuous requestAnimationFrame loop. */
  animate: boolean
  renderer: SkiaRenderer
  maxWebGLContexts: number
  /**
   * Latest draw callback. Stored in a ref, so a new identity never recreates
   * the surface; call `requestRedraw` (or let the loop pick it up) instead.
   */
  onDraw: DrawCallback
  /** Component name used as the prefix for console diagnostics. */
  name: string
}

export interface UseSkiaSurfaceResult {
  /** Attach to the `<canvas>` element. */
  canvasRef: RefObject<HTMLCanvasElement | null>
  /**
   * Pass as `key` on the `<canvas>`. Bumped when a fresh element is required
   * (switching WebGL -> software, or after a WebGL context loss), because a
   * canvas that has ever had a WebGL context can no longer hand out a 2D one.
   */
  canvasKey: number
  /** Schedule a redraw on the next animation frame (coalesced). */
  requestRedraw: () => void
}

interface ActiveSurface {
  surface: Surface
  backend: SurfaceBackend
  canvas: HTMLCanvasElement
  width: number
  height: number
  dpr: number
  /** Idempotent. `lost` = the WebGL context was lost, abandon before freeing. */
  dispose: (lost: boolean) => void
}

interface BoundElement {
  canvas: HTMLCanvasElement
  backend: SurfaceBackend
}

const WEBGL_OPTIONS = {
  // Lets `canvas.toDataURL()` capture the last frame (see utils/screenshot).
  preserveDrawingBuffer: 1,
  antialias: 0
}

/**
 * Frees a surface. `dispose()` also frees the malloc'd pixel buffer behind a
 * software surface (plain `delete()` leaks it in canvaskit-wasm 0.40).
 */
function disposeSurface(surface: Surface) {
  if (typeof surface.dispose === "function") {
    surface.dispose()
  } else {
    surface.delete()
  }
}

interface WebGLAttempt {
  surface: Surface | null
  /**
   * True once a WebGL context exists on the canvas, even if the surface could
   * not be created on top of it. Such a canvas can never host a 2D context
   * again, so a software fallback needs a fresh element.
   */
  contextCreated: boolean
  dispose: (lost: boolean) => void
}

const noopDispose = () => {}

/**
 * Explicit three-step WebGL surface creation so every native object is owned
 * here and can be freed: the GL context handle (`deleteContext`), the
 * GrDirectContext (`delete`) and the Surface (`dispose`). CanvasKit's
 * `MakeWebGLCanvasSurface` helper hides the first two (leaking the
 * GrDirectContext wrapper) and replaces the DOM node on failure, which does
 * not play well with React-managed elements.
 */
function tryCreateWebGLSurface(ck: CanvasKit, canvas: HTMLCanvasElement): WebGLAttempt {
  let handle = 0
  try {
    handle = ck.GetWebGLContext(canvas, WEBGL_OPTIONS)
  } catch {
    handle = 0
  }
  if (!handle || handle < 0) {
    return { surface: null, contextCreated: false, dispose: noopDispose }
  }

  let grContext: GrDirectContext | null = null
  try {
    grContext = ck.MakeWebGLContext(handle)
  } catch {
    grContext = null
  }
  if (!grContext) {
    safely(() => ck.deleteContext(handle))
    return { surface: null, contextCreated: true, dispose: noopDispose }
  }

  let surface: Surface | null = null
  try {
    surface = ck.MakeOnScreenGLSurface(grContext, canvas.width, canvas.height, ck.ColorSpace.SRGB)
  } catch {
    surface = null
  }
  if (!surface) {
    const gr = grContext
    safely(() => gr.delete())
    safely(() => ck.deleteContext(handle))
    return { surface: null, contextCreated: true, dispose: noopDispose }
  }

  const gr = grContext
  const created = surface
  let disposed = false
  const dispose = (lost: boolean) => {
    if (disposed) return
    disposed = true
    if (lost) {
      // The GL objects are gone with the context; tell Skia not to touch them.
      safely(() => gr.releaseResourcesAndAbandonContext())
    }
    safely(() => disposeSurface(created))
    safely(() => gr.delete())
    safely(() => ck.deleteContext(handle))
  }

  return { surface, contextCreated: true, dispose }
}

function tryCreateSoftwareSurface(ck: CanvasKit, canvas: HTMLCanvasElement): Surface | null {
  try {
    return ck.MakeSWCanvasSurface(canvas)
  } catch {
    return null
  }
}

/**
 * Hands the browser-level WebGL context back immediately instead of waiting
 * for the detached canvas to be garbage collected. Only called for elements
 * that have left the document.
 */
function loseWebGLContext(canvas: HTMLCanvasElement) {
  safely(() => {
    // getContext() with the type that already exists returns the existing
    // context; asking for the other type returns null without creating one.
    const gl =
      (canvas.getContext("webgl2") as WebGL2RenderingContext | null) ??
      (canvas.getContext("webgl") as WebGLRenderingContext | null)
    const ext = gl?.getExtension("WEBGL_lose_context")
    ext?.loseContext()
  })
}

function safely(fn: () => void) {
  try {
    fn()
  } catch {
    // Native object may already be gone (e.g. after a context loss).
  }
}

function chooseBackend(
  renderer: SkiaRenderer,
  softwareOnly: boolean,
  prior: SurfaceBackend | null,
  maxWebGLContexts: number
): SurfaceBackend {
  if (softwareOnly || renderer === "software") return "software"
  if (renderer === "webgl") return "webgl"
  // "auto": a canvas element keeps the backend it was first bound with; a
  // new element gets WebGL while the budget allows.
  if (prior) return prior
  return liveWebGLCount() < maxWebGLContexts ? "webgl" : "software"
}

/**
 * Owns the CanvasKit surface behind a `<canvas>`.
 *
 * - The surface is created/destroyed only when (canvasKit, canvas element,
 *   width, height, devicePixelRatio, renderer settings) change. Draw-callback
 *   identity, theme and interaction state never touch the surface.
 * - Redraws are coalesced through requestAnimationFrame; `animate` keeps a
 *   continuous loop running.
 * - Picks WebGL or the software rasterizer per the provider's renderer policy
 *   and the page-wide WebGL budget, falls back on failure, and survives
 *   `webglcontextlost` by remounting the canvas in software mode.
 * - Every acquired WebGL budget slot is released exactly once (unmount,
 *   resize recreation, context loss), including under StrictMode's
 *   double-invoked effects.
 */
export function useSkiaSurface({
  canvasKit,
  width,
  height,
  animate,
  renderer,
  maxWebGLContexts,
  onDraw,
  name
}: UseSkiaSurfaceOptions): UseSkiaSurfaceResult {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [canvasKey, setCanvasKey] = useState(0)
  const dpr = useDevicePixelRatio()

  const surfaceRef = useRef<ActiveSurface | null>(null)
  const boundRef = useRef<BoundElement | null>(null)
  const softwareOnlyRef = useRef(false)
  const rafRef = useRef<number | null>(null)
  const drawErrorLoggedRef = useRef(false)
  const surfaceErrorLoggedRef = useRef(false)

  // Latest values for use inside stable callbacks / rAF.
  const canvasKitRef = useRef(canvasKit)
  canvasKitRef.current = canvasKit
  const onDrawRef = useRef(onDraw)
  onDrawRef.current = onDraw
  const animateRef = useRef(animate)
  animateRef.current = animate
  const nameRef = useRef(name)
  nameRef.current = name

  const handleDrawError = useCallback((stage: "draw" | "flush", error: unknown) => {
    if (drawErrorLoggedRef.current) return
    drawErrorLoggedRef.current = true
    const what = stage === "draw" ? "onDraw threw" : "surface flush failed"
    console.error(
      `[${nameRef.current}] ${what}; further errors from this instance are suppressed.`,
      error
    )
  }, [])

  const paint = useCallback(() => {
    const active = surfaceRef.current
    const ck = canvasKitRef.current
    if (!active || !ck) return
    drawFrame(
      ck,
      active.surface,
      active.dpr,
      active.width,
      active.height,
      onDrawRef.current,
      handleDrawError
    )
  }, [handleDrawError])

  const cancelFrame = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const requestRedraw = useCallback(() => {
    if (rafRef.current !== null) return
    if (typeof requestAnimationFrame !== "function") return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      paint()
      if (animateRef.current && surfaceRef.current) {
        requestRedraw()
      }
    })
  }, [paint])

  const remountCanvas = useCallback(() => {
    setCanvasKey((key) => key + 1)
  }, [])

  // Surface lifecycle.
  useEffect(() => {
    const ck = canvasKit
    const canvas = canvasRef.current
    if (!ck || !canvas) return

    const pixelWidth = Math.max(0, Math.round(width * dpr))
    const pixelHeight = Math.max(0, Math.round(height * dpr))
    if (pixelWidth === 0 || pixelHeight === 0) return

    canvas.width = pixelWidth
    canvas.height = pixelHeight

    const bound = boundRef.current
    const prior = bound && bound.canvas === canvas ? bound.backend : null
    let backend = chooseBackend(renderer, softwareOnlyRef.current, prior, maxWebGLContexts)

    if (prior && prior !== backend) {
      // A canvas is committed to its first context type; get a fresh element.
      // This one is about to be discarded, so hand its GL context back now.
      if (prior === "webgl") loseWebGLContext(canvas)
      remountCanvas()
      return
    }

    let active: ActiveSurface | null = null

    if (backend === "webgl") {
      const attempt = tryCreateWebGLSurface(ck, canvas)
      if (attempt.surface) {
        const release = acquireWebGL()
        active = {
          surface: attempt.surface,
          backend: "webgl",
          canvas,
          width,
          height,
          dpr,
          dispose: (lost) => {
            attempt.dispose(lost)
            release()
          }
        }
      } else if (attempt.contextCreated) {
        // WebGL context exists but Skia could not use it; this element can no
        // longer host a 2D context, so fall back to software on a new one.
        if (!surfaceErrorLoggedRef.current) {
          surfaceErrorLoggedRef.current = true
          console.warn(`[${nameRef.current}] WebGL surface creation failed; using software rendering.`)
        }
        softwareOnlyRef.current = true
        loseWebGLContext(canvas)
        remountCanvas()
        return
      } else {
        // No WebGL context was created (browser refused). The element is still
        // untouched, so the software rasterizer can use it directly.
        backend = "software"
      }
    }

    if (backend === "software") {
      if (!canvas.getContext("2d")) {
        if (!surfaceErrorLoggedRef.current) {
          surfaceErrorLoggedRef.current = true
          console.error(`[${nameRef.current}] Canvas cannot provide a 2D context; nothing will be drawn.`)
        }
        return
      }
      const surface = tryCreateSoftwareSurface(ck, canvas)
      if (!surface) {
        if (!surfaceErrorLoggedRef.current) {
          surfaceErrorLoggedRef.current = true
          console.error(`[${nameRef.current}] Failed to create a software surface; nothing will be drawn.`)
        }
        return
      }
      let disposed = false
      active = {
        surface,
        backend: "software",
        canvas,
        width,
        height,
        dpr,
        dispose: () => {
          if (disposed) return
          disposed = true
          safely(() => disposeSurface(surface))
        }
      }
    }

    if (!active) return
    const current = active

    boundRef.current = { canvas, backend: current.backend }
    surfaceRef.current = current

    const onContextLost = (event: Event) => {
      event.preventDefault()
      if (surfaceRef.current !== current) return
      surfaceRef.current = null
      cancelFrame()
      current.dispose(true)
      console.warn(`[${nameRef.current}] WebGL context lost; switching this canvas to software rendering.`)
      // Never retry WebGL on this instance, so a flaky GPU cannot loop us.
      softwareOnlyRef.current = true
      remountCanvas()
    }
    if (current.backend === "webgl") {
      canvas.addEventListener("webglcontextlost", onContextLost)
    }

    // First frame synchronously, so the surface is never shown blank.
    paint()
    if (animateRef.current) requestRedraw()

    return () => {
      canvas.removeEventListener("webglcontextlost", onContextLost)
      cancelFrame()
      if (surfaceRef.current === current) surfaceRef.current = null
      current.dispose(false)

      // React removes DOM nodes before running passive cleanups, so a
      // disconnected canvas means unmount / remount (not a resize or a
      // StrictMode re-run). Only then give the browser its context back.
      if (!canvas.isConnected) {
        if (current.backend === "webgl") loseWebGLContext(canvas)
        if (boundRef.current?.canvas === canvas) boundRef.current = null
      }
    }
  }, [
    canvasKit,
    canvasKey,
    width,
    height,
    dpr,
    renderer,
    maxWebGLContexts,
    paint,
    requestRedraw,
    cancelFrame,
    remountCanvas
  ])

  // Start the loop when animation is enabled; it stops itself when
  // `animateRef` is false at the end of a frame.
  useEffect(() => {
    if (animate) requestRedraw()
  }, [animate, requestRedraw])

  // Safety net for a loop that was started before any surface existed.
  useEffect(() => cancelFrame, [cancelFrame])

  return { canvasRef, canvasKey, requestRedraw }
}
