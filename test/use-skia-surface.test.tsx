// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
// useSkiaSurface lifecycle with a mocked CanvasKit (jsdom has no WebGL):
// the page-wide WebGL budget stays balanced across mount / unmount, resize,
// StrictMode and renderer changes, and a `webglcontextlost` event remounts the
// canvas in software mode with the budget slot released.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { StrictMode, type ReactNode } from "react"
import { act, cleanup, render } from "@testing-library/react"
import type { SkiaRenderer } from "../src/skia-provider"
import { useSkiaSurface } from "../src/internal/use-skia-surface"
import { liveWebGLCount } from "../src/internal/webgl-budget"

interface FakeSurface {
  kind: "webgl" | "software"
  canvas: HTMLCanvasElement
  getCanvas: () => any
  flush: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  delete: ReturnType<typeof vi.fn>
}

function createMockCanvasKit() {
  let nextHandle = 1
  const surfaces: FakeSurface[] = []
  const grContexts: Array<{ delete: ReturnType<typeof vi.fn>; releaseResourcesAndAbandonContext: ReturnType<typeof vi.fn> }> = []
  const glCanvases = new Set<HTMLCanvasElement>()
  const handleCanvas = new Map<number, HTMLCanvasElement>()

  const makeSurface = (kind: FakeSurface["kind"], canvas: HTMLCanvasElement): FakeSurface => {
    const s: FakeSurface = {
      kind,
      canvas,
      getCanvas: () => ({ save: () => 1, scale: vi.fn(), restoreToCount: vi.fn() }),
      flush: vi.fn(),
      dispose: vi.fn(),
      delete: vi.fn()
    }
    surfaces.push(s)
    return s
  }

  const ck = {
    ColorSpace: { SRGB: {} },
    GetWebGLContext: vi.fn((canvas: HTMLCanvasElement) => {
      glCanvases.add(canvas)
      const handle = nextHandle++
      handleCanvas.set(handle, canvas)
      return handle
    }),
    MakeWebGLContext: vi.fn((handle: number) => {
      const gr = { handle, delete: vi.fn(), releaseResourcesAndAbandonContext: vi.fn() }
      grContexts.push(gr)
      return gr
    }),
    MakeOnScreenGLSurface: vi.fn((gr: { handle: number }) => makeSurface("webgl", handleCanvas.get(gr.handle)!)),
    MakeSWCanvasSurface: vi.fn((canvas: HTMLCanvasElement) => makeSurface("software", canvas)),
    deleteContext: vi.fn()
  }
  return { ck, surfaces, grContexts, glCanvases }
}

let mock: ReturnType<typeof createMockCanvasKit>
const loseContext = vi.fn()

beforeEach(() => {
  mock = createMockCanvasKit()
  loseContext.mockClear()
  // jsdom has no canvas implementation: a 2D context is "available" unless the
  // element already has a (fake) WebGL context, mirroring browser rules.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement, type: string) {
    const hasGL = mock.glCanvases.has(this)
    if (type === "2d") return hasGL ? null : ({} as any)
    if (type === "webgl2" || type === "webgl") {
      return hasGL ? ({ getExtension: () => ({ loseContext }) } as any) : null
    }
    return null
  } as any)
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface HarnessProps {
  width?: number
  height?: number
  renderer?: SkiaRenderer
  max?: number
  onDraw?: (...args: any[]) => void
}

function Harness({ width = 100, height = 50, renderer = "auto", max = 8, onDraw = () => {} }: HarnessProps) {
  const { canvasRef, canvasKey } = useSkiaSurface({
    canvasKit: mock.ck as any,
    width,
    height,
    animate: false,
    renderer,
    maxWebGLContexts: max,
    onDraw,
    name: "Test"
  })
  return <canvas key={canvasKey} ref={canvasRef} data-testid="c" />
}

const strict = (node: ReactNode) => <StrictMode>{node}</StrictMode>
const liveSurfaces = () => mock.surfaces.filter((s) => s.dispose.mock.calls.length === 0)

