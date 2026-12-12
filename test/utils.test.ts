import { afterEach, describe, expect, it, vi } from "vitest"
import { calculateDomain, calculateTicks, formatAxisValue, scaleValue, createLinearScale } from "../src/utils/scales"
import { max, min, mod, roundToStep, smoothStep, smootherStep } from "../src/utils/math"
import { SERIES_COLORS, createColor, getSeriesColor, getThemeColors, withAlpha, LIGHT_THEME, DARK_THEME } from "../src/utils/colors"
import {
  createAnimation,
  easing,
  interpolateKeyframes,
  interpolateMultiple,
  stagger
} from "../src/utils/animation"
import { directionToValue, keyToDirection, normalizePointerEvent } from "../src/utils/interaction"

describe("scales.calculateTicks", () => {
  it("produces nice ticks for a normal range", () => {
    expect(calculateTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100])
  })

  it("min === max returns the single value", () => {
    expect(calculateTicks(5, 5)).toEqual([5])
  })

  it("non-finite bounds never throw", () => {
    expect(calculateTicks(NaN, 3)).toEqual([3])
    expect(calculateTicks(3, NaN)).toEqual([3])
    expect(calculateTicks(NaN, NaN)).toEqual([])
    expect(calculateTicks(-Infinity, Infinity)).toEqual([])
  })

  it("swaps reversed bounds and treats targetCount <= 0 as 1", () => {
    const t = calculateTicks(10, 0, 0)
    expect(t.length).toBeGreaterThan(0)
    expect(t.every((v) => v >= 0 && v <= 10)).toBe(true)
  })

  it("terminates near the float resolution limit (1e16)", () => {
    const t = calculateTicks(1e16, 1e16 + 4, 5)
    expect(t.length).toBeGreaterThan(0)
    expect(t.length).toBeLessThanOrEqual(1000)
    expect(t.every(Number.isFinite)).toBe(true)
  })

  it("an infinite range returns the bounds", () => {
    expect(calculateTicks(0, 1e308 * 10)).toEqual([0])
    expect(calculateTicks(-1e308, 1e308)).toEqual([-1e308, 1e308])
  })
})

describe("scales.calculateDomain / scaleValue / formatAxisValue", () => {
  it("ignores non-finite values and handles empty input", () => {
    expect(calculateDomain([])).toEqual([0, 1])
    expect(calculateDomain([NaN, Infinity])).toEqual([0, 1])
  })

  it("expands an all-equal domain", () => {
    expect(calculateDomain([0, 0])).toEqual([-1, 1])
    const [lo, hi] = calculateDomain([5, 5])
    expect(lo).toBeLessThan(5)
    expect(hi).toBeGreaterThan(5)
  })

  it("handles 300k values without spreading into Math.min/max", () => {
    const values = Array.from({ length: 300_000 }, (_, i) => i)
    const [lo, hi] = calculateDomain(values, 0)
    expect(lo).toBe(0)
    expect(hi).toBe(299_999)
  })

  it("scaleValue maps a zero-width domain without NaN", () => {
    expect(scaleValue(createLinearScale([3, 3], [0, 100]), 3)).toBe(0)
  })

  it("formatAxisValue", () => {
    expect(formatAxisValue(1_500_000)).toBe("1.5M")
    expect(formatAxisValue(2500)).toBe("2.5K")
    expect(formatAxisValue(0.5)).toBe("0.50")
    expect(formatAxisValue(7)).toBe("7")
    expect(formatAxisValue(7.25)).toBe("7.3")
  })
})

