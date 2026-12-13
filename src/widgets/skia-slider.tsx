"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import {
  SkiaInteractiveCanvas,
  type InteractionState,
  type PointerEventData
} from "../skia-interactive-canvas"
import { createColor, getThemeColors, detectDarkMode, type ColorTuple } from "../utils/colors"
import { clamp } from "../utils/geometry"
import { drawRoundedRect } from "../primitives/shapes"
import { drawText, createFont, getFontMetrics } from "../primitives/text"
import { textWidth } from "../internal/text-width"
import { easing } from "../utils/animation"
import { useAnimation } from "../utils/animation-hooks"
import { keyToDirection, directionToValue } from "../utils/interaction"
import {
  DEFAULT_ACCENT,
  drawFocusRingCircle,
  formatInteger,
  snapToStep,
  useFocusVisible,
  valueToRatio,
  widgetLabel
} from "./widget-utils"

export interface SkiaSliderProps {
  value: number
  min?: number
  max?: number
  step?: number
  onChange?: (value: number) => void
  onChangeEnd?: (value: number) => void
  width?: number
  height?: number
  className?: string
  orientation?: "horizontal" | "vertical"
  disabled?: boolean
  showValue?: boolean
  showTicks?: boolean
  tickCount?: number
  trackColor?: ColorTuple
  fillColor?: ColorTuple
  thumbColor?: ColorTuple
  thumbRadius?: number
  /**
   * Formats the value for the on-canvas label. When provided, it is also used
   * for `aria-valuetext`.
   */
  formatValue?: (value: number) => string
  /** Accessible name for the slider. */
  "aria-label"?: string
  /** Id of the element that labels the slider. */
  "aria-labelledby"?: string
}

/** Gap between the thumb (or its focus ring) and the value label above it. */
const VALUE_LABEL_GAP = 4

