"use client"

import { useCallback, useEffect, useRef, useState } from "react"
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
  separateLabels,
  overlayStyle,
  snapToStep,
  valueToRatio,
  widgetLabel
} from "./widget-utils"

export interface SkiaRangeSliderProps {
  value: [number, number]
  min?: number
  max?: number
  step?: number
  onChange?: (value: [number, number]) => void
  onChangeEnd?: (value: [number, number]) => void
  width?: number
  height?: number
  className?: string
  orientation?: "horizontal" | "vertical"
  disabled?: boolean
  showValues?: boolean
  minGap?: number
  trackColor?: ColorTuple
  fillColor?: ColorTuple
  thumbColor?: ColorTuple
  thumbRadius?: number
  /**
   * Formats values for the on-canvas labels. When provided, it is also used
   * for each thumb's `aria-valuetext`.
   */
  formatValue?: (value: number) => string
  /** Accessible name for the whole range control (applied to the group). */
  "aria-label"?: string
  /** Id of the element that labels the whole range control. */
  "aria-labelledby"?: string
  /**
   * Accessible names for the two thumbs.
   * @default ["Minimum", "Maximum"]
   */
  thumbLabels?: [string, string]
}

type ThumbType = "start" | "end" | null

const DEFAULT_THUMB_LABELS: [string, string] = ["Minimum", "Maximum"]

/** Font size of the value labels. */
const VALUE_FONT_SIZE = 11
/** Gap between the thumb (or its focus ring) and the value label above it. */
const VALUE_LABEL_GAP = 4
/** Minimum space between the start and end value labels. */
const VALUE_LABEL_SPACING = 8
/** Height reserved above the thumbs for a horizontal value label (ascent + descent of an 11px font). */
const VALUE_LABEL_HEIGHT = Math.ceil(VALUE_FONT_SIZE * 1.25)

/**
 * Vertical centre of a horizontal track. With value labels the track moves
 * down far enough that a label clears the largest (pressed + focus ring)
 * thumb, as long as the canvas is tall enough.
 */
function horizontalTrackY(h: number, thumbRadius: number, showValues: boolean): number {
  if (!showValues) return h / 2
  const maxThumbExtent = thumbRadius * 1.15 + 3
  const needed = maxThumbExtent + VALUE_LABEL_GAP + VALUE_LABEL_HEIGHT
  return Math.max(h / 2, Math.min(needed, h - maxThumbExtent))
}

/**
 * Keyboard model (WAI-ARIA multi-thumb slider): each thumb is its own
 * focusable `role="slider"` element (transparent, laid over the drawn thumb),
 * so Tab / Shift+Tab move between thumbs and out of the widget normally, and
 * Arrow / PageUp / PageDown / Home / End operate the focused thumb. Pointer
 * input goes to the canvas underneath; pressing a thumb focuses its element.
 */
