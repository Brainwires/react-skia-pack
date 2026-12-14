"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import {
  SkiaInteractiveCanvas,
  type InteractionState,
  type PointerEventData
} from "../skia-interactive-canvas"
import { createColor, getThemeColors, detectDarkMode, type ColorTuple } from "../utils/colors"
import { drawArcRing, drawLine } from "../primitives/shapes"
import { drawText, createFont } from "../primitives/text"
import { easing } from "../utils/animation"
import { useAnimation } from "../utils/animation-hooks"
import { degreesToRadians } from "../utils/math"
import { clamp, polarToCartesian } from "../utils/geometry"
import {
  DEFAULT_ACCENT,
  drawFocusRingCircle,
  formatInteger,
  pointerAngle,
  pointerToKnobAngle,
  snapToStep,
  useFocusVisible,
  valueToRatio,
  widgetLabel
} from "./widget-utils"

export interface SkiaKnobProps {
  value: number
  min?: number
  max?: number
  step?: number
  onChange?: (value: number) => void
  onChangeEnd?: (value: number) => void
  size?: number
  className?: string
  disabled?: boolean
  showValue?: boolean
  showTicks?: boolean
  tickCount?: number
  startAngle?: number // In degrees
  endAngle?: number // In degrees
  color?: ColorTuple
  trackColor?: ColorTuple
  indicatorColor?: ColorTuple
  /**
   * Interaction mode for adjusting the knob value:
   * - "angular": Drag around the knob center like turning a real dial
   * - "vertical": Drag up/down to adjust (simple but disconnected from visual)
   * - "hybrid": Angular when near knob, vertical when dragged far (Ableton/FL Studio style)
   * - "relative": Distance from center controls sensitivity - farther = finer control (pro audio style)
   * - "circular": Track angle delta as you drag, not absolute position (Native Instruments style)
   */
  interactionMode?: "angular" | "vertical" | "hybrid" | "relative" | "circular"
  sensitivity?: number
  /**
   * Formats the value for the on-canvas label. When provided, it is also used
   * for `aria-valuetext`.
   */
  formatValue?: (value: number) => string
  /** Accessible name for the knob. */
  "aria-label"?: string
  /** Id of the element that labels the knob. */
  "aria-labelledby"?: string
}

