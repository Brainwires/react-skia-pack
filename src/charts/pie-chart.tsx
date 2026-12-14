"use client"

import { useCallback, useMemo } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaCanvas } from "../skia-canvas"
import { textWidth } from "../internal/text-width"
import {
  getSeriesColor,
  createColor,
  getThemeColors,
  detectDarkMode,
  type ColorTuple
} from "../utils/colors"
import { formatPercent } from "../utils/scales"
import { makeTextBlob } from "../internal/shaping"

export interface PieChartDataItem {
  label: string
  value: number
  color?: ColorTuple
}

export interface PieChartProps {
  data: PieChartDataItem[]
  width?: number
  height?: number
  className?: string
  donut?: boolean
  donutRatio?: number
  showLabels?: boolean
  showLegend?: boolean
  showPercentages?: boolean
  /** Accessible label for the canvas. Defaults to "Pie chart" (or "Donut chart"). */
  "aria-label"?: string
}

const LEGEND_FONT_SIZE = 11
/** Height of one legend row. */
const LEGEND_ROW_HEIGHT = 18
/** Space around the legend block (canvas edges and pie). */
const LEGEND_MARGIN = 6
/** Gap between two legend items on a row. */
const LEGEND_ITEM_GAP = 14
const LEGEND_DOT_RADIUS = 5
/** Text starts this far right of an item's left edge (dot + gap). */
const LEGEND_TEXT_OFFSET = 2 * LEGEND_DOT_RADIUS + 6

/**
 * Half the height of an in-slice label's box: the 11px label is drawn with its
 * baseline 4px below the label point, so digits / capitals span about +-4px.
 */
const LABEL_HALF_HEIGHT = 4.5
/** Clearance between an in-slice label and the slice edges. */
const LABEL_PADDING = 1

/**
 * Whether a `width` x (2 * halfHeight) box centred on (x, y) lies inside the
 * slice (annulus sector when innerRadius > 0) that starts at `start` and sweeps
 * `sweep` radians, with LABEL_PADDING clearance from the arcs. Corners are
 * checked against the radii and the angular span, plus the edge midpoints
 * against the straight slice edges.
 */
function labelFitsSlice(
  cx: number,
  cy: number,
  x: number,
  y: number,
  width: number,
  halfHeight: number,
  innerRadius: number,
  radius: number,
  start: number,
  sweep: number
): boolean {
  const halfW = width / 2 + LABEL_PADDING
  const halfH = halfHeight + LABEL_PADDING
  const points: Array<[number, number]> = [
    [x - halfW, y - halfH],
    [x + halfW, y - halfH],
    [x - halfW, y + halfH],
    [x + halfW, y + halfH],
    [x, y - halfH],
    [x, y + halfH],
    [x - halfW, y],
    [x + halfW, y]
  ]
  const fullCircle = sweep >= Math.PI * 2 - 1e-9
  for (const [px, py] of points) {
    const dx = px - cx
    const dy = py - cy
    const dist = Math.hypot(dx, dy)
    if (dist > radius || (innerRadius > 0 && dist < innerRadius)) return false
    if (fullCircle) continue
    let rel = (Math.atan2(dy, dx) - start) % (Math.PI * 2)
    if (rel < 0) rel += Math.PI * 2
    if (rel > sweep) return false
  }
  return true
}

