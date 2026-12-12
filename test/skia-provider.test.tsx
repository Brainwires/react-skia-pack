// @vitest-environment jsdom
// SkiaProvider font loading: the default bundled font URL, fontUrl overrides,
// fontUrl={null}, the fall-back to the built-in typeface on failure, and the
// per-URL cache. CanvasKit itself is faked through window.CanvasKitInit.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, renderHook, waitFor } from "@testing-library/react"
import { createElement, type ReactNode } from "react"

type ProviderModule = typeof import("../src/skia-provider")

const DEFAULT_TF = { name: "default" }
const LOADED_TF = { name: "loaded" }

let makeTypeface: ReturnType<typeof vi.fn>
let fetchMock: ReturnType<typeof vi.fn>
let mod: ProviderModule

beforeEach(async () => {
  // Fresh module per test: the CanvasKit / font caches are module-level.
  vi.resetModules()
  mod = await import("../src/skia-provider")
  makeTypeface = vi.fn((data: ArrayBuffer) => (data.byteLength > 0 ? LOADED_TF : null))
  const ck = { Typeface: { GetDefault: () => DEFAULT_TF, MakeTypefaceFromData: makeTypeface } }
  ;(window as unknown as { CanvasKitInit: unknown }).CanvasKitInit = () => Promise.resolve(ck)
  fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])))
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (window as unknown as { CanvasKitInit?: unknown }).CanvasKitInit
})

function renderSkia(props: { wasmPath?: string; fontUrl?: string | null }) {
  const wrapper = ({ children }: { children: ReactNode }) => createElement(mod.SkiaProvider, props, children)
  return renderHook(() => mod.useSkia(), { wrapper })
}

describe("SkiaProvider font loading", () => {
  it("loads the bundled Inter next to the WASM files by default", async () => {
    const { result } = renderSkia({ wasmPath: "/static/ck" })
    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(fetchMock).toHaveBeenCalledWith("/static/ck/Inter-Regular.ttf")
    expect(result.current.typeface).toBe(LOADED_TF)
    expect(result.current.canvasKit).not.toBeNull()
  })

  it("uses an explicit fontUrl", async () => {
    const { result } = renderSkia({ fontUrl: "https://cdn.example/MyFont.ttf" })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(fetchMock).toHaveBeenCalledWith("https://cdn.example/MyFont.ttf")
    expect(result.current.typeface).toBe(LOADED_TF)
  })

  it("fontUrl={null} skips the download and uses the built-in typeface", async () => {
    const { result } = renderSkia({ fontUrl: null })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.typeface).toBe(DEFAULT_TF)
  })

  it("falls back to the built-in typeface with one warning on a 404", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }))
    const { result } = renderSkia({})
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.typeface).toBe(DEFAULT_TF)
    expect(result.current.error).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).toContain("/wasm/canvaskit/Inter-Regular.ttf")
  })

  it("falls back when the bytes cannot be decoded, and on a network error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(0)))
    const bad = renderSkia({ fontUrl: "/bad.ttf" })
    await waitFor(() => expect(bad.result.current.isLoading).toBe(false))
    expect(bad.result.current.typeface).toBe(DEFAULT_TF)

    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    const offline = renderSkia({ fontUrl: "/offline.ttf" })
    await waitFor(() => expect(offline.result.current.isLoading).toBe(false))
    expect(offline.result.current.typeface).toBe(DEFAULT_TF)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it("caches the typeface per URL across providers", async () => {
    const a = renderSkia({})
    await waitFor(() => expect(a.result.current.isLoading).toBe(false))
    const b = renderSkia({})
    await waitFor(() => expect(b.result.current.isLoading).toBe(false))
    expect(b.result.current.typeface).toBe(LOADED_TF)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(makeTypeface).toHaveBeenCalledTimes(1)
  })

  it("retries a failed font on the next mount", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500 }))
    const a = renderSkia({})
    await waitFor(() => expect(a.result.current.isLoading).toBe(false))
    expect(a.result.current.typeface).toBe(DEFAULT_TF)
    const b = renderSkia({})
    await waitFor(() => expect(b.result.current.isLoading).toBe(false))
    expect(b.result.current.typeface).toBe(LOADED_TF)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
