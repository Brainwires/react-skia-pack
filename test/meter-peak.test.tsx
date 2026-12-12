// @vitest-environment jsdom
// SkiaMeter peak hold over time, observed through the drawn output: the peak
// indicator stays at the highest level for `peakHoldTime` ms, then decays to
// the current level.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { lastCaptured, resetCaptured } from "./helpers/canvas-stubs"
import { createFakeCanvasKit, createRecordingCanvas } from "./helpers/fake-canvaskit"
import { SkiaMeter } from "../src/widgets/skia-meter"

vi.mock("../src/skia-canvas", () => import("./helpers/canvas-stubs"))

const SEGMENTS = 10
const props = {
  min: 0,
  max: 100,
  segments: SEGMENTS,
  orientation: "horizontal" as const,
  width: 200,
  height: 30,
  peakHoldTime: 1000
}

/**
 * Draws the latest captured frame and returns the index of the segment the
 * peak indicator sits on (-1 when no peak is drawn). Draw order is: background,
 * one rrect per segment, then (if shown) the peak glow and the peak itself.
 */
function peakSegment(): number {
  const captured = lastCaptured("SkiaCanvas")
  if (!captured) throw new Error("no canvas captured")
  const { canvas, calls } = createRecordingCanvas()
  captured.props.onDraw(canvas, createFakeCanvasKit(), props.width, props.height, null)
  const rrects = calls.filter((c) => c.method === "drawRRect").map((c) => c.args[0] as Float32Array)
  const segments = rrects.slice(1, 1 + SEGMENTS)
  if (rrects.length === 1 + SEGMENTS) return -1
  expect(rrects).toHaveLength(1 + SEGMENTS + 2)
  const peakLeft = rrects[rrects.length - 1][0]
  return segments.findIndex((r) => Math.abs(r[0] - peakLeft) < 1e-6)
}

/**
 * Advances fake time one frame at a time, each step in its own act(), so state
 * set by a timer re-renders (and starts follow-up effects) at the right time
 * instead of when one big act() scope ends.
 */
const advance = (ms: number) => {
  for (let t = 0; t < ms; t += 16) act(() => void vi.advanceTimersByTime(Math.min(16, ms - t)))
}

beforeEach(() => {
  resetCaptured()
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"]
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("SkiaMeter peak hold", () => {
  it("holds the peak for peakHoldTime, then decays to the current level", () => {
    const { rerender } = render(<SkiaMeter {...props} value={90} />)
    expect(peakSegment()).toBe(8) // round(0.9 * 10) = 9 lit -> peak on index 8

    rerender(<SkiaMeter {...props} value={20} />)
    advance(400)
    // Level has fallen, the peak is still held
    expect(peakSegment()).toBe(8)

    advance(400) // t = 800ms < peakHoldTime
    expect(peakSegment()).toBe(8)

    advance(600) // past peakHoldTime + the 250ms decay animation
    expect(peakSegment()).toBe(1) // round(0.2 * 10) = 2 -> index 1
  })

  it("a new higher level raises the peak immediately", () => {
    const { rerender } = render(<SkiaMeter {...props} value={30} />)
    expect(peakSegment()).toBe(2)
    rerender(<SkiaMeter {...props} value={70} />)
    advance(300)
    expect(peakSegment()).toBe(6)
  })

  it("peakHoldTime={0} makes the peak follow the level", () => {
    const { rerender } = render(<SkiaMeter {...props} peakHoldTime={0} value={90} />)
    rerender(<SkiaMeter {...props} peakHoldTime={0} value={20} />)
    advance(400)
    expect(peakSegment()).toBe(1)
  })

  it("showPeak={false} draws no peak indicator", () => {
    render(<SkiaMeter {...props} showPeak={false} value={90} />)
    expect(peakSegment()).toBe(-1)
  })
})
