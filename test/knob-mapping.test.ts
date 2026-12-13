// Knob pointer -> angle mapping (pure function used by SkiaKnob's angular /
// hybrid modes). Angles are Skia degrees: 0 = 3 o'clock, clockwise.
import { describe, expect, it } from "vitest"
import { pointerToKnobAngle, separateLabels, snapToStep, valueToRatio } from "../src/widgets/widget-utils"

const dirOf = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]

describe("pointerToKnobAngle (default sweep 135 -> 405 through the top)", () => {
  it.each([
    ["straight up = 50%", [0, -1], 270],
    ["right = 83.3%", [1, 0], 360],
    ["left = 16.7%", [-1, 0], 180],
    ["start direction = start", dirOf(135), 135],
    ["end direction = end", dirOf(45), 405],
    ["dead zone near start snaps to start", dirOf(100), 135],
    ["dead zone near end snaps to end", dirOf(80), 405]
  ] as const)("%s", (_name, [dx, dy], expected) => {
    expect(pointerToKnobAngle(dx, dy, 135, 405)).toBeCloseTo(expected, 6)
  })

  it("zero vector and zero sweep return the start angle", () => {
    expect(pointerToKnobAngle(0, 0, 135, 405)).toBe(135)
    expect(pointerToKnobAngle(1, 0, 90, 90)).toBe(90)
  })
})

describe("pointerToKnobAngle round trip", () => {
  const sweeps: Array<[number, number]> = [[135, 405], [-90, 180], [0, 360], [200, 100], [-225, 45]]
  const values = Array.from({ length: 41 }, (_, i) => i * 2.5)
  it.each(sweeps)("sweep [%d, %d]: pointing at value v's indicator returns v", (s, e) => {
    for (const v of values) {
      const a = s + (v / 100) * (e - s)
      const mapped = pointerToKnobAngle(...dirOf(a), s, e)
      const back = ((mapped - s) / (e - s)) * 100
      // 0% and 100% coincide for a full 360 sweep
      const fullTurnEnd = Math.abs(e - s) === 360 && (v === 0 || v === 100)
      if (fullTurnEnd) expect([0, 100].some((x) => Math.abs(back - x) < 1e-6), `v=${v} back=${back}`).toBe(true)
      else expect(back, `v=${v}`).toBeCloseTo(v, 6)
    }
  })
})

describe("widget helpers", () => {
  it("valueToRatio guards empty ranges and clamps", () => {
    expect(valueToRatio(5, 5, 5)).toBe(0)
    expect(valueToRatio(15, 0, 10)).toBe(1)
    expect(valueToRatio(-5, 0, 10)).toBe(0)
    expect(valueToRatio(NaN, 0, 10)).toBe(0)
  })

  it("snapToStep snaps from min and clamps into range", () => {
    expect(snapToStep(2, 2, 1, 9)).toBe(3)
    expect(snapToStep(100, 2, 1, 9)).toBe(9)
    expect(snapToStep(-100, 2, 1, 9)).toBe(1)
    expect(snapToStep(0.1 + 0.2, 0.1, 0, 1)).toBe(0.3)
    // reversed bounds behave like [min(min,max), max(min,max)]
    expect(snapToStep(4, 2, 9, 1)).toBe(5)
  })

  it("separateLabels leaves distant labels on their anchors (clamped inside the bounds)", () => {
    expect(separateLabels(50, 10, 150, 10, 4, 0, 200)).toEqual([50, 150])
    expect(separateLabels(2, 10, 150, 10, 4, 0, 200)).toEqual([10, 150])
  })

  it("separateLabels pushes close labels apart around their midpoint and back inside", () => {
    expect(separateLabels(100, 10, 102, 10, 4, 0, 200)).toEqual([89, 113])
    // At the right edge the pair shifts left
    expect(separateLabels(199, 10, 200, 10, 4, 0, 200)).toEqual([166, 190])
    // At the left edge it shifts right
    expect(separateLabels(0, 10, 0, 10, 4, 0, 200)).toEqual([10, 34])
  })

  it("separateLabels returns null when both labels cannot fit", () => {
    expect(separateLabels(20, 10, 22, 10, 4, 0, 43)).toBeNull()
    expect(separateLabels(20, 10, 22, 10, 4, 0, 44)).toEqual([10, 34])
  })
})