export function SkiaKnob({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  onChangeEnd,
  size = 80,
  className,
  disabled = false,
  showValue = true,
  showTicks = true,
  tickCount = 11,
  startAngle = 135,
  endAngle = 405,
  color,
  trackColor,
  indicatorColor,
  interactionMode = "angular",
  sensitivity = 1,
  formatValue,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy
}: SkiaKnobProps) {
  const [isDragging, setIsDragging] = useState(false)
  const dragStartRef = useRef<{ y: number; angle: number; value: number }>({ y: 0, angle: 0, value })
  const lastValueRef = useRef(value)
  const { focused, onFocus, onBlur } = useFocusVisible()
  const format = formatValue ?? formatInteger
  // The canvas is size x size, so its center always follows the current size.
  const center = size / 2

  useEffect(() => {
    if (!isDragging) lastValueRef.current = value
  }, [value, isDragging])

  // Animate value changes
  const [animatedValue] = useAnimation(value, {
    duration: 80,
    easing: easing.easeOutCubic
  })

  // Calculate angle from value
  const getAngleFromValue = useCallback(
    (val: number) => {
      const percent = valueToRatio(val, min, max)
      return startAngle + percent * (endAngle - startAngle)
    },
    [min, max, startAngle, endAngle]
  )

  // Calculate value from angle
  const getValueFromAngle = useCallback(
    (angle: number) => {
      const totalAngle = endAngle - startAngle
      const percent = totalAngle === 0 ? 0 : clamp((angle - startAngle) / totalAngle, 0, 1)
      const newValue = min + percent * (max - min)
      return snapToStep(newValue, step, min, max)
    },
    [min, max, step, startAngle, endAngle]
  )

  // Knob angle (Skia degrees, within the sweep) the pointer points at, so that
  // clicking where the indicator would point yields that value.
  const getAngleFromPointer = useCallback(
    (x: number, y: number) => pointerToKnobAngle(x - center, y - center, startAngle, endAngle),
    [center, startAngle, endAngle]
  )

  // Calculate value from vertical drag delta
  const getValueFromVerticalDrag = useCallback(
    (startValue: number, deltaY: number) => {
      const range = max - min
      if (range === 0) return min
      const pixelsPerUnit = (size * 2) / range
      const delta = (-deltaY / pixelsPerUnit) * sensitivity
      const newValue = startValue + delta
      return snapToStep(newValue, step, min, max)
    },
    [min, max, step, size, sensitivity]
  )

  const handlePointerDown = useCallback(
    (e: PointerEventData) => {
      if (disabled) return
      setIsDragging(true)
      // Raw pointer angle: "circular" mode tracks deltas of it
      dragStartRef.current = { y: e.y, angle: pointerAngle(e.x - center, e.y - center), value: value }
      lastValueRef.current = value
    },
    [disabled, value, center]
  )

  const handlePointerMove = useCallback(
    (e: PointerEventData) => {
      if (disabled || !isDragging) return

      let newValue: number
      const dx = e.x - center
      const dy = e.y - center
      const distance = Math.sqrt(dx * dx + dy * dy)

      switch (interactionMode) {
        case "vertical": {
          // Pure vertical mode - drag up/down
          const deltaY = e.y - dragStartRef.current.y
          newValue = getValueFromVerticalDrag(dragStartRef.current.value, deltaY)
          break
        }

        case "angular": {
          // Pure angular mode - drag around the knob (absolute position)
          const currentAngle = getAngleFromPointer(e.x, e.y)
          newValue = getValueFromAngle(currentAngle)
          break
        }

        case "hybrid": {
          // Hybrid mode - angular when close, vertical when far (Ableton/FL Studio)
          const threshold = size * 0.6

          if (distance < threshold) {
            const currentAngle = getAngleFromPointer(e.x, e.y)
            newValue = getValueFromAngle(currentAngle)
          } else {
            const deltaY = e.y - dragStartRef.current.y
            newValue = getValueFromVerticalDrag(dragStartRef.current.value, deltaY)
          }
          break
        }

        case "relative": {
          // Distance-from-center sensitivity - farther = finer control (pro audio)
          // Use vertical movement but scale sensitivity by distance from center
          const deltaY = e.y - dragStartRef.current.y
          const maxDistance = size * 2
          // Sensitivity decreases as you drag further from center
          // At center: 1x sensitivity, at maxDistance: 0.1x sensitivity
          const distanceFactor = Math.max(0.1, 1 - (distance / maxDistance) * 0.9)
          const range = max - min
          const delta = range === 0 ? 0 : (-deltaY / ((size * 2) / range)) * sensitivity * distanceFactor
          const rawValue = dragStartRef.current.value + delta
          newValue = snapToStep(rawValue, step, min, max)
          break
        }

        case "circular": {
          // Circular gesture - track angle delta, not absolute (Native Instruments)
          // This allows continuous rotation without snapping to absolute position
          const currentAngle = pointerAngle(dx, dy)
          let angleDelta = currentAngle - dragStartRef.current.angle

          // Handle wrap-around (e.g., going from 350 to 10 degrees)
          if (angleDelta > 180) angleDelta -= 360
          if (angleDelta < -180) angleDelta += 360

          // Convert angle delta to value delta
          const totalAngle = endAngle - startAngle
          const valueDelta = totalAngle === 0 ? 0 : (angleDelta / totalAngle) * (max - min) * sensitivity
          const rawValue = dragStartRef.current.value + valueDelta
          newValue = snapToStep(rawValue, step, min, max)

          // Update the start angle for continuous tracking
          dragStartRef.current.angle = currentAngle
          dragStartRef.current.value = newValue
          break
        }

        default:
          newValue = lastValueRef.current
      }

      if (newValue !== lastValueRef.current) {
        lastValueRef.current = newValue
        onChange?.(newValue)
      }
    },
    [disabled, isDragging, interactionMode, size, center, min, max, step, startAngle, endAngle, sensitivity, getAngleFromPointer, getValueFromAngle, getValueFromVerticalDrag, onChange]
  )

  const handlePointerUp = useCallback(() => {
    if (isDragging) {
      setIsDragging(false)
      onChangeEnd?.(lastValueRef.current)
    }
  }, [isDragging, onChangeEnd])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (disabled) return

      const bigStep = Math.max(step, Math.abs(max - min) / 10)
      let next: number
      switch (e.key) {
        case "ArrowUp":
        case "ArrowRight":
          next = value + step
          break
        case "ArrowDown":
        case "ArrowLeft":
          next = value - step
          break
        case "PageUp":
          next = value + bigStep
          break
        case "PageDown":
          next = value - bigStep
          break
        case "Home":
          next = min
          break
        case "End":
          next = max
          break
        default:
          return
      }

      e.preventDefault()
      // Home/End land exactly on the bounds; steps snap to the grid from min
      const newValue =
        e.key === "Home" || e.key === "End" ? clamp(next, min, max) : snapToStep(next, step, min, max)
      if (newValue !== value) {
        lastValueRef.current = newValue
        onChange?.(newValue)
        onChangeEnd?.(newValue)
      }
    },
    [disabled, value, min, max, step, onChange, onChangeEnd]
  )

  const draw = useCallback(
    (
      canvas: Canvas,
      ck: CanvasKit,
      w: number,
      h: number,
      typeface: Typeface | null,
      state: InteractionState
    ) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, [0, 0, 0, 0]))

      const cx = w / 2
      const cy = h / 2
      const outerRadius = Math.max(1, Math.min(w, h) / 2 - 4)
      const trackWidth = 6
      const innerRadius = Math.max(0, outerRadius - trackWidth)

      // Colors
      const activeColor: ColorTuple = color || DEFAULT_ACCENT
      const bgColor = trackColor || theme.grid
      const indicatorFillColor = indicatorColor || activeColor

      // Draw track background
      const trackPaint = new ck.Paint()
      trackPaint.setColor(createColor(ck, disabled ? theme.textMuted : bgColor))
      trackPaint.setAntiAlias(true)

      drawArcRing(
        canvas,
        ck,
        cx,
        cy,
        innerRadius,
        outerRadius,
        startAngle,
        endAngle - startAngle,
        trackPaint
      )

      // Draw filled arc
      const fillPaint = new ck.Paint()
      fillPaint.setColor(
        createColor(ck, disabled ? theme.textMuted : activeColor)
      )
      fillPaint.setAntiAlias(true)

      const currentAngle = getAngleFromValue(animatedValue)
      const sweepAngle = currentAngle - startAngle

      if (sweepAngle > 0) {
        drawArcRing(
          canvas,
          ck,
          cx,
          cy,
          innerRadius,
          outerRadius,
          startAngle,
          sweepAngle,
          fillPaint
        )
      }

      // Draw ticks
      if (showTicks) {
        const tickPaint = new ck.Paint()
        tickPaint.setColor(createColor(ck, theme.textMuted))
        tickPaint.setStrokeWidth(1)
        tickPaint.setAntiAlias(true)

        for (let i = 0; i < tickCount; i++) {
          const t = tickCount > 1 ? i / (tickCount - 1) : 0
          const tickAngle = startAngle + t * (endAngle - startAngle)
          const tickAngleRad = degreesToRadians(tickAngle)
          const tickInner = polarToCartesian(cx, cy, outerRadius + 4, tickAngleRad)
          const tickOuter = polarToCartesian(cx, cy, outerRadius + 8, tickAngleRad)
          drawLine(canvas, ck, tickInner.x, tickInner.y, tickOuter.x, tickOuter.y, tickPaint)
        }

        tickPaint.delete()
      }

      // Draw indicator line
      const indicatorPaint = new ck.Paint()
      indicatorPaint.setColor(
        createColor(ck, disabled ? theme.textMuted : indicatorFillColor)
      )
      indicatorPaint.setStrokeWidth(3)
      indicatorPaint.setStrokeCap(ck.StrokeCap.Round)
      indicatorPaint.setAntiAlias(true)

      const indicatorAngleRad = degreesToRadians(currentAngle)
      const indicatorStart = polarToCartesian(cx, cy, innerRadius * 0.3, indicatorAngleRad)
      const indicatorEnd = polarToCartesian(cx, cy, innerRadius * 0.7, indicatorAngleRad)
      drawLine(canvas, ck, indicatorStart.x, indicatorStart.y, indicatorEnd.x, indicatorEnd.y, indicatorPaint)

      // Draw center dot
      const centerPaint = new ck.Paint()
      centerPaint.setColor(createColor(ck, disabled ? theme.textMuted : indicatorFillColor))
      centerPaint.setAntiAlias(true)
      canvas.drawCircle(cx, cy, 4, centerPaint)

      // Draw value
      if (showValue) {
        const font = createFont(ck, typeface, 14)
        const textPaint = new ck.Paint()
        textPaint.setColor(createColor(ck, theme.text))
        textPaint.setAntiAlias(true)

        drawText(
          canvas,
          ck,
          format(animatedValue),
          cx,
          cy + innerRadius * 0.4,
          font,
          textPaint,
          "center"
        )

        font.delete()
        textPaint.delete()
      }

      // Hover/focus ring
      if ((state.isHovering || isDragging) && !disabled) {
        const focusPaint = new ck.Paint()
        focusPaint.setColor(createColor(ck, [activeColor[0], activeColor[1], activeColor[2], 0.2]))
        focusPaint.setStyle(ck.PaintStyle.Stroke)
        focusPaint.setStrokeWidth(2)
        focusPaint.setAntiAlias(true)
        canvas.drawCircle(cx, cy, outerRadius + 2, focusPaint)
        focusPaint.delete()
      }

      // Keyboard focus ring
      if (focused && !disabled) {
        drawFocusRingCircle(canvas, ck, cx, cy, outerRadius + 2, activeColor)
      }

      // Cleanup
      trackPaint.delete()
      fillPaint.delete()
      indicatorPaint.delete()
      centerPaint.delete()
    },
    [
      animatedValue,
      disabled,
      startAngle,
      endAngle,
      showTicks,
      tickCount,
      showValue,
      color,
      trackColor,
      indicatorColor,
      isDragging,
      getAngleFromValue,
      format,
      focused
    ]
  )

  return (
    <div
      role="slider"
      aria-label={widgetLabel(ariaLabel, ariaLabelledBy, "Knob")}
      aria-labelledby={ariaLabelledBy}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={formatValue ? formatValue(value) : undefined}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={handleKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
      className={className}
      style={{ outline: "none", display: "inline-block" }}
    >
      <SkiaInteractiveCanvas
        // Decorative: the accessible element is the overlay / wrapper
        role="presentation"
        width={size}
        height={size}
        onDraw={draw}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        interactive={!disabled}
        cursor={
          disabled
            ? "not-allowed"
            : isDragging
              ? interactionMode === "vertical" || interactionMode === "relative"
                ? "ns-resize"
                : "grabbing"
              : "grab"
        }
      />
    </div>
  )
}
