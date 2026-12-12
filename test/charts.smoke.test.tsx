/* eslint-disable @typescript-eslint/no-explicit-any */
// Chart smoke suite: renders every fixture with react-dom/server (SkiaCanvas
// stubbed to capture onDraw), then runs the captured draw callback on a real
// CanvasKit 0.42 raster surface, checking for throws, non-finite numbers
// reaching CanvasKit, leaked native objects and a missing aria-label.
import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { captured, resetCaptured } from "./helpers/canvas-stubs"
import { getCanvasKit, typefaceModes } from "./helpers/canvaskit"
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
  const withFont = modes.find((m) => m.typeface !== null)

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
      withFont?.typeface ?? null
    )
    expect(r.error).toBeNull()
    expect(r.texts).toContain("Time (s)")
    expect(r.texts).toContain("Level")
    // The y title is drawn rotated
    expect(r.calls.some((c) => c.method === "rotate" && c.args[0] === -90)).toBe(true)
  })

  it.runIf(withFont)("LineChart ellipsizes long xAxisLabels by measured width", () => {
    const labels = Array.from({ length: 12 }, (_, i) => `Mittwoch, ${i + 1}. Dezember 2026`)
    const r = runDraw(
      ck,
      renderChart("LineChart", {
        series: [{ name: "A", data: labels.map((_, i) => ({ x: i, y: i })) }],
        xAxisLabels: labels
      }),
      withFont!.typeface
    )
    expect(r.error).toBeNull()
    const drawn = r.texts.filter((t) => t.startsWith("Mitt") || t === "...")
    expect(drawn.length).toBeGreaterThan(1)
    for (const t of drawn) expect(t.endsWith("...")).toBe(true)
    // Not the old fixed 5-character cut
    expect(drawn.some((t) => t.length > 8)).toBe(true)

    // Each label fits its slot: chart width 330 split into 11 gaps; every
    // drawn label stands for `step` slots, minus a 6px gap.
    const font = new ck.Font(withFont!.typeface, 10)
    const step = Math.ceil(12 / Math.max(2, Math.floor(330 / 50)))
    const maxWidth = step * (330 / 11) - 6
    for (const t of drawn) expect(measureText(ck, t, font)).toBeLessThanOrEqual(maxWidth + 0.01)
    font.delete()
  })
})
