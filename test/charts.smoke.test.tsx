/* eslint-disable @typescript-eslint/no-explicit-any */
// Chart smoke suite: renders every fixture with react-dom/server (SkiaCanvas
// stubbed to capture onDraw), then runs the captured draw callback on a real
// CanvasKit 0.42 raster surface, checking for throws, non-finite numbers
// reaching CanvasKit, leaked native objects and a missing aria-label.
import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { captured, resetCaptured } from "./helpers/canvas-stubs"
import { getCanvasKit, loadBundledTypeface, typefaceModes } from "./helpers/canvaskit"
import { runDraw } from "./helpers/draw"
import { fixtures } from "./fixtures/charts"
import { measureText } from "../src/primitives/text"

vi.mock("../src/skia-canvas", () => import("./helpers/canvas-stubs"))

const charts: Record<string, any> = await import("../src/charts")
const ck = await getCanvasKit()
const modes = typefaceModes(ck)

function renderChart(chart: string, props: any) {
  resetCaptured()
  renderToString(createElement(charts[chart], props))
  const canvas = captured.at(-1)
  if (!canvas || typeof canvas.props.onDraw !== "function") throw new Error("SkiaCanvas onDraw not captured")
  return canvas.props
}

const cases = fixtures.flatMap(({ chart, cases }) =>
  Object.entries({ ...cases, tiny: { ...cases.normal, width: 20, height: 20 } }).map(
    ([name, props]) => [chart, name, props] as const
  )
)

describe.each(modes)("charts with typeface: $source", ({ typeface }) => {
  it.each(cases)("%s / %s", (chart, _name, props) => {
    const canvasProps = renderChart(chart, props)
    expect(canvasProps["aria-label"], "aria-label").toBeTruthy()

    const r = runDraw(ck, canvasProps, typeface)
    expect(r.error, "draw threw").toBeNull()
    expect(r.violations, "non-finite arguments").toEqual([])
    expect(r.leaks, "leaked CanvasKit objects").toEqual({})
  })
})