export function SkiaSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  onChangeEnd,
  width = 200,
  height = 40,
  className,
  orientation = "horizontal",
  disabled = false,
  showValue = false,
  showTicks = false,
  tickCount = 5,
  trackColor,
  fillColor,
  thumbColor,
  thumbRadius = 8,
  formatValue,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy
}: SkiaSliderProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [hoverValue, setHoverValue] = useState<number | null>(null)
  const lastValueRef = useRef(value)
  const { focused, onFocus, onBlur } = useFocusVisible()
  const format = formatValue ?? formatInteger

  // Keep the last-emitted value in sync with the controlled prop, so a click at
  // the old position after an external change still fires onChange.
  useEffect(() => {
    if (!isDragging) lastValueRef.current = value
  }, [value, isDragging])

  // Animate thumb position
  const [animatedValue] = useAnimation(value, {
    duration: 100,
    easing: easing.easeOutCubic
  })

  const isHorizontal = orientation === "horizontal"
  // const trackHeight = isHorizontal ? 4 : width
  // const trackWidth = isHorizontal ? width : 4

  // Calculate thumb position from value
  const getThumbPosition = useCallback(
    (val: number) => {
      const percent = valueToRatio(val, min, max)
      if (isHorizontal) {
        return thumbRadius + percent * Math.max(0, width - thumbRadius * 2)
      } else {
        return height - thumbRadius - percent * Math.max(0, height - thumbRadius * 2)
      }
    },
    [min, max, width, height, thumbRadius, isHorizontal]
  )

  // Calculate value from position
  const getValueFromPosition = useCallback(
    (x: number, y: number) => {
      let percent: number
      if (isHorizontal) {
        percent = (x - thumbRadius) / Math.max(1, width - thumbRadius * 2)
      } else {
        percent = 1 - (y - thumbRadius) / Math.max(1, height - thumbRadius * 2)
      }
      percent = clamp(Number.isFinite(percent) ? percent : 0, 0, 1)
      const rawValue = min + percent * (max - min)
      return snapToStep(rawValue, step, min, max)
    },
    [min, max, step, width, height, thumbRadius, isHorizontal]
  )

  const handlePointerDown = useCallback(
    (e: PointerEventData) => {
      if (disabled) return
      setIsDragging(true)
      lastValueRef.current = value
      const newValue = getValueFromPosition(e.x, e.y)
      if (newValue !== lastValueRef.current) {
        lastValueRef.current = newValue
        onChange?.(newValue)
      }
    },
    [disabled, value, getValueFromPosition, onChange]
  )

  const handlePointerMove = useCallback(
    (e: PointerEventData) => {
      if (disabled) return

      const newValue = getValueFromPosition(e.x, e.y)
      setHoverValue(newValue)

      if (isDragging && newValue !== lastValueRef.current) {
        lastValueRef.current = newValue
        onChange?.(newValue)
      }
    },
    [disabled, isDragging, getValueFromPosition, onChange]
  )

  const handlePointerUp = useCallback(() => {
    if (isDragging) {
      setIsDragging(false)
      onChangeEnd?.(lastValueRef.current)
    }
  }, [isDragging, onChangeEnd])

  const handlePointerLeave = useCallback(() => {
    setHoverValue(null)
  }, [])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (disabled) return

      const bigStep = Math.max(step, Math.abs(max - min) / 10)
      let next: number | null = null
      const direction = keyToDirection(e.key)
      if (direction) {
        next = value + directionToValue(direction, orientation) * step
      } else if (e.key === "PageUp") {
        next = value + bigStep
      } else if (e.key === "PageDown") {
        next = value - bigStep
      } else if (e.key === "Home") {
        next = min
      } else if (e.key === "End") {
        next = max
      }
      if (next === null) return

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
    [disabled, value, min, max, step, orientation, onChange, onChangeEnd]
  )

  // Calculate tick positions
  const ticks = useMemo(() => {
    if (!showTicks || !(tickCount > 0)) return []
    const result: number[] = []
    for (let i = 0; i <= tickCount; i++) {
      result.push(min + (i / tickCount) * (max - min))
    }
    return result
  }, [showTicks, tickCount, min, max])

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

      const thumbPos = getThumbPosition(animatedValue)
      // Horizontal value label sits above the thumb: move the track down far
      // enough that the label clears the largest (pressed + focus ring) thumb.
      const valueFont = showValue ? createFont(ck, typeface, 12) : null
      const valueMetrics = valueFont ? getFontMetrics(valueFont) : null
      const maxThumbExtent = thumbRadius * 1.2 + 3
      let centerY = h / 2
      if (isHorizontal && valueMetrics) {
        const needed = maxThumbExtent + VALUE_LABEL_GAP + valueMetrics.ascent + valueMetrics.descent
        centerY = Math.max(h / 2, Math.min(needed, h - maxThumbExtent))
      }
      const centerX = w / 2

      // Create paints
      const trackPaint = new ck.Paint()
      trackPaint.setColor(
        createColor(ck, trackColor || theme.grid)
      )
      trackPaint.setAntiAlias(true)

      const fillPaint = new ck.Paint()
      fillPaint.setColor(
        createColor(
          ck,
          disabled
            ? theme.textMuted
            : fillColor || DEFAULT_ACCENT
        )
      )
      fillPaint.setAntiAlias(true)

      const thumbPaint = new ck.Paint()
      thumbPaint.setColor(
        createColor(
          ck,
          disabled
            ? theme.textMuted
            : thumbColor || [1, 1, 1, 1]
        )
      )
      thumbPaint.setAntiAlias(true)

      const thumbBorderPaint = new ck.Paint()
      thumbBorderPaint.setColor(createColor(ck, fillColor || DEFAULT_ACCENT))
      thumbBorderPaint.setStyle(ck.PaintStyle.Stroke)
      thumbBorderPaint.setStrokeWidth(2)
      thumbBorderPaint.setAntiAlias(true)

      if (isHorizontal) {
        // Draw track background
        const trackY = centerY - 2
        drawRoundedRect(canvas, ck, 0, trackY, w, 4, 2, trackPaint)

        // Draw filled portion
        drawRoundedRect(canvas, ck, 0, trackY, thumbPos, 4, 2, fillPaint)

        // Draw ticks
        if (showTicks) {
          const tickPaint = new ck.Paint()
          tickPaint.setColor(createColor(ck, theme.textMuted))
          tickPaint.setAntiAlias(true)

          for (const tick of ticks) {
            const tickX = getThumbPosition(tick)
            canvas.drawLine(tickX, centerY + 8, tickX, centerY + 14, tickPaint)
          }

          tickPaint.delete()
        }

        // Draw thumb
        const thumbScale = state.isPressed || isDragging ? 1.2 : state.isHovering ? 1.1 : 1
        const actualRadius = thumbRadius * thumbScale

        canvas.drawCircle(thumbPos, centerY, actualRadius, thumbPaint)
        canvas.drawCircle(thumbPos, centerY, actualRadius, thumbBorderPaint)
        if (focused && !disabled) {
          drawFocusRingCircle(canvas, ck, thumbPos, centerY, actualRadius + 3, fillColor || DEFAULT_ACCENT)
        }

        // Draw value label
        if (valueFont && valueMetrics) {
          const textPaint = new ck.Paint()
          textPaint.setColor(createColor(ck, theme.text))
          textPaint.setAntiAlias(true)

          const displayValue = hoverValue !== null && state.isHovering ? hoverValue : value
          const text = format(displayValue)
          // Clear of the thumb (and its focus ring), kept inside the canvas
          const thumbTop = centerY - (focused && !disabled ? actualRadius + 3 : actualRadius)
          const baseline = Math.max(valueMetrics.ascent, thumbTop - VALUE_LABEL_GAP - valueMetrics.descent)
          const halfWidth = textWidth(ck, text, valueFont, 7) / 2
          const labelX = Math.max(halfWidth, Math.min(w - halfWidth, thumbPos))
          drawText(canvas, ck, text, labelX, baseline, valueFont, textPaint, "center")

          textPaint.delete()
        }
      } else {
        // Vertical orientation
        const trackX = centerX - 2
        drawRoundedRect(canvas, ck, trackX, 0, 4, h, 2, trackPaint)

        // Draw filled portion (from bottom)
        const fillHeight = h - thumbPos
        drawRoundedRect(canvas, ck, trackX, thumbPos, 4, fillHeight, 2, fillPaint)

        // Draw ticks
        if (showTicks) {
          const tickPaint = new ck.Paint()
          tickPaint.setColor(createColor(ck, theme.textMuted))
          tickPaint.setAntiAlias(true)

          for (const tick of ticks) {
            const tickY = getThumbPosition(tick)
            canvas.drawLine(centerX + 8, tickY, centerX + 14, tickY, tickPaint)
          }

          tickPaint.delete()
        }

        // Draw thumb
        const thumbScale = state.isPressed || isDragging ? 1.2 : state.isHovering ? 1.1 : 1
        const actualRadius = thumbRadius * thumbScale

        canvas.drawCircle(centerX, thumbPos, actualRadius, thumbPaint)
        canvas.drawCircle(centerX, thumbPos, actualRadius, thumbBorderPaint)
        if (focused && !disabled) {
          drawFocusRingCircle(canvas, ck, centerX, thumbPos, actualRadius + 3, fillColor || DEFAULT_ACCENT)
        }

        // Draw value label
        if (valueFont) {
          const font = valueFont
          const textPaint = new ck.Paint()
          textPaint.setColor(createColor(ck, theme.text))
          textPaint.setAntiAlias(true)

          const displayValue = hoverValue !== null && state.isHovering ? hoverValue : value
          drawText(canvas, ck, format(displayValue), centerX + 24, thumbPos + 4, font, textPaint, "left")

          textPaint.delete()
        }
      }

      // Cleanup
      valueFont?.delete()
      trackPaint.delete()
      fillPaint.delete()
      thumbPaint.delete()
      thumbBorderPaint.delete()
    },
    [
      animatedValue,
      value,
      disabled,
      isHorizontal,
      thumbRadius,
      trackColor,
      fillColor,
      thumbColor,
      showValue,
      showTicks,
      ticks,
      hoverValue,
      isDragging,
      getThumbPosition,
      format,
      focused
    ]
  )

  return (
    <div
      role="slider"
      aria-label={widgetLabel(ariaLabel, ariaLabelledBy, "Slider")}
      aria-labelledby={ariaLabelledBy}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={formatValue ? formatValue(value) : undefined}
      aria-orientation={orientation}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={handleKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
      className={className}
      // The focus indicator is drawn inside the canvas (see `focused`).
      style={{ outline: "none" }}
    >
      <SkiaInteractiveCanvas
        // Decorative: the accessible element is the overlay / wrapper
        role="presentation"
        width={width}
        height={height}
        onDraw={draw}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        interactive={!disabled}
        cursor={disabled ? "not-allowed" : isDragging ? "grabbing" : "pointer"}
      />
    </div>
  )
}
