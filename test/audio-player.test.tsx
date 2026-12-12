// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
// SkiaAudioPlayer lifecycle: playback state follows media events, the Web
// Audio graph is created once per element, survives StrictMode / Activity
// effect re-runs, and its AudioContext is closed on unmount.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Activity, StrictMode, type ReactNode } from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import { SkiaAudioPlayer } from "../src/widgets/skia-audio-player"

vi.mock("../src/skia-canvas", () => import("./helpers/canvas-stubs"))
vi.mock("../src/skia-interactive-canvas", () => import("./helpers/canvas-stubs"))

const createdContexts: FakeAudioContext[] = []
const createMediaElementSource = vi.fn()

class FakeAudioContext {
  state = "running"
  destination = {}
  close = vi.fn(() => Promise.resolve())
  resume = vi.fn(() => {
    this.state = "running"
    return Promise.resolve()
  })
  suspend = vi.fn(() => {
    this.state = "suspended"
    return Promise.resolve()
  })
  source = { connect: vi.fn(), disconnect: vi.fn() }
  analyser = {
    fftSize: 2048,
    frequencyBinCount: 1024,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getByteTimeDomainData: vi.fn(),
    getByteFrequencyData: vi.fn()
  }
  constructor() {
    createdContexts.push(this)
  }
  createAnalyser() {
    return this.analyser
  }
  createMediaElementSource(el: HTMLMediaElement) {
    createMediaElementSource(el)
    return this.source
  }
}

beforeEach(() => {
  createdContexts.length = 0
  createMediaElementSource.mockClear()
  ;(window as any).AudioContext = FakeAudioContext
  // jsdom does not implement media playback
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve())
})

afterEach(async () => {
  cleanup()
  // Let deferred graph releases run while the media mocks are still installed
  await new Promise((r) => setTimeout(r, 10))
  delete (window as any).AudioContext
  vi.restoreAllMocks()
})

const audioEl = () => document.querySelector("audio") as HTMLAudioElement
const fire = (type: string) => act(() => void audioEl().dispatchEvent(new Event(type)))
/** Lets the deferred (setTimeout 0) graph release run. */
const flushRelease = () => act(() => new Promise<void>((r) => setTimeout(r, 10)))

describe("SkiaAudioPlayer", () => {
  it("isPlaying follows the media element's play / pause / ended events", () => {
    render(<SkiaAudioPlayer src="/a.mp3" />)
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
    fire("play")
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy()
    fire("pause")
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
    fire("play")
    fire("ended")
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
  })

  it("creates the Web Audio graph on first play and closes its AudioContext on unmount", async () => {
    const { unmount } = render(<SkiaAudioPlayer src="/a.mp3" />)
    expect(createdContexts).toHaveLength(0) // lazily, not at mount
    fire("play")
    expect(createdContexts).toHaveLength(1)
    expect(createMediaElementSource).toHaveBeenCalledTimes(1)
    fire("pause")
    fire("play")
    expect(createMediaElementSource).toHaveBeenCalledTimes(1)

    const ctx = createdContexts[0]
    unmount()
    await flushRelease()
    expect(ctx.close).toHaveBeenCalledTimes(1)
    expect(ctx.source.disconnect).toHaveBeenCalled()
  })

  it("StrictMode: effects re-run without a second createMediaElementSource or a closed context", async () => {
    const { unmount } = render(
      <StrictMode>
        <SkiaAudioPlayer src="/a.mp3" />
      </StrictMode>
    )
    fire("play")
    fire("pause")
    fire("play")
    expect(createdContexts).toHaveLength(1)
    expect(createMediaElementSource).toHaveBeenCalledTimes(1)
    await flushRelease()
    expect(createdContexts[0].close).not.toHaveBeenCalled()

    unmount()
    await flushRelease()
    expect(createdContexts[0].close).toHaveBeenCalledTimes(1)
  })

  it("StrictMode + Activity hide/show keeps the element and reuses its graph", async () => {
    const tree = (mode: "visible" | "hidden"): ReactNode => (
      <StrictMode>
        <Activity mode={mode}>
          <SkiaAudioPlayer src="/a.mp3" />
        </Activity>
      </StrictMode>
    )
    const { rerender } = render(tree("visible"))
    const el = audioEl()
    fire("play")
    expect(createMediaElementSource).toHaveBeenCalledTimes(1)

    // Effects are torn down and re-created while the DOM element is kept
    rerender(tree("hidden"))
    rerender(tree("visible"))
    expect(audioEl()).toBe(el)
    await flushRelease()
    expect(createdContexts[0].close).not.toHaveBeenCalled()

    fire("play")
    expect(createdContexts).toHaveLength(1)
    expect(createMediaElementSource).toHaveBeenCalledTimes(1)
  })

  it("Activity hidden for longer than a tick keeps (suspends) the graph instead of closing it", async () => {
    const tree = (mode: "visible" | "hidden"): ReactNode => (
      <Activity mode={mode}>
        <SkiaAudioPlayer src="/a.mp3" />
      </Activity>
    )
    const { rerender, unmount } = render(tree("visible"))
    const el = audioEl()
    fire("play")
    const ctx = createdContexts[0]

    rerender(tree("hidden"))
    await flushRelease()
    await new Promise((r) => setTimeout(r, 50))
    expect(ctx.close).not.toHaveBeenCalled()
    expect(ctx.suspend).toHaveBeenCalled()
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()

    rerender(tree("visible"))
    expect(audioEl()).toBe(el)
    fire("play")
    expect(ctx.resume).toHaveBeenCalled()
    expect(createdContexts).toHaveLength(1)
    expect(createMediaElementSource).toHaveBeenCalledTimes(1)

    unmount()
    await flushRelease()
    expect(ctx.close).toHaveBeenCalledTimes(1)
  })

  it("does not route a cross-origin source without CORS through Web Audio", () => {
    render(<SkiaAudioPlayer src="https://cdn.example.com/a.mp3" />)
    fire("play")
    expect(createdContexts).toHaveLength(0)
  })

  it("showTimeline / showVolume remove their accessible controls", () => {
    render(<SkiaAudioPlayer src="/a.mp3" showTimeline={false} showVolume={false} />)
    expect(screen.queryByRole("slider", { name: "Seek" })).toBeNull()
    expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Mute" })).toBeNull()
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
  })
})