describe("chart specifics", () => {
  // Layout checks always use the bundled Inter (independent of TEST_FONT).
  const inter = loadBundledTypeface(ck)

  it("SparklineChart bars grow from the zero baseline (negative bars hang down)", () => {
    const data = [3, -2, 5, -4]
    const r = runDraw(ck, renderChart("SparklineChart", { data, type: "bar", width: 100, height: 50 }), null)
    expect(r.error).toBeNull()
    const rects = r.calls
      .filter((c) => c.method === "drawRect")
      .map((c) => Array.from(c.args[0] as Float32Array))
    expect(rects).toHaveLength(data.length)
    // Positive bars end at the baseline (their bottom), negative bars start there (their top)
    const baselines = rects.map(([, top, , bottom], i) => (data[i] >= 0 ? bottom : top))
    for (const b of baselines) expect(b).toBeCloseTo(baselines[0], 3)
    rects.forEach(([, top, , bottom], i) => {
      expect(bottom).toBeGreaterThan(top)
      if (data[i] > 0) expect(top).toBeLessThan(baselines[0])
      else expect(bottom).toBeGreaterThan(baselines[0])
    })
    // Baseline is strictly inside the plot (zero lies inside the domain)
    expect(baselines[0]).toBeGreaterThan(4)
    expect(baselines[0]).toBeLessThan(46)
  })

  it("SparklineChart all-positive bars still stand on the bottom edge", () => {
    const r = runDraw(ck, renderChart("SparklineChart", { data: [1, 2, 3], type: "bar", width: 60, height: 40 }), null)
    const bottoms = r.calls.filter((c) => c.method === "drawRect").map((c) => (c.args[0] as Float32Array)[3])
    for (const b of bottoms) expect(b).toBeCloseTo(40 - 2, 3)
  })

  it("LineChart draws xAxisLabel / yAxisLabel titles", () => {
    const r = runDraw(
      ck,
      renderChart("LineChart", {
        series: [{ name: "A", data: [{ x: 0, y: 1 }, { x: 1, y: 3 }] }],
        xAxisLabel: "Time (s)",
        yAxisLabel: "Level"
      }),
      inter
    )
    expect(r.error).toBeNull()
    expect(r.texts).toContain("Time (s)")
    expect(r.texts).toContain("Level")
    // The y title is drawn rotated
    expect(r.calls.some((c) => c.method === "rotate" && c.args[0] === -90)).toBe(true)
  })

  /** Every drawn text with its position and measured box (requires 1:1 MakeFromText / drawTextBlob). */
  function textDraws(r: ReturnType<typeof runDraw>, size: number) {
    const draws = r.calls.filter((c) => c.method === "drawTextBlob")
    expect(draws.length, "every TextBlob is drawn once").toBe(r.texts.length)
    const font = new ck.Font(inter, size)
    const out = r.texts.map((text, i) => {
      const x = draws[i].args[1] as number
      const y = draws[i].args[2] as number
      return { text, x, y, right: x + measureText(ck, text, font) }
    })
    font.delete()
    return out
  }
  const expectNoOverlap = (labels: Array<{ x: number; right: number }>) => {
    const sorted = [...labels].sort((a, b) => a.x - b.x)
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].x).toBeGreaterThan(sorted[i - 1].right)
  }
  const stressBars = [
    { label: "A", value: 20 },
    { label: "B", value: 45 },
    { label: "C", value: 64 },
    { label: "D", value: 67 },
    { label: "E", value: 46 },
    { label: "F", value: 35 }
  ]

  it("LineChart xAxisLabels: every Nth label at full width, no overlap, first and last kept", () => {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    const r = runDraw(
      ck,
      renderChart("LineChart", {
        series: [{ name: "A", data: months.map((_, i) => ({ x: i, y: i })) }],
        xAxisLabels: months,
        width: 300,
        height: 180
      }),
      inter
    )
    expect(r.error).toBeNull()
    const drawn = textDraws(r, 10).filter((t) => months.includes(t.text))
    expect(drawn.length).toBeGreaterThan(2)
    expect(drawn.length).toBeLessThan(months.length)
    expect(drawn[0].text).toBe("January")
    expect(drawn.at(-1)!.text).toBe("December")
    expectNoOverlap(drawn)
    for (const t of drawn) {
      expect(t.x).toBeGreaterThanOrEqual(0)
      expect(t.right).toBeLessThanOrEqual(300 + 0.01)
    }
  })

  it("LineChart ellipsizes xAxisLabels only when even the first and last cannot fit", () => {
    const labels = Array.from({ length: 12 }, (_, i) => `Mittwoch, ${i + 1}. Dezember 2026`)
    const r = runDraw(
      ck,
      renderChart("LineChart", {
        series: [{ name: "A", data: labels.map((_, i) => ({ x: i, y: i })) }],
        xAxisLabels: labels,
        width: 250
      }),
      inter
    )
    expect(r.error).toBeNull()
    const drawn = textDraws(r, 10).filter((t) => t.text.startsWith("Mitt") || t.text === "...")
    expect(drawn.length).toBe(2)
    for (const t of drawn) expect(t.text.endsWith("...")).toBe(true)
    expectNoOverlap(drawn)

    // With room for full labels nothing is ellipsized
    const wide = runDraw(
      ck,
      renderChart("LineChart", {
        series: [{ name: "A", data: labels.map((_, i) => ({ x: i, y: i })) }],
        xAxisLabels: labels,
        width: 800
      }),
      inter
    )
    const full = textDraws(wide, 10).filter((t) => t.text.startsWith("Mitt"))
    expect(full.length).toBeGreaterThan(1)
    for (const t of full) expect(labels).toContain(t.text)
    expectNoOverlap(full)
  })

  it("LineChart numeric x tick labels sit just under the axis (no title space without xAxisLabel)", () => {
    const props = { series: [{ name: "A", data: [{ x: 0, y: 1 }, { x: 15, y: 3 }] }], width: 300, height: 180, showGrid: false }
    const r = runDraw(ck, renderChart("LineChart", props), inter)
    // The x axis is the horizontal path spanning the plot at the bottom
    const axisY = Math.max(...r.calls.filter((c) => c.method === "drawPath" && c.pathBounds![1] === c.pathBounds![3]).map((c) => c.pathBounds![1]))
    const ticks = textDraws(r, 10).filter((t) => t.y > axisY)
    expect(ticks.length).toBeGreaterThan(1)
    // baseline = axis + gap + font size: no ~30px gap
    for (const t of ticks) expect(t.y - axisY).toBeLessThanOrEqual(16)
    // Labels are centred on their tick: the "0" label straddles the axis start
    const zero = ticks.find((t) => t.text === "0")!
    expect(zero.x).toBeLessThan(50)
    expect(zero.right).toBeGreaterThan(50)

    const titled = runDraw(ck, renderChart("LineChart", { ...props, xAxisLabel: "Time" }), inter)
    const title = textDraws(titled, 10).find((t) => t.text === "Time")!
    const titledTicks = textDraws(titled, 10).filter((t) => /^\d+$/.test(t.text) && t.y > 120)
    for (const t of titledTicks) expect(title.y).toBeGreaterThan(t.y + 10)
  })

  it("BarChart horizontal: value tick labels are spread along the axis, not stacked", () => {
    const r = runDraw(ck, renderChart("BarChart", { data: stressBars, horizontal: true, width: 300, height: 180 }), inter)
    expect(r.error).toBeNull()
    const texts = textDraws(r, 12)
    const bottom = Math.max(...texts.map((t) => t.y))
    const ticks = texts.filter((t) => t.y === bottom)
    expect(ticks.length).toBeGreaterThanOrEqual(3)
    expect(new Set(ticks.map((t) => Math.round(t.x))).size).toBe(ticks.length)
    expectNoOverlap(ticks)
    for (const t of ticks) {
      expect(t.x).toBeGreaterThanOrEqual(0)
      expect(t.right).toBeLessThanOrEqual(300 + 0.01)
    }
    // Category labels fit left of the bars
    const bars = r.calls.filter((c) => c.method === "drawRect").map((c) => c.args[0] as Float32Array)
    const barsLeft = Math.min(...bars.map((b) => b[0]))
    for (const t of texts.filter((t) => /^[A-F]$/.test(t.text))) expect(t.right).toBeLessThan(barsLeft)
  })

  it("BarChart vertical: short category labels are upright and just under the axis", () => {
    const r = runDraw(ck, renderChart("BarChart", { data: stressBars, width: 300, height: 180 }), inter)
    expect(r.calls.some((c) => c.method === "rotate")).toBe(false)
    const bars = r.calls.filter((c) => c.method === "drawRect").map((c) => c.args[0] as Float32Array)
    const axisY = Math.max(...bars.map((b) => b[3]))
    const labels = textDraws(r, 12).filter((t) => /^[A-F]$/.test(t.text))
    expect(labels).toHaveLength(6)
    for (const t of labels) {
      expect(t.y).toBeGreaterThan(axisY)
      expect(t.y - axisY).toBeLessThanOrEqual(20)
    }
    // Long labels that do not fit their slot are still rotated
    const long = runDraw(
      ck,
      renderChart("BarChart", { data: stressBars.map((b) => ({ ...b, label: `Category ${b.label}` })), width: 300, height: 180 }),
      inter
    )
    expect(long.calls.some((c) => c.method === "rotate")).toBe(true)
  })

  it("PieChart legend wraps into rows that stay inside the canvas, below the pie", () => {
    const data = [
      { label: "North", value: 9 },
      { label: "South", value: 39 },
      { label: "East", value: 29 },
      { label: "West", value: 24 }
    ]
    const r = runDraw(ck, renderChart("PieChart", { data, width: 300, height: 180, showLegend: true, showPercentages: true }), inter)
    expect(r.error).toBeNull()
    const legend = textDraws(r, 11).filter((t) => t.text.includes("("))
    expect(legend).toHaveLength(4)
    expect(new Set(legend.map((t) => t.y)).size).toBeGreaterThan(1)
    for (const t of legend) {
      expect(t.x).toBeGreaterThanOrEqual(0)
      expect(t.right).toBeLessThanOrEqual(300)
      expect(t.y).toBeLessThanOrEqual(180)
    }
    // Slices end above the first legend row
    const pieBottom = Math.max(...r.calls.filter((c) => c.method === "drawPath").map((c) => c.pathBounds![3]))
    const firstRowTop = Math.min(...legend.map((t) => t.y)) - 11
    expect(pieBottom).toBeLessThanOrEqual(firstRowTop)
  })

  it("CandlestickChart date labels are drawn in full (not all ellipsized) and do not overlap", () => {
    const data = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 102 + i,
      volume: 100
    }))
    const r = runDraw(ck, renderChart("CandlestickChart", { data, width: 300, height: 180 }), inter)
    expect(r.error).toBeNull()
    const dates = textDraws(r, 10).filter((t) => t.text.startsWith("20") || t.text.endsWith("..."))
    expect(dates.length).toBeGreaterThan(1)
    for (const t of dates) expect(data.map((d) => d.date)).toContain(t.text)
    expect(dates[0].text).toBe("2026-01-01")
    expectNoOverlap(dates)
  })

  it("GaugeChart fits its arc, ticks and labels inside the canvas", () => {
    for (const props of [
      { value: 72, width: 300, height: 180 },
      { value: 35, width: 300, height: 180, label: "CPU" },
      { value: 50, width: 200, height: 300 },
      { value: 50, width: 120, height: 60, startAngle: 180, endAngle: 360 }
    ]) {
      const r = runDraw(ck, renderChart("GaugeChart", { ...props, animate: false }), inter)
      expect(r.error).toBeNull()
      const where = JSON.stringify(props)
      for (const c of r.calls.filter((c) => c.method === "drawPath")) {
        const [l, t, rt, b] = c.pathBounds!
        expect(l, where).toBeGreaterThanOrEqual(-0.5)
        expect(t, where).toBeGreaterThanOrEqual(-0.5)
        expect(rt, where).toBeLessThanOrEqual(props.width + 0.5)
        expect(b, where).toBeLessThanOrEqual(props.height + 0.5)
      }
      for (const c of r.calls.filter((c) => c.method === "drawLine")) {
        const [x1, y1, x2, y2] = c.args as number[]
        for (const x of [x1, x2]) expect(x, where).toBeGreaterThanOrEqual(0)
        for (const x of [x1, x2]) expect(x, where).toBeLessThanOrEqual(props.width)
        for (const y of [y1, y2]) expect(y, where).toBeGreaterThanOrEqual(0)
        for (const y of [y1, y2]) expect(y, where).toBeLessThanOrEqual(props.height)
      }
      for (const t of textDraws(r, 10)) {
        expect(t.x, `${where} ${t.text}`).toBeGreaterThanOrEqual(0)
        expect(t.y, `${where} ${t.text}`).toBeLessThanOrEqual(props.height)
      }
    }
  })
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  /** y of the x axis: the lowest horizontal path spanning the plot. */
  const xAxisY = (r: ReturnType<typeof runDraw>) =>
    Math.max(...r.calls.filter((c) => c.method === "drawPath" && Math.abs(c.pathBounds![1] - c.pathBounds![3]) < 0.01 && c.pathBounds![2] - c.pathBounds![0] > 100).map((c) => c.pathBounds![1]))

  it("AreaChart x labels sit just under the axis, centred, every Nth at full width", () => {
    for (const showLegend of [false, true]) {
      const r = runDraw(
        ck,
        renderChart("AreaChart", {
          series: [{ name: "A", data: months.map((_, i) => ({ x: i, y: i + 1 })) }, { name: "B", data: months.map((_, i) => ({ x: i, y: 2 })) }],
          xAxisLabels: months,
          showLegend,
          width: 300,
          height: 180
        }),
        inter
      )
      expect(r.error).toBeNull()
      const axisY = xAxisY(r)
      const drawn = textDraws(r, 10).filter((t) => months.includes(t.text))
      expect(drawn.length).toBeGreaterThan(2)
      expect(drawn[0].text).toBe("January")
      expect(drawn.at(-1)!.text).toBe("December")
      expectNoOverlap(drawn)
      for (const t of drawn) {
        expect(t.y).toBeGreaterThan(axisY)
        expect(t.y - axisY).toBeLessThanOrEqual(16)
        expect(t.x).toBeGreaterThanOrEqual(0)
        expect(t.right).toBeLessThanOrEqual(300 + 0.01)
      }
      // No dead band under the labels: the legend (or the canvas edge) follows
      expect(180 - drawn[0].y).toBeLessThanOrEqual(showLegend ? 34 : 16)
    }
  })

  it("ScatterChart x tick labels sit just under the axis; axis titles do not collide with them", () => {
    const data = [{ x: 0, y: 1 }, { x: 20, y: 5 }]
    const r = runDraw(ck, renderChart("ScatterChart", { series: [{ name: "A", data }], width: 300, height: 180, showGrid: false }), inter)
    expect(r.error).toBeNull()
    const axisY = xAxisY(r)
    const ticks = textDraws(r, 10).filter((t) => t.y > axisY)
    expect(ticks.length).toBeGreaterThan(1)
    for (const t of ticks) expect(t.y - axisY).toBeLessThanOrEqual(16)
    const zero = ticks.find((t) => t.text === "0")!
    expect((zero.x + zero.right) / 2).toBeCloseTo(55, 0)

    const titled = runDraw(
      ck,
      renderChart("ScatterChart", { series: [{ name: "A", data }], width: 300, height: 180, showGrid: false, xAxisLabel: "Time", yAxisLabel: "Level" }),
      inter
    )
    const texts = textDraws(titled, 10)
    const title = texts.find((t) => t.text === "Time")!
    for (const t of texts.filter((t) => /^\d+$/.test(t.text) && t.y > 120)) expect(title.y).toBeGreaterThan(t.y + 10)
    // y tick labels stay right of the rotated y title (drawn around x = 12)
    for (const t of texts.filter((t) => /^\d+$/.test(t.text) && t.y < 150)) expect(t.x).toBeGreaterThan(18)
  })

  it("PieChart in-slice labels are centred and only drawn when they fit inside their slice", () => {
    const data = [
      { label: "A", value: 9 },
      { label: "B", value: 6 },
      { label: "C", value: 45 },
      { label: "D", value: 40 }
    ]
    for (const donut of [false, true]) {
      const r = runDraw(ck, renderChart("PieChart", { data, width: 300, height: 180, donut, showLegend: true }), inter)
      expect(r.error).toBeNull()
      const slices = r.calls.filter((c) => c.method === "drawPath").map((c) => c.pathBounds!)
      const left = Math.min(...slices.map((b) => b[0]))
      const right = Math.max(...slices.map((b) => b[2]))
      const top = Math.min(...slices.map((b) => b[1]))
      const bottom = Math.max(...slices.map((b) => b[3]))
      const cx = (left + right) / 2
      const cy = (top + bottom) / 2
      const radius = (right - left) / 2
      const inSlice = textDraws(r, 11).filter((t) => !t.text.includes("("))
      expect(inSlice.length).toBeGreaterThan(0)
      // The big slices are always labelled in full
      expect(inSlice.map((t) => t.text)).toEqual(expect.arrayContaining(["45%", "40%"]))
      for (const t of inSlice) {
        expect(t.text).toMatch(/^\d+%$/)
        // Every corner of the label box is inside the pie (no clipped "%")
        for (const [x, y] of [[t.x, t.y], [t.right, t.y], [t.x, t.y - 8], [t.right, t.y - 8]]) {
          expect(Math.hypot(x - cx, y - cy), t.text).toBeLessThanOrEqual(radius)
        }
      }
    }
    // Slices too narrow for their label skip it (the legend keeps the percentage)
    const pie = runDraw(ck, renderChart("PieChart", { data, width: 300, height: 180, showLegend: true }), inter)
    const pieTexts = textDraws(pie, 11).map((t) => t.text)
    expect(pieTexts).not.toContain("6%")
    expect(pieTexts).toContain("B (6%)")
  })
})