export function SkiaRangeSlider({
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
  showValues = false,
  minGap = 0,
  trackColor,
  fillColor,
  thumbColor,
  thumbRadius = 8,
  formatValue,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  thumbLabels = DEFAULT_THUMB_LABELS
}: SkiaRangeSliderProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [activeThumb, setActiveThumb] = useState<ThumbType>(null)
  // Thumb whose element currently has focus (null when focus is elsewhere)
  const [focusedThumb, setFocusedThumb] = useState<ThumbType>(null)
  // Whether that focus is keyboard-visible (draw the ring only then)
  const [focusVisible, setFocusVisible] = useState(false)
  const lastValueRef = useRef(value)
  const startThumbRef = useRef<HTMLDivElement>(null)
  const endThumbRef = useRef<HTMLDivElement>(null)
  const format = formatValue ?? formatInteger

  // Keep the last-emitted range in sync with the controlled prop (prevents
  // thumbs jumping back to a stale range after an external change).
  useEffect(() => {
    if (!isDragging) lastValueRef.current = value
  }, [value, isDragging])

  // Animate thumb positions
  const [animatedStart] = useAnimation(value[0], {
    duration: 80,
    easing: easing.easeOutCubic
  })
  const [animatedEnd] = useAnimation(value[1], {
    duration: 80,
    easing: easing.easeOutCubic
  })

  const isHorizontal = orientation === "horizontal"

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

  // Determine which thumb to move based on click position
  const getNearestThumb = useCallback(
    (x: number, y: number): ThumbType => {
      const startPos = getThumbPosition(value[0])
      const endPos = getThumbPosition(value[1])

      if (isHorizontal) {
        const distToStart = Math.abs(x - startPos)
        const distToEnd = Math.abs(x - endPos)
        return distToStart <= distToEnd ? "start" : "end"
      } else {
        const distToStart = Math.abs(y - startPos)
        const distToEnd = Math.abs(y - endPos)
        return distToStart <= distToEnd ? "start" : "end"
      }
    },
    [value, getThumbPosition, isHorizontal]
  )

  const handlePointerDown = useCallback(
    (e: PointerEventData) => {
      if (disabled) return

      const thumb = getNearestThumb(e.x, e.y)
      setActiveThumb(thumb)
      setIsDragging(true)
      // Move keyboard focus to the pressed thumb (its overlay element). Deferred
      // so the browser's own mousedown focus handling does not undo it.
      const thumbEl = thumb === "start" ? startThumbRef : endThumbRef
      setTimeout(() => thumbEl.current?.focus({ preventScroll: true }), 0)

      lastValueRef.current = value
      const newValue = getValueFromPosition(e.x, e.y)
      const [start, end] = value

      let newRange: [number, number]
      if (thumb === "start") {
        const constrainedStart = Math.min(newValue, end - minGap)
        newRange = [constrainedStart, end]
      } else {
        const constrainedEnd = Math.max(newValue, start + minGap)
        newRange = [start, constrainedEnd]
      }

      if (newRange[0] !== value[0] || newRange[1] !== value[1]) {
        lastValueRef.current = newRange
        onChange?.(newRange)
      }
    },
    [disabled, getNearestThumb, getValueFromPosition, value, minGap, onChange]
  )

  const handlePointerMove = useCallback(
    (e: PointerEventData) => {
      if (disabled || !isDragging || !activeThumb) return

      const newValue = getValueFromPosition(e.x, e.y)
      const [start, end] = lastValueRef.current

      let newRange: [number, number]
      if (activeThumb === "start") {
        const constrainedStart = Math.min(newValue, end - minGap)
        newRange = [constrainedStart, end]
      } else {
        const constrainedEnd = Math.max(newValue, start + minGap)
        newRange = [start, constrainedEnd]
      }

      if (newRange[0] !== lastValueRef.current[0] || newRange[1] !== lastValueRef.current[1]) {
        lastValueRef.current = newRange
        onChange?.(newRange)
      }
    },
    [disabled, isDragging, activeThumb, getValueFromPosition, minGap, onChange]
  )

  const handlePointerUp = useCallback(() => {
    if (isDragging) {
      setIsDragging(false)
      setActiveThumb(null)
      onChangeEnd?.(lastValueRef.current)
    }
  }, [isDragging, onChangeEnd])

  const handleThumbKeyDown = useCallback(
    (thumb: "start" | "end", e: React.KeyboardEvent) => {
      if (disabled) return

      const [start, end] = value
      const current = thumb === "start" ? start : end
      const bigStep = Math.max(step, Math.abs(max - min) / 10)
      let next: number | null = null
      const direction = keyToDirection(e.key)
      if (direction) {
        next = current + directionToValue(direction, orientation) * step
      } else if (e.key === "PageUp") {
        next = current + bigStep
      } else if (e.key === "PageDown") {
        next = current - bigStep
      } else if (e.key === "Home") {
        next = min
      } else if (e.key === "End") {
        next = max
      }
      // Anything else (notably Tab) keeps its default behavior
      if (next === null) return
      e.preventDefault()
      // Home/End land exactly on the bounds; steps snap to the grid from min
      if (e.key !== "Home" && e.key !== "End") next = snapToStep(next, step, min, max)

      let newRange: [number, number]
      if (thumb === "start") {
        newRange = [clamp(next, min, end - minGap), end]
      } else {
        newRange = [start, clamp(next, start + minGap, max)]
      }

      if (newRange[0] !== value[0] || newRange[1] !== value[1]) {
        lastValueRef.current = newRange
        onChange?.(newRange)
        onChangeEnd?.(newRange)
      }
    },
    [disabled, value, min, max, step, minGap, orientation, onChange, onChangeEnd]
  )

  const handleThumbFocus = useCallback((thumb: "start" | "end", e: React.FocusEvent<HTMLElement>) => {
    setFocusedThumb(thumb)
    let visible = true
    try {
      visible = e.currentTarget.matches(":focus-visible")
    } catch {
      // :focus-visible unsupported: always show the ring
    }
    setFocusVisible(visible)
  }, [])

  const handleThumbBlur = useCallback(() => {
    setFocusedThumb(null)
    setFocusVisible(false)
  }, [])

  const draw = useCallback(
    (
      canvas: Canvas,
      ck: CanvasKit,
      w: number,
      h: number,
      typeface: Typeface | null,
      _state: InteractionState
    ) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, [0, 0, 0, 0]))

      const startPos = getThumbPosition(animatedStart)
      const endPos = getThumbPosition(animatedEnd)
      const centerY = isHorizontal ? horizontalTrackY(h, thumbRadius, showValues) : h / 2
      const centerX = w / 2

      // Create paints
      const trackPaint = new ck.Paint()
      trackPaint.setColor(createColor(ck, trackColor || theme.grid))
      trackPaint.setAntiAlias(true)

      const fillPaint = new ck.Paint()
      fillPaint.setColor(
        createColor(ck, disabled ? theme.textMuted : fillColor || DEFAULT_ACCENT)
      )
      fillPaint.setAntiAlias(true)

      const thumbPaint = new ck.Paint()
      thumbPaint.setColor(createColor(ck, disabled ? theme.textMuted : thumbColor || [1, 1, 1, 1]))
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

        // Draw filled portion between thumbs
        const fillStart = Math.min(startPos, endPos)
        const fillEnd = Math.max(startPos, endPos)
        drawRoundedRect(canvas, ck, fillStart, trackY, fillEnd - fillStart, 4, 2, fillPaint)

        // Draw start thumb
        const startScale = (activeThumb === "start" && isDragging) || focusedThumb === "start" ? 1.15 : 1
        canvas.drawCircle(startPos, centerY, thumbRadius * startScale, thumbPaint)
        canvas.drawCircle(startPos, centerY, thumbRadius * startScale, thumbBorderPaint)

        // Draw end thumb
        const endScale = (activeThumb === "end" && isDragging) || focusedThumb === "end" ? 1.15 : 1
        canvas.drawCircle(endPos, centerY, thumbRadius * endScale, thumbPaint)
        canvas.drawCircle(endPos, centerY, thumbRadius * endScale, thumbBorderPaint)

        // Keyboard focus ring on the focused thumb
        if (focusVisible && focusedThumb && !disabled) {
          const fx = focusedThumb === "start" ? startPos : endPos
          const fs = focusedThumb === "start" ? startScale : endScale
          drawFocusRingCircle(canvas, ck, fx, centerY, thumbRadius * fs + 3, fillColor || DEFAULT_ACCENT)
        }

        // Draw value labels
        if (showValues) {
          const font = createFont(ck, typeface, VALUE_FONT_SIZE)
          const metrics = getFontMetrics(font)
          const textPaint = new ck.Paint()
          textPaint.setColor(createColor(ck, theme.text))
          textPaint.setAntiAlias(true)

          // Each label clears its own thumb (and focus ring), kept inside the canvas
          const labelBaseline = (thumb: "start" | "end", scale: number) => {
            const ring = focusVisible && focusedThumb === thumb && !disabled ? 3 : 0
            const thumbTop = centerY - thumbRadius * scale - ring
            return Math.max(metrics.ascent, thumbTop - VALUE_LABEL_GAP - metrics.descent)
          }
          const startText = format(animatedStart)
          const endText = format(animatedEnd)
          const startHalf = textWidth(ck, startText, font, 6.5) / 2
          const endHalf = textWidth(ck, endText, font, 6.5) / 2
          const startBaseline = labelBaseline("start", startScale)
          const endBaseline = labelBaseline("end", endScale)
          const startFirst = startPos <= endPos
          const placed = startFirst
            ? separateLabels(startPos, startHalf, endPos, endHalf, VALUE_LABEL_SPACING, 0, w)
            : separateLabels(endPos, endHalf, startPos, startHalf, VALUE_LABEL_SPACING, 0, w)
          if (placed) {
            const [startX, endX] = startFirst ? placed : [placed[1], placed[0]]
            // Labels pushed off their thumbs share the higher baseline
            const displaced = startX !== clamp(startPos, startHalf, w - startHalf) || endX !== clamp(endPos, endHalf, w - endHalf)
            const shared = Math.min(startBaseline, endBaseline)
            drawText(canvas, ck, startText, startX, displaced ? shared : startBaseline, font, textPaint, "center")
            drawText(canvas, ck, endText, endX, displaced ? shared : endBaseline, font, textPaint, "center")
          } else {
            // Too close to label separately: one combined label between the thumbs
            const text = `${startText} – ${endText}`
            const half = textWidth(ck, text, font, 6.5) / 2
            const x = clamp((startPos + endPos) / 2, Math.min(half, w / 2), Math.max(w - half, w / 2))
            drawText(canvas, ck, text, x, Math.min(startBaseline, endBaseline), font, textPaint, "center")
          }

          font.delete()
          textPaint.delete()
        }
      } else {
        // Vertical orientation
        const trackX = centerX - 2
        drawRoundedRect(canvas, ck, trackX, 0, 4, h, 2, trackPaint)

        // Draw filled portion between thumbs
        const fillTop = Math.min(startPos, endPos)
        const fillBottom = Math.max(startPos, endPos)
        drawRoundedRect(canvas, ck, trackX, fillTop, 4, fillBottom - fillTop, 2, fillPaint)

        // Draw start thumb
        const startScale = (activeThumb === "start" && isDragging) || focusedThumb === "start" ? 1.15 : 1
        canvas.drawCircle(centerX, startPos, thumbRadius * startScale, thumbPaint)
        canvas.drawCircle(centerX, startPos, thumbRadius * startScale, thumbBorderPaint)

        // Draw end thumb
        const endScale = (activeThumb === "end" && isDragging) || focusedThumb === "end" ? 1.15 : 1
        canvas.drawCircle(centerX, endPos, thumbRadius * endScale, thumbPaint)
        canvas.drawCircle(centerX, endPos, thumbRadius * endScale, thumbBorderPaint)

        // Keyboard focus ring on the focused thumb
        if (focusVisible && focusedThumb && !disabled) {
          const fy = focusedThumb === "start" ? startPos : endPos
          const fs = focusedThumb === "start" ? startScale : endScale
          drawFocusRingCircle(canvas, ck, centerX, fy, thumbRadius * fs + 3, fillColor || DEFAULT_ACCENT)
        }

        // Draw value labels
        if (showValues) {
          const font = createFont(ck, typeface, VALUE_FONT_SIZE)
          const metrics = getFontMetrics(font)
          const textPaint = new ck.Paint()
          textPaint.setColor(createColor(ck, theme.text))
          textPaint.setAntiAlias(true)

          // Labels sit beside their thumbs, pushed apart (or combined) when the thumbs are close
          const half = (metrics.ascent + metrics.descent) / 2
          const toBaseline = (center: number) => center + (metrics.ascent - metrics.descent) / 2
          const startText = format(animatedStart)
          const endText = format(animatedEnd)
          const labelX = centerX + 20
          const startFirst = startPos <= endPos
          const placed = startFirst
            ? separateLabels(startPos, half, endPos, half, VALUE_LABEL_SPACING / 2, 0, h)
            : separateLabels(endPos, half, startPos, half, VALUE_LABEL_SPACING / 2, 0, h)
          if (placed) {
            const [startY, endY] = startFirst ? placed : [placed[1], placed[0]]
            drawText(canvas, ck, startText, labelX, toBaseline(startY), font, textPaint, "left")
            drawText(canvas, ck, endText, labelX, toBaseline(endY), font, textPaint, "left")
          } else {
            const y = clamp((startPos + endPos) / 2, Math.min(half, h / 2), Math.max(h - half, h / 2))
            drawText(canvas, ck, `${startText} – ${endText}`, labelX, toBaseline(y), font, textPaint, "left")
          }

          font.delete()
          textPaint.delete()
        }
      }

      // Cleanup
      trackPaint.delete()
      fillPaint.delete()
      thumbPaint.delete()
      thumbBorderPaint.delete()
    },
    [
      animatedStart,
      animatedEnd,
      disabled,
      isHorizontal,
      thumbRadius,
      trackColor,
      fillColor,
      thumbColor,
      showValues,
      activeThumb,
      focusedThumb,
      focusVisible,
      isDragging,
      getThumbPosition,
      format
    ]
  )

  // Overlay hit boxes for the two thumb elements (in CSS px)
  const thumbBox = (val: number) => {
    const pos = getThumbPosition(val)
    const size = thumbRadius * 2
    return isHorizontal
      ? overlayStyle(pos - thumbRadius, horizontalTrackY(height, thumbRadius, showValues) - thumbRadius, size, size)
      : overlayStyle(width / 2 - thumbRadius, pos - thumbRadius, size, size)
  }

  const thumbProps = (thumb: "start" | "end") => {
    const idx = thumb === "start" ? 0 : 1
    const v = value[idx]
    return {
      ref: thumb === "start" ? startThumbRef : endThumbRef,
      role: "slider",
      tabIndex: disabled ? -1 : 0,
      "aria-label": thumbLabels[idx],
      "aria-valuenow": v,
      // Per WAI-ARIA multi-thumb slider: each thumb's range is limited by the other
      "aria-valuemin": thumb === "start" ? min : value[0] + minGap,
      "aria-valuemax": thumb === "start" ? value[1] - minGap : max,
      "aria-valuetext": formatValue ? formatValue(v) : undefined,
      "aria-orientation": orientation,
      "aria-disabled": disabled,
      onKeyDown: (e: React.KeyboardEvent) => handleThumbKeyDown(thumb, e),
      onFocus: (e: React.FocusEvent<HTMLElement>) => handleThumbFocus(thumb, e),
      onBlur: handleThumbBlur,
      style: thumbBox(v)
    } as const
  }

  return (
    <div
      role="group"
      aria-label={widgetLabel(ariaLabel, ariaLabelledBy, "Range")}
      aria-labelledby={ariaLabelledBy}
      aria-disabled={disabled}
      className={className}
      style={{ position: "relative", width, height }}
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
        interactive={!disabled}
        cursor={disabled ? "not-allowed" : isDragging ? "grabbing" : "pointer"}
      />
      <div {...thumbProps("start")} />
      <div {...thumbProps("end")} />
    </div>
  )
}