describe("math", () => {
  const big = Array.from({ length: 300_000 }, (_, i) => i)

  it("min/max over 300k values (no call-stack overflow)", () => {
    expect(min(big)).toBe(0)
    expect(max(big)).toBe(299_999)
  })

  it("min/max: empty → 0, NaN propagates like Math.min/max", () => {
    expect(min([])).toBe(0)
    expect(max([])).toBe(0)
    expect(min([1, NaN])).toBeNaN()
    expect(max([NaN, 1])).toBeNaN()
  })

  it("mod is a true modulo", () => {
    expect(mod(-1, 3)).toBe(2)
    expect(mod(4, 3)).toBe(1)
    expect(mod(1, 0)).toBeNaN()
  })

  it("smoothStep / smootherStep degrade to a hard step for equal edges", () => {
    expect(smoothStep(1, 1, 0)).toBe(0)
    expect(smoothStep(1, 1, 1)).toBe(1)
    expect(smootherStep(2, 2, 3)).toBe(1)
    expect(smoothStep(0, 1, 0.5)).toBeCloseTo(0.5)
  })

  describe("roundToStep", () => {
    it("snaps from 0 by default (backward compatible)", () => {
      expect(roundToStep(7, 5)).toBe(5)
      expect(roundToStep(8, 5)).toBe(10)
      expect(roundToStep(3, 0)).toBe(3)
    })

    it("snaps from min when given", () => {
      expect(roundToStep(2, 2, 1)).toBe(3) // grid 1, 3, 5, ...
      expect(roundToStep(4.1, 2, 1)).toBe(5)
      expect(roundToStep(1.9, 2, 1)).toBe(1)
      expect(roundToStep(-4, 3, -10)).toBe(-4)
      expect(roundToStep(-5, 3, -10)).toBe(-4)
    })

    it("rounds away float error", () => {
      expect(roundToStep(0.1 + 0.2, 0.1)).toBe(0.3)
      expect(roundToStep(0.7, 0.1)).toBe(0.7)
      expect(roundToStep(1.15, 0.05, 0.05)).toBe(1.15)
      expect(roundToStep(0.30000000000000004, 0.1, 0)).toBe(0.3)
      expect(roundToStep(3e-7, 1e-7)).toBe(3e-7)
    })

    it("keeps non-finite / degenerate inputs safe", () => {
      expect(roundToStep(5, NaN)).toBe(5)
      expect(roundToStep(5, 1, NaN)).toBe(5)
      expect(roundToStep(NaN, 1)).toBeNaN()
    })
  })
})

describe("colors", () => {
  it("getSeriesColor wraps any integer and falls back for non-finite", () => {
    expect(getSeriesColor(0)).toBe(SERIES_COLORS[0])
    expect(getSeriesColor(SERIES_COLORS.length)).toBe(SERIES_COLORS[0])
    expect(getSeriesColor(-1)).toBe(SERIES_COLORS[SERIES_COLORS.length - 1])
    expect(getSeriesColor(NaN)).toBe(SERIES_COLORS[0])
    expect(getSeriesColor(Infinity)).toBe(SERIES_COLORS[0])
    expect(getSeriesColor(1.7)).toBe(SERIES_COLORS[1])
  })

  it("withAlpha / theme / createColor", () => {
    expect(withAlpha([0.1, 0.2, 0.3, 1], 0.5)).toEqual([0.1, 0.2, 0.3, 0.5])
    expect(getThemeColors(false)).toBe(LIGHT_THEME)
    expect(getThemeColors(true)).toBe(DARK_THEME)
    const ck = { Color4f: (r: number, g: number, b: number, a: number) => new Float32Array([r, g, b, a]) }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(Array.from(createColor(ck as any, [1, 0, 0, 0.5]))).toEqual([1, 0, 0, 0.5])
  })
})

