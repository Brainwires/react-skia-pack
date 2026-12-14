"use client"

import {
  useEffect,
  useCallback,
  useState,
  forwardRef,
  useImperativeHandle,
  type CSSProperties,
  type ReactNode
} from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { useSkia } from "./skia-provider"
import { useSkiaSurface } from "./internal/use-skia-surface"
import { useIsDarkTheme } from "./internal/theme-store"
import { SkiaPlaceholder } from "./internal/placeholder"
import type { PointerEventData } from "./utils/interaction"
import { normalizePointerEvent } from "./utils/interaction"

export interface InteractionState {
  isHovering: boolean
  isPressed: boolean
  pointerPosition: { x: number; y: number } | null
  activePointerId: number | null
}

export interface SkiaInteractiveCanvasProps {
  width?: number
  height?: number
  className?: string
  style?: CSSProperties
  onDraw: (
    canvas: Canvas,
    ck: CanvasKit,
    width: number,
    height: number,
    typeface: Typeface | null,
    interactionState: InteractionState
  ) => void
  onPointerDown?: (e: PointerEventData) => void
  onPointerMove?: (e: PointerEventData) => void
  onPointerUp?: (e: PointerEventData) => void
  onPointerLeave?: () => void
  onWheel?: (e: WheelEvent, position: { x: number; y: number }) => void
  interactive?: boolean
  cursor?: string
  animate?: boolean
  id?: string
  tabIndex?: number
  role?: string
  "aria-label"?: string
  "aria-valuenow"?: number
  "aria-valuemin"?: number
  "aria-valuemax"?: number
  onKeyDown?: (e: React.KeyboardEvent) => void
  /** Replaces the default placeholder while CanvasKit is loading. */
  loadingFallback?: ReactNode
  /** Replaces the default placeholder when CanvasKit failed to load. */
  errorFallback?: ReactNode
}

export interface SkiaInteractiveCanvasRef {
  /** Schedules a redraw on the next animation frame. */
  redraw: () => void
  getCanvas: () => HTMLCanvasElement | null
}

export const SkiaInteractiveCanvas = forwardRef<
  SkiaInteractiveCanvasRef,
  SkiaInteractiveCanvasProps
>(function SkiaInteractiveCanvas(
  {
    width = 400,
    height = 300,
    className,
    style,
    onDraw,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerLeave,
    onWheel,
    interactive = true,
    cursor = "default",
    animate = false,
    id,
    tabIndex,
    role,
    "aria-label": ariaLabel,
    "aria-valuenow": ariaValueNow,
    "aria-valuemin": ariaValueMin,
    "aria-valuemax": ariaValueMax,
    onKeyDown,
    loadingFallback,
    errorFallback
  },
  ref
) {
  const { canvasKit, typeface, error, renderer, maxWebGLContexts } = useSkia()
  const isDark = useIsDarkTheme()

  const [interactionState, setInteractionState] = useState<InteractionState>({
    isHovering: false,
    isPressed: false,
    pointerPosition: null,
    activePointerId: null
  })

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number) => {
      onDraw(canvas, ck, w, h, typeface, interactionState)
    },
    [onDraw, typeface, interactionState]
  )

  const { canvasRef, canvasKey, requestRedraw } = useSkiaSurface({
    canvasKit,
    width,
    height,
    animate,
    renderer,
    maxWebGLContexts,
    onDraw: draw,
    name: "SkiaInteractiveCanvas"
  })

  // Redraw (never recreate) when the draw callback, typeface, interaction
  // state or theme changes. Pointer moves land here, coalesced per frame.
  useEffect(() => {
    requestRedraw()
  }, [draw, isDark, requestRedraw])

  // Expose imperative methods
  useImperativeHandle(ref, () => ({
    redraw: requestRedraw,
    getCanvas: () => canvasRef.current
  }), [requestRedraw, canvasRef])

  // Pointer event handlers
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!interactive || !canvasRef.current) return

      const normalized = normalizePointerEvent(e.nativeEvent, canvasRef.current)

      setInteractionState((prev) => ({
        ...prev,
        isPressed: true,
        pointerPosition: { x: normalized.x, y: normalized.y },
        activePointerId: e.pointerId
      }))

      // Capture pointer for drag operations
      canvasRef.current.setPointerCapture(e.pointerId)

      onPointerDown?.(normalized)
    },
    [interactive, onPointerDown, canvasRef]
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!interactive || !canvasRef.current) return

      const normalized = normalizePointerEvent(e.nativeEvent, canvasRef.current)

      setInteractionState((prev) => ({
        ...prev,
        isHovering: true,
        pointerPosition: { x: normalized.x, y: normalized.y }
      }))

      onPointerMove?.(normalized)
    },
    [interactive, onPointerMove, canvasRef]
  )

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!interactive || !canvasRef.current) return

      const normalized = normalizePointerEvent(e.nativeEvent, canvasRef.current)

      setInteractionState((prev) => ({
        ...prev,
        isPressed: false,
        activePointerId: null
      }))

      // Release pointer capture
      if (canvasRef.current.hasPointerCapture(e.pointerId)) {
        canvasRef.current.releasePointerCapture(e.pointerId)
      }

      onPointerUp?.(normalized)
    },
    [interactive, onPointerUp, canvasRef]
  )

  const handlePointerLeave = useCallback(() => {
    if (!interactive) return

    setInteractionState((prev) => ({
      ...prev,
      isHovering: false,
      pointerPosition: null
    }))

    onPointerLeave?.()
  }, [interactive, onPointerLeave])

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!interactive || !canvasRef.current || !onWheel) return

      const rect = canvasRef.current.getBoundingClientRect()
      const position = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      }

      onWheel(e.nativeEvent, position)
    },
    [interactive, onWheel, canvasRef]
  )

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
        Loading...
      </SkiaPlaceholder>
    )
  }

  return (
    <canvas
      key={canvasKey}
      ref={canvasRef}
      id={id}
      className={className}
      style={{
        width,
        height,
        cursor: interactive ? cursor : "default",
        touchAction: "none",
        ...style
      }}
      tabIndex={tabIndex}
      role={role}
      aria-label={ariaLabel}
      aria-valuenow={ariaValueNow}
      aria-valuemin={ariaValueMin}
      aria-valuemax={ariaValueMax}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onKeyDown={onKeyDown}
    />
  )
})

// Re-export interaction state type
export type { PointerEventData }
