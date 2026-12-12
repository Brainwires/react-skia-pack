"use client"

import {
  useRef,
  useEffect,
  useCallback,
  type CSSProperties,
  type ReactNode
} from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { useSkia } from "./skia-provider"
import { useSkiaSurface } from "./internal/use-skia-surface"
import { useIsDarkTheme } from "./internal/theme-store"
import { SkiaPlaceholder } from "./internal/placeholder"

export interface SkiaCanvasProps {
  width?: number
  height?: number
  className?: string
  style?: CSSProperties
  onDraw: (canvas: Canvas, ck: CanvasKit, width: number, height: number, typeface: Typeface | null) => void
  animate?: boolean
  id?: string
  /**
   * ARIA role for the canvas element.
   * @default "img"
   */
  role?: string
  /** Accessible description of what the canvas shows. */
  "aria-label"?: string
  /** Replaces the default placeholder while CanvasKit is loading. */
  loadingFallback?: ReactNode
  /** Replaces the default placeholder when CanvasKit failed to load. */
  errorFallback?: ReactNode
}

export function SkiaCanvas({
  width = 400,
  height = 300,
  className,
  style,
  onDraw,
  animate = false,
  id,
  role = "img",
  "aria-label": ariaLabel,
  loadingFallback,
  errorFallback
}: SkiaCanvasProps) {
  const { canvasKit, typeface, error, renderer, maxWebGLContexts } = useSkia()
  const isDark = useIsDarkTheme()

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number) => {
      onDraw(canvas, ck, w, h, typeface)
    },
    [onDraw, typeface]
  )

  const { canvasRef, canvasKey, requestRedraw } = useSkiaSurface({
    canvasKit,
    width,
    height,
    animate,
    renderer,
    maxWebGLContexts,
    onDraw: draw,
    name: "SkiaCanvas"
  })

  // Redraw (never recreate) when the draw callback, typeface or theme changes.
  useEffect(() => {
    requestRedraw()
  }, [draw, isDark, requestRedraw])

  if (!canvasKit) {
    if (error) {
      if (errorFallback !== undefined) return <>{errorFallback}</>
      return (
        <SkiaPlaceholder width={width} height={height} className={className} style={style} isDark={isDark}>
          Failed to load graphics engine
        </SkiaPlaceholder>
      )
    }
    if (loadingFallback !== undefined) return <>{loadingFallback}</>
    return (
      <SkiaPlaceholder width={width} height={height} className={className} style={style} isDark={isDark} busy>
        Loading chart...
      </SkiaPlaceholder>
    )
  }

  return (
    <canvas
      key={canvasKey}
      ref={canvasRef}
      id={id}
      className={className}
      role={role}
      aria-label={ariaLabel}
      style={{
        width,
        height,
        ...style
      }}
    />
  )
}

// Hook for manual redraws
export function useSkiaRedraw() {
  const { canvasKit } = useSkia()
  const redrawCallbacks = useRef<Set<() => void>>(new Set())

  const registerRedraw = useCallback((callback: () => void) => {
    redrawCallbacks.current.add(callback)
    return () => {
      redrawCallbacks.current.delete(callback)
    }
  }, [])

  const triggerRedraw = useCallback(() => {
    redrawCallbacks.current.forEach((cb) => cb())
  }, [])

  return { canvasKit, registerRedraw, triggerRedraw }
}
