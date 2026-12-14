// @vitest-environment jsdom
// Keyboard and pointer stepping of SkiaSlider / SkiaRangeSlider / SkiaKnob:
// values snap to the step grid counted from `min` and carry no float error.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { lastCaptured, resetCaptured } from "./helpers/canvas-stubs"
import { SkiaSlider } from "../src/widgets/skia-slider"
import { SkiaRangeSlider } from "../src/widgets/skia-range-slider"
import { SkiaKnob } from "../src/widgets/skia-knob"

vi.mock("../src/skia-canvas", () => import("./helpers/canvas-stubs"))
vi.mock("../src/skia-interactive-canvas", () => import("./helpers/canvas-stubs"))

beforeEach(() => resetCaptured())
afterEach(() => cleanup())

const pointer = (x: number, y: number) => ({
  x, y, pressure: 0.5, pointerId: 1, pointerType: "mouse" as const, isPrimary: true, buttons: 1,
  shiftKey: false, ctrlKey: false, altKey: false, metaKey: false
})

describe("SkiaSlider stepping", () => {
  it("arrow keys step on the grid counted from min", () => {
    const onChange = vi.fn()
    render(<SkiaSlider value={1} min={1} max={10} step={2} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" })
    expect(onChange).toHaveBeenLastCalledWith(3)
  })

  it("an off-grid value snaps onto the grid when stepped", () => {
    const onChange = vi.fn()
    render(<SkiaSlider value={4} min={1} max={10} step={2} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" })
    expect(onChange).toHaveBeenLastCalledWith(7) // 6 -> nearest of 5, 7 from min=1
  })

  it("decimal steps carry no float error", () => {
    const onChange = vi.fn()
    render(<SkiaSlider value={0.2} min={0} max={1} step={0.1} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" })
    expect(onChange).toHaveBeenLastCalledWith(0.3)
  })

  it("Home / End land exactly on min / max even when max is off-grid", () => {
    const onChange = vi.fn()
    render(<SkiaSlider value={3} min={1} max={10} step={2} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" })
    expect(onChange).toHaveBeenLastCalledWith(10)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "Home" })
    expect(onChange).toHaveBeenLastCalledWith(1)
  })

  it("pointer positions snap on the grid counted from min", () => {
    const onChange = vi.fn()
    render(<SkiaSlider value={1} min={1} max={10} step={2} width={200} thumbRadius={8} onChange={onChange} />)
    const canvas = lastCaptured("SkiaInteractiveCanvas")!
    // 40% of the 184px track -> raw 4.6 -> grid 1, 3, 5, ... -> 5
    act(() => canvas.props.onPointerDown(pointer(8 + 0.4 * 184, 20)))
    expect(onChange).toHaveBeenLastCalledWith(5)
  })
})

describe("SkiaRangeSlider stepping", () => {
  it("thumb arrow keys snap from min", () => {
    const onChange = vi.fn()
    render(<SkiaRangeSlider value={[1, 9]} min={1} max={10} step={2} onChange={onChange} />)
    const [start] = screen.getAllByRole("slider")
    fireEvent.keyDown(start, { key: "ArrowRight" })
    expect(onChange).toHaveBeenLastCalledWith([3, 9])
  })
})

describe("SkiaKnob stepping", () => {
  it("arrow keys snap from min with decimal steps", () => {
    const onChange = vi.fn()
    render(<SkiaKnob value={0.5} min={0.5} max={2} step={0.25} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowUp" })
    expect(onChange).toHaveBeenLastCalledWith(0.75)
    fireEvent.keyDown(screen.getByRole("slider"), { key: "PageUp" })
    // bigStep = max(0.25, 1.5 / 10) = 0.25
    expect(onChange).toHaveBeenLastCalledWith(0.75)
  })
})