describe("animation pure functions", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Node has no requestAnimationFrame: emulate it on top of faked timers. */
  const useFakeFrames = () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      setTimeout(() => cb(performance.now()), 16) as unknown as number
    )
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id))
  }

  it("easings hit their endpoints", () => {
    for (const [name, fn] of Object.entries(easing)) {
      expect(fn(0), `${name}(0)`).toBeCloseTo(0, 6)
      expect(fn(1), `${name}(1)`).toBeCloseTo(1, 6)
    }
  })

  it("interpolateKeyframes clamps outside the keyframe range", () => {
    const kf = [{ offset: 0.2, value: 10 }, { offset: 0.8, value: 20 }]
    expect(interpolateKeyframes(0, kf)).toBe(10)
    expect(interpolateKeyframes(1, kf)).toBe(20)
    expect(interpolateKeyframes(0.5, kf)).toBeCloseTo(15)
    expect(interpolateKeyframes(NaN, kf)).toBe(10)
    const kfo = [{ offset: 0.5, value: { a: 1 } }, { offset: 1, value: { a: 3 } }]
    expect(interpolateKeyframes(0, kfo).a).toBe(1)
    expect(interpolateKeyframes(0.75, kfo).a).toBeCloseTo(2)
    expect(() => interpolateKeyframes(0.5, [])).toThrow()
  })

  it("interpolateMultiple / stagger", () => {
    expect(interpolateMultiple(0.5, [0, 10, 20])).toBeCloseTo(10)
    expect(interpolateMultiple(1, [0, 10, 20])).toBe(20)
    expect(interpolateMultiple(0.3, [])).toBe(0)
    expect(stagger(3, { delayPerItem: 10 })).toEqual([0, 10, 20])
    expect(stagger(3, { delayPerItem: 10, from: "end" })).toEqual([20, 10, 0])
  })

  it("createAnimation with duration 0 completes on the first frame with finite values", () => {
    useFakeFrames()
    const seen: number[] = []
    const done = vi.fn()
    createAnimation(0, 10, { duration: 0, onUpdate: (v) => seen.push(v), onComplete: done })
    vi.advanceTimersByTime(20)
    expect(done).toHaveBeenCalledTimes(1)
    expect(seen.every(Number.isFinite)).toBe(true)
    expect(seen.at(-1)).toBe(10)
  })

  it("createAnimation cancel stops further updates", () => {
    useFakeFrames()
    const onUpdate = vi.fn()
    const done = vi.fn()
    const cancel = createAnimation(0, 10, { duration: 1000, onUpdate, onComplete: done })
    vi.advanceTimersByTime(50)
    const calls = onUpdate.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    cancel()
    vi.advanceTimersByTime(2000)
    expect(onUpdate.mock.calls.length).toBe(calls)
    expect(done).not.toHaveBeenCalled()
  })
})

describe("interaction", () => {
  const ev = {
    clientX: 5, clientY: 7, pressure: 0, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0,
    shiftKey: false, ctrlKey: false, altKey: false, metaKey: false
  }
  const withDpr = (dpr: number, fn: () => void) => {
    vi.stubGlobal("window", { devicePixelRatio: dpr })
    try {
      fn()
    } finally {
      vi.unstubAllGlobals()
    }
  }

  it("normalizePointerEvent: zero-size canvas yields finite CSS offsets", () => {
    withDpr(2, () => {
      const canvas = { width: 0, height: 0, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = normalizePointerEvent(ev as any, canvas as any)
      expect(n.x).toBe(5)
      expect(n.y).toBe(7)
    })
  })

  it("normalizePointerEvent: maps to logical coordinates with dpr", () => {
    withDpr(2, () => {
      const canvas = { width: 200, height: 100, getBoundingClientRect: () => ({ left: 10, top: 10, width: 100, height: 50 }) }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = normalizePointerEvent({ ...ev, clientX: 60, clientY: 35 } as any, canvas as any)
      expect(n.x).toBe(50)
      expect(n.y).toBe(25)
      expect(n.pointerId).toBe(1)
    })
  })

  it("keyToDirection / directionToValue", () => {
    expect(keyToDirection("ArrowUp")).toBe("up")
    expect(keyToDirection("a")).toBeNull()
    expect(directionToValue("right", "horizontal")).toBe(1)
    expect(directionToValue("left", "horizontal")).toBe(-1)
  })
})