export function PieChart({
  data,
  width = 300,
  height = 300,
  className,
  donut = false,
  donutRatio = 0.5,
  showLabels = true,
  showLegend = true,
  showPercentages = true,
  "aria-label": ariaLabel
}: PieChartProps) {
  // Add colors and calculate percentages
  const processedData = useMemo(() => {
    // Only positive, finite values form slices; the total is computed from the
    // same filtered set so percentages always sum to 100%.
    const slices = data.filter((item) => Number.isFinite(item.value) && item.value > 0)
    const total = slices.reduce((sum, item) => sum + item.value, 0)
    if (!(total > 0) || !Number.isFinite(total)) return []
    return slices.map((item, i) => ({
      ...item,
      color: item.color || getSeriesColor(i),
      percentage: item.value / total
    }))
  }, [data])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.background))

      if (processedData.length === 0) {
        // Draw "no data" message
        const font = new ck.Font(typeface, 12)
        const textPaint = new ck.Paint()
        textPaint.setColor(createColor(ck, theme.textMuted))
        textPaint.setAntiAlias(true)

        const blob = makeTextBlob(ck, "No data", font)
        if (blob) {
          canvas.drawTextBlob(blob, w / 2 - 20, h / 2, textPaint)
          blob.delete()
        }
        font.delete()
        textPaint.delete()
        return
      }

      // Legend layout: items wrap into as many centred rows as needed, and
      // the pie gets whatever height the rows leave.
      const legendFont = showLegend ? new ck.Font(typeface, LEGEND_FONT_SIZE) : null
      const legendRows: Array<{ items: Array<(typeof processedData)[number] & { legendText: string; width: number }>; width: number }> = []
      if (legendFont) {
        const maxRowWidth = Math.max(0, w - 2 * LEGEND_MARGIN)
        for (const item of processedData) {
          const legendText = showPercentages
            ? `${item.label} (${formatPercent(item.percentage, 0)})`
            : item.label
          // dot + gap + measured text
          const width = LEGEND_TEXT_OFFSET + textWidth(ck, legendText, legendFont, 7)
          const row = legendRows[legendRows.length - 1]
          if (row && row.width + LEGEND_ITEM_GAP + width <= maxRowWidth) {
            row.items.push({ ...item, legendText, width })
            row.width += LEGEND_ITEM_GAP + width
          } else {
            legendRows.push({ items: [{ ...item, legendText, width }], width })
          }
        }
      }
      const legendHeight = legendRows.length > 0 ? legendRows.length * LEGEND_ROW_HEIGHT + 2 * LEGEND_MARGIN : 0

      // Calculate pie dimensions
      const centerX = w / 2
      const centerY = Math.max(0, h - legendHeight) / 2
      const radius = Math.max(0, Math.min(centerX, centerY) * 0.8)
      const innerRadius = donut ? radius * donutRatio : 0

      // Draw slices
      let startAngle = -Math.PI / 2 // Start from top

      processedData.forEach((item) => {
        const sweepAngle = item.percentage * Math.PI * 2

        const slicePaint = new ck.Paint()
        slicePaint.setColor(createColor(ck, item.color))
        slicePaint.setStyle(ck.PaintStyle.Fill)
        slicePaint.setAntiAlias(true)

        // Create arc path
        const pathBuilder = new ck.PathBuilder()

        if (donut) {
          // Outer arc
          pathBuilder.moveTo(
            centerX + radius * Math.cos(startAngle),
            centerY + radius * Math.sin(startAngle)
          )
          pathBuilder.arcToOval(
            ck.LTRBRect(
              centerX - radius,
              centerY - radius,
              centerX + radius,
              centerY + radius
            ),
            (startAngle * 180) / Math.PI,
            (sweepAngle * 180) / Math.PI,
            false
          )

          // Line to inner arc
          const endAngle = startAngle + sweepAngle
          pathBuilder.lineTo(
            centerX + innerRadius * Math.cos(endAngle),
            centerY + innerRadius * Math.sin(endAngle)
          )

          // Inner arc (reverse direction)
          pathBuilder.arcToOval(
            ck.LTRBRect(
              centerX - innerRadius,
              centerY - innerRadius,
              centerX + innerRadius,
              centerY + innerRadius
            ),
            (endAngle * 180) / Math.PI,
            (-sweepAngle * 180) / Math.PI,
            false
          )

          pathBuilder.close()
        } else {
          // Simple pie slice
          pathBuilder.moveTo(centerX, centerY)
          pathBuilder.lineTo(
            centerX + radius * Math.cos(startAngle),
            centerY + radius * Math.sin(startAngle)
          )
          pathBuilder.arcToOval(
            ck.LTRBRect(
              centerX - radius,
              centerY - radius,
              centerX + radius,
              centerY + radius
            ),
            (startAngle * 180) / Math.PI,
            (sweepAngle * 180) / Math.PI,
            false
          )
          pathBuilder.close()
        }

        const path = pathBuilder.detachAndDelete()
        canvas.drawPath(path, slicePaint)

        // Draw label
        if (showLabels && item.percentage > 0.05) {
          const midAngle = startAngle + sweepAngle / 2
          const labelRadius = donut
            ? (radius + innerRadius) / 2
            : radius * 0.65

          const labelX = centerX + labelRadius * Math.cos(midAngle)
          const labelY = centerY + labelRadius * Math.sin(midAngle)

          const font = new ck.Font(typeface, 11)
          const textPaint = new ck.Paint()
          textPaint.setColor(createColor(ck, [1, 1, 1, 1]))
          textPaint.setAntiAlias(true)

          const label = showPercentages
            ? formatPercent(item.percentage, 0)
            : item.label

          // Centre on the measured width; skip the label when its box does not
          // fit inside the slice (the legend still shows the percentage).
          const labelWidth = textWidth(ck, label, font, 6)
          if (labelFitsSlice(centerX, centerY, labelX, labelY, labelWidth, LABEL_HALF_HEIGHT, innerRadius, radius, startAngle, sweepAngle)) {
            const blob = makeTextBlob(ck, label, font)
            if (blob) {
              canvas.drawTextBlob(blob, labelX - labelWidth / 2, labelY + 4, textPaint)
              blob.delete()
            }
          }

          font.delete()
          textPaint.delete()
        }

        path.delete()
        slicePaint.delete()

        startAngle += sweepAngle
      })

      // Draw legend
      if (legendFont) {
        const textPaint = new ck.Paint()
        textPaint.setColor(createColor(ck, theme.text))
        textPaint.setAntiAlias(true)
        const dotPaint = new ck.Paint()
        dotPaint.setStyle(ck.PaintStyle.Fill)
        dotPaint.setAntiAlias(true)

        legendRows.forEach((row, r) => {
          // Vertical centre of this row
          const rowY = h - legendHeight + LEGEND_MARGIN + (r + 0.5) * LEGEND_ROW_HEIGHT
          let legendX = Math.max(LEGEND_MARGIN, (w - row.width) / 2)
          for (const item of row.items) {
            dotPaint.setColor(createColor(ck, item.color))
            canvas.drawCircle(legendX + LEGEND_DOT_RADIUS, rowY, LEGEND_DOT_RADIUS, dotPaint)

            const blob = makeTextBlob(ck, item.legendText, legendFont)
            if (blob) {
              canvas.drawTextBlob(blob, legendX + LEGEND_TEXT_OFFSET, rowY + 4, textPaint)
              blob.delete()
            }
            legendX += item.width + LEGEND_ITEM_GAP
          }
        })

        dotPaint.delete()
        textPaint.delete()
        legendFont.delete()
      }
    },
    [processedData, donut, donutRatio, showLabels, showLegend, showPercentages]
  )

  return (
    <SkiaCanvas
      width={width}
      height={height}
      className={className}
      onDraw={draw}
      aria-label={ariaLabel ?? (donut ? "Donut chart" : "Pie chart")}
    />
  )
}
