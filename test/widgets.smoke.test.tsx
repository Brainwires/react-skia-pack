/* eslint-disable @typescript-eslint/no-explicit-any */
// Widget smoke suite: renders each widget scenario with react-dom/server (the
// canvas components are stubbed to capture onDraw), then runs every captured
// draw callback on a real CanvasKit 0.42 raster surface (interactive canvases
// under several interaction states), checking for throws, non-finite numbers
// and leaked native objects. Also checks the accessible markup.
import { beforeAll, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { captured, resetCaptured, type CapturedCanvas } from "./helpers/canvas-stubs"
import { getCanvasKit, loadBundledTypeface, loadTestTypeface } from "./helpers/canvaskit"
import { runDraw, type DrawResult } from "./helpers/draw"
import { measureText } from "../src/primitives/text"
import type { Typeface } from "canvaskit-wasm"

vi.mock("../src/skia-canvas", () => import("./helpers/canvas-stubs"))
vi.mock("../src/skia-interactive-canvas", () => import("./helpers/canvas-stubs"))

const W: Record<string, any> = await import("../src/widgets")
const ck = await getCanvasKit()
const { typeface } = loadTestTypeface(ck)
// Layout checks always use the bundled Inter (independent of TEST_FONT).
const inter = loadBundledTypeface(ck)

const interactionStates = [
  { isHovering: false, isPressed: false, pointerPosition: null, activePointerId: null },
  { isHovering: true, isPressed: false, pointerPosition: { x: 5, y: 5 }, activePointerId: null },
  { isHovering: true, isPressed: true, pointerPosition: { x: 5, y: 5 }, activePointerId: 1 }
]

interface Rendered {
  html: string
  canvases: CapturedCanvas[]
  frames: Array<DrawResult & { kind: string; state: number }>
}

/** Renders and draws every canvas; state 0 is drawn with `firstTypeface`, the others with null. */
function render(Component: any, props: any, firstTypeface: Typeface | null = typeface): Rendered {
  resetCaptured()
  const html = renderToStaticMarkup(createElement(Component, props))
  const canvases = [...captured]
  const frames: Rendered["frames"] = []
  for (const c of canvases) {
    const states = c.kind === "SkiaInteractiveCanvas" ? interactionStates : [undefined]
    states.forEach((state, si) => {
      const tf = si === 0 ? firstTypeface : null
      const r = state ? runDraw(ck, c.props, tf, state) : runDraw(ck, c.props, tf)
      frames.push({ ...r, kind: c.kind, state: si })
    })
  }
  return { html, canvases, frames }
}

const noop = () => {}
const scenarios: Array<[string, string, Record<string, unknown>]> = [
  // Slider
  ["Slider default", "SkiaSlider", { value: 50, onChange: noop }],
  ["Slider out of range high", "SkiaSlider", { value: 150, showValue: true, showTicks: true }],
  ["Slider out of range low", "SkiaSlider", { value: -10, showValue: true }],
  ["Slider min===max", "SkiaSlider", { value: 5, min: 5, max: 5, showValue: true, showTicks: true }],
  ["Slider tiny width", "SkiaSlider", { value: 5, width: 10, height: 10, thumbRadius: 8 }],
  ["Slider vertical", "SkiaSlider", { value: 30, orientation: "vertical", width: 40, height: 200, showValue: true, showTicks: true, tickCount: 0 }],
  ["Slider disabled formatValue", "SkiaSlider", { value: 30, disabled: true, formatValue: (v: number) => `${v} dB`, "aria-label": "Gain" }],
  ["Slider NaN value", "SkiaSlider", { value: NaN, showValue: true }],
  // Range slider
  ["Range default", "SkiaRangeSlider", { value: [20, 80], showValues: true }],
  ["Range out of range", "SkiaRangeSlider", { value: [-50, 500], showValues: true }],
  ["Range min===max", "SkiaRangeSlider", { value: [3, 3], min: 3, max: 3, showValues: true }],
  ["Range vertical", "SkiaRangeSlider", { value: [10, 90], orientation: "vertical", width: 40, height: 200, showValues: true }],
  ["Range tiny", "SkiaRangeSlider", { value: [10, 90], width: 4, height: 4 }],
  // Knob
  ["Knob default", "SkiaKnob", { value: 50 }],
  ["Knob size 10", "SkiaKnob", { value: 50, size: 10 }],
  ["Knob size 300", "SkiaKnob", { value: 50, size: 300 }],
  ["Knob min===max", "SkiaKnob", { value: 1, min: 1, max: 1 }],
  ["Knob tickCount 1", "SkiaKnob", { value: 20, tickCount: 1 }],
  ["Knob tickCount 0", "SkiaKnob", { value: 20, tickCount: 0 }],
  ["Knob out of range", "SkiaKnob", { value: 1000, formatValue: (v: number) => `${v}%` }],
  ["Knob disabled", "SkiaKnob", { value: 0, disabled: true }],
  // Switch
  ["Switch on", "SkiaSwitch", { checked: true, "aria-label": "Wi-Fi" }],
  ["Switch off disabled", "SkiaSwitch", { checked: false, disabled: true }],
  ["Switch tiny", "SkiaSwitch", { checked: true, width: 6, height: 4 }],
  // Progress
  ["Progress linear", "SkiaProgress", { value: 40 }],
  ["Progress linear showValue", "SkiaProgress", { value: 40, showValue: true }],
  ["Progress linear showValue h=8", "SkiaProgress", { value: 40, showValue: true, height: 8 }],
  ["Progress linear 150", "SkiaProgress", { value: 150, showValue: true }],
  ["Progress linear NaN", "SkiaProgress", { value: NaN, showValue: true }],
  ["Progress circular", "SkiaProgress", { value: 70, variant: "circular", showValue: true }],
  ["Progress circular tiny", "SkiaProgress", { value: 70, variant: "circular", width: 4, strokeWidth: 10 }],
  ["Progress semicircular", "SkiaProgress", { value: -5, variant: "semicircular", showValue: true }],
  ["Indeterminate linear", "SkiaIndeterminateProgress", {}],
  ["Indeterminate circular", "SkiaIndeterminateProgress", { variant: "circular" }],
  // Meter
  ["Meter default", "SkiaMeter", { value: 70, showValue: true }],
  ["Meter segments=1", "SkiaMeter", { value: 70, segments: 1 }],
  ["Meter segments=0", "SkiaMeter", { value: 70, segments: 0 }],
  ["Meter segments=-3", "SkiaMeter", { value: 70, segments: -3 }],
  ["Meter segments=NaN", "SkiaMeter", { value: 70, segments: NaN }],
  ["Meter min===max", "SkiaMeter", { value: 7, min: 7, max: 7, showValue: true }],
  ["Meter horizontal", "SkiaMeter", { value: 100, orientation: "horizontal", width: 200, height: 30, showValue: true }],
  ["Meter tiny", "SkiaMeter", { value: 50, width: 2, height: 2, segments: 50 }],
  ["Meter out of range", "SkiaMeter", { value: 1e9 }],
  ["Meter colors=[]", "SkiaMeter", { value: 50, colors: [] }],
  ["VU mono", "SkiaVUMeter", { value: 0.8 }],
  ["VU stereo dB", "SkiaVUMeter", { leftValue: -6, rightValue: -80, useDb: true }],
  // Audio player
  ["Audio default", "SkiaAudioPlayer", { src: "/a.mp3" }],
  ["Audio frequency", "SkiaAudioPlayer", { src: "/a.mp3", visualizationMode: "frequency", frequencyBins: 0 }],
  ["Audio no viz", "SkiaAudioPlayer", { src: "/a.mp3", showVisualization: false }],
  ["Audio no controls", "SkiaAudioPlayer", { src: "/a.mp3", showControls: false, height: 40 }],
  ["Audio tiny", "SkiaAudioPlayer", { src: "/a.mp3", width: 20, height: 20 }],
  ["Audio no timeline", "SkiaAudioPlayer", { src: "/a.mp3", showTimeline: false }],
  ["Audio no volume", "SkiaAudioPlayer", { src: "/a.mp3", showVolume: false }]
]

const results = new Map<string, Rendered>()
beforeAll(() => {
  for (const [label, name, props] of scenarios) results.set(label, render(W[name], props))
})
const get = (label: string) => results.get(label)!

describe("widget draw scenarios", () => {
  it.each(scenarios)("%s", (label) => {
    const { canvases, frames } = get(label)
    expect(canvases.length, "no canvas captured").toBeGreaterThan(0)
    for (const f of frames) {
      const where = `${f.kind} state ${f.state}`
      expect(f.error, `${where}: onDraw threw`).toBeNull()
      expect(f.violations, `${where}: non-finite arguments`).toEqual([])
      expect(f.leaks, `${where}: leaked CanvasKit objects`).toEqual({})
    }
  })

  it("instrumentation sees CanvasKit objects (tracking works)", () => {
    expect(get("Slider default").frames.every((f) => f.created > 0)).toBe(true)
  })

  it.each(["Progress linear showValue", "Progress linear showValue h=8"])(
    "%s: value label baseline is inside the canvas",
    (label) => {
      const text = get(label).frames.flatMap((f) =>
        f.calls.filter((c) => c.method === "drawTextBlob").map((c) => ({ y: c.args[2] as number, h: f.height }))
      )
      // One text draw per interaction-free canvas frame
      expect(text.length).toBeGreaterThanOrEqual(1)
      for (const t of text) {
        expect(t.y).toBeGreaterThan(0)
        expect(t.y).toBeLessThanOrEqual(t.h)
      }
    }
  )
})

describe("widget markup / ARIA", () => {
  it("Slider exposes role, label and valuetext", () => {
    const html = get("Slider disabled formatValue").html
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-label="Gain"')
    expect(html).toContain('aria-valuetext="30 dB"')
  })

  it("Range slider has a group with two constrained slider thumbs", () => {
    const html = get("Range default").html
    expect(html.match(/role="slider"/g) ?? []).toHaveLength(2)
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-valuemax="80"')
    expect(html).toContain('aria-valuemin="20"')
  })

  it("Knob exposes aria-valuetext", () => {
    expect(get("Knob out of range").html).toContain('aria-valuetext="1000%"')
  })

  it("Switch exposes role, checked state and label", () => {
    const html = get("Switch on").html
    expect(html).toContain('role="switch"')
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('aria-label="Wi-Fi"')
  })

  it("Progress / indeterminate progress / meter roles", () => {
    expect(get("Progress linear").html).toContain('role="progressbar"')
    expect(get("Progress linear").html).toContain('aria-valuenow="40"')
    expect(get("Indeterminate linear").html).toContain('role="progressbar"')
    expect(get("Indeterminate linear").html).not.toContain("aria-valuenow")
    expect(get("Meter default").html).toContain('role="meter"')
    expect(get("Meter default").html).toContain('aria-valuenow="70"')
    expect(get("VU stereo dB").html).toContain('aria-label="Left"')
    expect(get("VU stereo dB").html).toContain('aria-label="Right"')
  })

  it("every widget role has an accessible name, defaulting when no label is given", () => {
    const named = (Component: any, props: Record<string, unknown>) => renderToStaticMarkup(createElement(Component, props))
    const cases: Array<[any, Record<string, unknown>, string, string]> = [
      [W.SkiaSlider, { value: 1, onChange: noop }, "slider", "Slider"],
      [W.SkiaKnob, { value: 1, onChange: noop }, "slider", "Knob"],
      [W.SkiaSwitch, { checked: false, onChange: noop }, "switch", "Switch"],
      [W.SkiaRangeSlider, { value: [1, 2], onChange: noop }, "group", "Range"],
      [W.SkiaProgress, { value: 1 }, "progressbar", "Progress"],
      [W.SkiaMeter, { value: 1 }, "meter", "Level"]
    ]
    for (const [Component, props, role, fallback] of cases) {
      expect(named(Component, props)).toMatch(new RegExp(`role="${role}"[^>]*aria-label="${fallback}"`))
      // The caller's label wins; aria-labelledby suppresses the fallback
      expect(named(Component, { ...props, "aria-label": "Custom" })).toContain('aria-label="Custom"')
      const labelledBy = named(Component, { ...props, "aria-labelledby": "lbl" })
      expect(labelledBy).toContain('aria-labelledby="lbl"')
      expect(labelledBy).not.toContain(`aria-label="${fallback}"`)
    }
  })

  it("Audio player has native overlay controls and no default crossOrigin", () => {
    const html = get("Audio default").html
    for (const name of ["Play", "Seek", "Volume", "Mute"]) expect(html).toContain(`aria-label="${name}"`)
    expect(html).not.toMatch(/crossorigin/i)
    expect(get("Audio no controls").html).toContain('aria-label="Play"')
  })

  it("Audio player visualization does not animate while paused", () => {
    resetCaptured()
    renderToStaticMarkup(createElement(W.SkiaAudioPlayer, { src: "/a.mp3" }))
    const viz = captured.find(
      (c) => c.kind === "SkiaInteractiveCanvas" && c.props.onPointerDown && !c.props.onPointerUp
    )
    expect(viz?.props.animate).toBe(false)
  })

  it("Audio player showTimeline={false} hides the seek control and time text", () => {
    const off = get("Audio no timeline")
    expect(off.html).not.toContain('aria-label="Seek"')
    expect(off.html).toContain('aria-label="Volume"')
    const on = get("Audio default")
    // Controls bar frame (state 0, with typeface): time text only when the timeline is shown
    const textCount = (r: Rendered) =>
      r.frames.filter((f) => f.state === 0).reduce((n, f) => n + f.texts.length, 0)
    expect(textCount(on)).toBeGreaterThan(0)
    expect(textCount(off)).toBe(0)
    // No progress overlay (a drawRect over the unplayed part) on the waveform
    const rects = (r: Rendered) =>
      r.frames.filter((f) => f.state === 0).reduce((n, f) => n + f.calls.filter((c) => c.method === "drawRect").length, 0)
    expect(rects(on)).toBeGreaterThan(0)
    expect(rects(off)).toBe(0)
  })

  it("Audio player showVolume={false} hides the volume slider and mute button", () => {
    const off = get("Audio no volume")
    expect(off.html).not.toContain('aria-label="Volume"')
    expect(off.html).not.toContain('aria-label="Mute"')
    expect(off.html).toContain('aria-label="Seek"')
    expect(off.html).toContain('aria-label="Play"')
    const circles = (r: Rendered) =>
      r.frames.filter((f) => f.state === 0).reduce((n, f) => n + f.calls.filter((c) => c.method === "drawCircle").length, 0)
    // Play button only, vs. play + mute + volume thumb
    expect(circles(off)).toBeLessThan(circles(get("Audio default")))
  })
})

describe("widget layout", () => {
  it("Slider value label clears the thumb and stays inside the canvas", () => {
    const r = render(W.SkiaSlider, { value: 40, onChange: noop, width: 280, height: 40, showValue: true }, inter)
    // State 0 is the frame drawn with the real typeface (idle thumb)
    const frame = r.frames.find((f) => f.state === 0)!
    expect(frame.error).toBeNull()
    const [, cy, radius] = frame.calls.filter((c) => c.method === "drawCircle").at(-1)!.args as number[]
    const label = frame.calls.find((c) => c.method === "drawTextBlob")!
    const baseline = label.args[2] as number
    const font = new ck.Font(inter, 12)
    const { descent, ascent } = font.getMetrics()
    font.delete()
    // A few px of clearance above the thumb
    expect(baseline + descent).toBeLessThanOrEqual(cy - radius - 3)
    expect(baseline + ascent).toBeGreaterThanOrEqual(0) // ascent is negative
    // Room below for the largest (pressed: 1.2x, plus 3px focus ring) thumb
    expect(cy + radius * 1.2 + 3).toBeLessThanOrEqual(40)
  })
  it("RangeSlider value labels clear their thumbs and stay inside the canvas", () => {
    for (const value of [[20, 70], [0, 100]]) {
      const r = render(W.SkiaRangeSlider, { value, onChange: noop, width: 280, height: 40, showValues: true }, inter)
      const frame = r.frames.find((f) => f.state === 0)!
      expect(frame.error).toBeNull()
      const thumbs = frame.calls.filter((c) => c.method === "drawCircle").map((c) => c.args as number[])
      const labels = frame.calls.filter((c) => c.method === "drawTextBlob")
      expect(labels).toHaveLength(2)
      const font = new ck.Font(inter, 11)
      const { descent, ascent } = font.getMetrics()
      font.delete()
      const cy = thumbs[0][1]
      const radius = Math.max(...thumbs.map((t) => t[2]))
      for (const label of labels) {
        const baseline = label.args[2] as number
        expect(baseline + descent).toBeLessThanOrEqual(cy - radius - 3)
        expect(baseline + ascent).toBeGreaterThanOrEqual(0) // ascent is negative
        expect(label.args[1] as number).toBeGreaterThanOrEqual(0)
      }
      // Room below for the largest (pressed: 1.15x, plus 3px focus ring) thumb
      expect(cy + radius * 1.15 + 3).toBeLessThanOrEqual(40)
    }
  })
  it("RangeSlider labels of close thumbs are pushed apart, not overlapped", () => {
    for (const value of [[50, 52], [0, 1], [99, 100]]) {
      const r = render(W.SkiaRangeSlider, { value, onChange: noop, width: 280, height: 40, showValues: true }, inter)
      const frame = r.frames.find((f) => f.state === 0)!
      const draws = frame.calls.filter((c) => c.method === "drawTextBlob")
      expect(frame.texts).toEqual(value.map(String))
      const font = new ck.Font(inter, 11)
      const boxes = frame.texts.map((text, i) => {
        const width = measureText(ck, text, font)
        const x = draws[i].args[1] as number // drawn left edge
        return { left: x, right: x + width }
      })
      font.delete()
      expect(boxes[0].right).toBeLessThan(boxes[1].left)
      expect(boxes[0].left).toBeGreaterThanOrEqual(0)
      expect(boxes[1].right).toBeLessThanOrEqual(280)
      // Both labels on one baseline
      expect(draws[0].args[2]).toBe(draws[1].args[2])
    }
  })
  it("RangeSlider combines the labels when the canvas is too narrow for both", () => {
    const r = render(W.SkiaRangeSlider, { value: [1000, 1001], min: 0, max: 2000, onChange: noop, width: 50, height: 40, showValues: true }, inter)
    const frame = r.frames.find((f) => f.state === 0)!
    expect(frame.texts).toEqual(["1000 – 1001"])
  })
  it("vertical RangeSlider labels of close thumbs do not overlap", () => {
    const r = render(
      W.SkiaRangeSlider,
      { value: [50, 51], orientation: "vertical", width: 60, height: 200, onChange: noop, showValues: true },
      inter
    )
    const frame = r.frames.find((f) => f.state === 0)!
    const ys = frame.calls.filter((c) => c.method === "drawTextBlob").map((c) => c.args[2] as number)
    expect(ys).toHaveLength(2)
    const font = new ck.Font(inter, 11)
    const { ascent, descent } = font.getMetrics()
    font.delete()
    expect(Math.abs(ys[0] - ys[1])).toBeGreaterThanOrEqual(descent - ascent)
  })
})
