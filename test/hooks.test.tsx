// @vitest-environment jsdom
// Hooks over time: useAnimation retargeting / cancellation, useSkia outside a
// provider, and the shared dark-theme MutationObserver.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook } from "@testing-library/react"
import { easing } from "../src/utils/animation"
import { useAnimation } from "../src/utils/animation-hooks"
import { useSkia } from "../src/skia-provider"
import { useIsDarkTheme } from "../src/internal/theme-store"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("useAnimation", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"]
    })
  })

  /** Advances fake time one frame per act(), so timer-driven renders happen on time. */
  const advance = (ms: number) => {
    for (let t = 0; t < ms; t += 16) act(() => void vi.advanceTimersByTime(Math.min(16, ms - t)))
  }

  it("animates to a new target and settles with isAnimating=false", () => {
    const { result, rerender } = renderHook(({ t }) => useAnimation(t, { duration: 100, easing: easing.linear }), {
      initialProps: { t: 0 }
    })
    expect(result.current).toEqual([0, false])
    rerender({ t: 100 })
    advance(48)
    const [mid, animating] = result.current
    expect(animating).toBe(true)
    expect(mid).toBeGreaterThan(20)
    expect(mid).toBeLessThan(80)
    advance(200)
    expect(result.current).toEqual([100, false])
  })

  it("a retarget mid-flight starts from the current animated value, not the old target", () => {
    const { result, rerender } = renderHook(({ t }) => useAnimation(t, { duration: 100, easing: easing.linear }), {
      initialProps: { t: 0 }
    })
    rerender({ t: 100 })
    advance(48)
    const before = result.current[0]
    expect(before).toBeGreaterThan(20)
    expect(before).toBeLessThan(80)

    rerender({ t: 0 })
    advance(16)
    const after = result.current[0]
    // Heading back down from `before` (a restart from 100 would be ~84 here)
    expect(after).toBeLessThanOrEqual(before)
    expect(after).toBeGreaterThan(before * 0.5)
    expect(result.current[1]).toBe(true)

    advance(200)
    expect(result.current).toEqual([0, false])
  })

  it("cancelling mid-flight (immediate) resets isAnimating", () => {
    const { result, rerender } = renderHook(
      ({ t, immediate }) => useAnimation(t, { duration: 100, easing: easing.linear, immediate }),
      { initialProps: { t: 0, immediate: false } }
    )
    rerender({ t: 100, immediate: false })
    advance(32)
    expect(result.current[1]).toBe(true)
    rerender({ t: 100, immediate: true })
    expect(result.current).toEqual([100, false])
    // No stale frames from the cancelled animation
    advance(200)
    expect(result.current).toEqual([100, false])
  })

  it("unmounting mid-flight cancels the frame loop", () => {
    const { rerender, unmount } = renderHook(({ t }) => useAnimation(t, { duration: 100 }), { initialProps: { t: 0 } })
    rerender({ t: 100 })
    advance(16)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("useSkia", () => {
  it("throws outside a SkiaProvider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(() => renderHook(() => useSkia())).toThrow(/SkiaProvider/)
  })
})

describe("theme store", () => {
  it("shares one MutationObserver between subscribers and disconnects after the last one", async () => {
    const RealObserver = globalThis.MutationObserver
    const created: Array<{ observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = []
    class CountingObserver extends RealObserver {
      observeSpy = vi.fn()
      disconnectSpy = vi.fn()
      constructor(cb: MutationCallback) {
        super(cb)
        created.push({ observe: this.observeSpy, disconnect: this.disconnectSpy })
      }
      observe(target: Node, options?: MutationObserverInit) {
        this.observeSpy(target, options)
        super.observe(target, options)
      }
      disconnect() {
        this.disconnectSpy()
        super.disconnect()
      }
    }
    vi.stubGlobal("MutationObserver", CountingObserver)
    try {
      document.documentElement.classList.remove("dark")
      const a = renderHook(() => useIsDarkTheme())
      const b = renderHook(() => useIsDarkTheme())
      expect(created).toHaveLength(1)
      expect(created[0].observe).toHaveBeenCalledTimes(1)
      expect(a.result.current).toBe(false)

      await act(async () => {
        document.documentElement.classList.add("dark")
      })
      expect(a.result.current).toBe(true)
      expect(b.result.current).toBe(true)

      a.unmount()
      expect(created[0].disconnect).not.toHaveBeenCalled()
      b.unmount()
      expect(created[0].disconnect).toHaveBeenCalledTimes(1)

      // A later subscriber gets a fresh observer
      const c = renderHook(() => useIsDarkTheme())
      expect(created).toHaveLength(2)
      c.unmount()
      expect(created[1].disconnect).toHaveBeenCalledTimes(1)
    } finally {
      document.documentElement.classList.remove("dark")
      vi.unstubAllGlobals()
    }
  })
})