describe("useSkiaSurface WebGL budget", () => {
  it("acquires on mount, releases on unmount, and frees every native object", () => {
    const onDraw = vi.fn()
    const { unmount } = render(<Harness onDraw={onDraw} />)
    expect(liveWebGLCount()).toBe(1)
    expect(mock.surfaces).toHaveLength(1)
    expect(mock.surfaces[0].kind).toBe("webgl")
    // First frame is drawn synchronously with logical size
    expect(onDraw).toHaveBeenCalledWith(expect.anything(), mock.ck, 100, 50)
    const canvas = mock.surfaces[0].canvas
    expect([canvas.width, canvas.height]).toEqual([100, 50])

    unmount()
    expect(liveWebGLCount()).toBe(0)
    expect(mock.surfaces[0].dispose).toHaveBeenCalledTimes(1)
    expect(mock.grContexts[0].delete).toHaveBeenCalledTimes(1)
    expect(mock.ck.deleteContext).toHaveBeenCalledTimes(1)
    // The detached canvas hands its context back to the browser right away
    expect(loseContext).toHaveBeenCalledTimes(1)
  })

  it("recreates the surface on resize without leaking a budget slot", () => {
    const { rerender, unmount } = render(<Harness width={100} />)
    rerender(<Harness width={200} />)
    expect(liveWebGLCount()).toBe(1)
    expect(mock.surfaces).toHaveLength(2)
    expect(mock.surfaces[0].dispose).toHaveBeenCalledTimes(1)
    expect(liveSurfaces()).toHaveLength(1)
    expect(mock.surfaces[1].canvas.width).toBe(200)
    // Resizing keeps the element (and its GL context)
    expect(mock.surfaces[1].canvas).toBe(mock.surfaces[0].canvas)
    expect(loseContext).not.toHaveBeenCalled()
    unmount()
    expect(liveWebGLCount()).toBe(0)
  })

  it("stays balanced under StrictMode's double-invoked effects", () => {
    const { rerender, unmount } = render(strict(<Harness />))
    expect(liveWebGLCount()).toBe(1)
    expect(liveSurfaces()).toHaveLength(1)
    rerender(strict(<Harness width={120} />))
    expect(liveWebGLCount()).toBe(1)
    expect(liveSurfaces()).toHaveLength(1)
    unmount()
    expect(liveWebGLCount()).toBe(0)
    expect(liveSurfaces()).toHaveLength(0)
    // Every GL context created was deleted exactly once
    expect(mock.ck.deleteContext).toHaveBeenCalledTimes(mock.ck.MakeWebGLContext.mock.calls.length)
  })

  it('renderer="software" never touches WebGL', () => {
    const { unmount } = render(<Harness renderer="software" />)
    expect(mock.ck.GetWebGLContext).not.toHaveBeenCalled()
    expect(mock.surfaces.map((s) => s.kind)).toEqual(["software"])
    expect(liveWebGLCount()).toBe(0)
    unmount()
    expect(mock.surfaces[0].dispose).toHaveBeenCalledTimes(1)
  })

  it('"auto" falls back to software once maxWebGLContexts is reached', () => {
    const { unmount } = render(
      <>
        <Harness max={1} />
        <Harness max={1} />
      </>
    )
    expect(mock.surfaces.map((s) => s.kind).sort()).toEqual(["software", "webgl"])
    expect(liveWebGLCount()).toBe(1)
    unmount()
    expect(liveWebGLCount()).toBe(0)
  })

  it("switching renderer webgl -> software remounts the canvas and releases the slot", () => {
    const { rerender, unmount, getByTestId } = render(<Harness renderer="webgl" />)
    const first = getByTestId("c")
    expect(liveWebGLCount()).toBe(1)
    rerender(<Harness renderer="software" />)
    const second = getByTestId("c")
    expect(second).not.toBe(first)
    expect(liveWebGLCount()).toBe(0)
    expect(liveSurfaces().map((s) => s.kind)).toEqual(["software"])
    expect(liveSurfaces()[0].canvas).toBe(second)
    unmount()
  })

  it("webglcontextlost: abandons the GL context, releases the budget and remounts in software", () => {
    const { getByTestId, unmount } = render(<Harness />)
    const lostCanvas = getByTestId("c") as HTMLCanvasElement
    expect(liveWebGLCount()).toBe(1)

    const event = new Event("webglcontextlost", { cancelable: true })
    act(() => void lostCanvas.dispatchEvent(event))

    expect(event.defaultPrevented).toBe(true)
    expect(mock.grContexts[0].releaseResourcesAndAbandonContext).toHaveBeenCalledTimes(1)
    expect(mock.surfaces[0].dispose).toHaveBeenCalledTimes(1)
    expect(liveWebGLCount()).toBe(0)

    const fresh = getByTestId("c")
    expect(fresh).not.toBe(lostCanvas)
    expect(liveSurfaces().map((s) => s.kind)).toEqual(["software"])
    expect(liveSurfaces()[0].canvas).toBe(fresh)

    unmount()
    expect(liveWebGLCount()).toBe(0)
    expect(liveSurfaces()).toHaveLength(0)
    // Disposal stayed idempotent through loss + unmount
    expect(mock.surfaces[0].dispose).toHaveBeenCalledTimes(1)
    expect(mock.grContexts[0].delete).toHaveBeenCalledTimes(1)
  })

  it("a failed GL surface falls back to software on a fresh element without holding a slot", () => {
    mock.ck.MakeOnScreenGLSurface.mockImplementationOnce(() => null as any)
    const { getByTestId, unmount } = render(<Harness renderer="webgl" />)
    expect(liveWebGLCount()).toBe(0)
    expect(mock.grContexts[0].delete).toHaveBeenCalledTimes(1)
    expect(mock.ck.deleteContext).toHaveBeenCalledTimes(1)
    expect(liveSurfaces().map((s) => s.kind)).toEqual(["software"])
    expect(liveSurfaces()[0].canvas).toBe(getByTestId("c"))
    unmount()
  })
})
