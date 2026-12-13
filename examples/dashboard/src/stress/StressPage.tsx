/**
 * TEST PAGE: renders 24 charts + 8 widgets on one page so the
 * WebGL context budget (SkiaProvider `maxWebGLContexts`, default 8) and the
 * software fallback can be exercised, plus a button that simulates a WebGL
 * context loss. Not part of the dashboard demo.
 *
 * Query parameters:
 *   ?renderer=auto|webgl|software   (default: auto)
 *   ?max=<n>                        maxWebGLContexts (default: provider default, 8)
 */
import { useEffect, useState, type ReactNode } from "react"
import { SkiaProvider, type SkiaRenderer } from "@brainwires/react-skia-pack"
import {
  LineChart,
  AreaChart,
  BarChart,
  PieChart,
  GaugeChart,
  SparklineChart,
  ScatterChart,
  RadarChart,
  HeatmapChart,
  CandlestickChart,
  FunnelChart,
  TreemapChart
} from "@brainwires/react-skia-pack/charts"
import {
  SkiaSlider,
  SkiaSwitch,
  SkiaKnob,
  SkiaProgress,
  SkiaRangeSlider,
  SkiaMeter,
  SkiaAudioPlayer
} from "@brainwires/react-skia-pack/widgets"
import "./stress.css"

const W = 300
const H = 180

// Deterministic pseudo-random data so every load draws the same thing.
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function series(seed: number, points = 16) {
  const rand = seeded(seed)
  return Array.from({ length: points }, (_, i) => ({ x: i, y: Math.round(40 + Math.sin(i / 2 + seed) * 20 + rand() * 15) }))
}

function bars(seed: number) {
  const rand = seeded(seed)
  return ["A", "B", "C", "D", "E", "F"].map((label) => ({ label, value: Math.round(20 + rand() * 80) }))
}

function slices(seed: number) {
  const rand = seeded(seed)
  return ["North", "South", "East", "West"].map((label) => ({ label, value: Math.round(10 + rand() * 40) }))
}

function sparkline(seed: number) {
  const rand = seeded(seed)
  return Array.from({ length: 24 }, (_, i) => Math.round(50 + Math.sin(i / 3) * 15 + rand() * 20))
}

function scatter(seed: number) {
  const rand = seeded(seed)
  return Array.from({ length: 30 }, () => ({ x: Math.round(rand() * 100), y: Math.round(rand() * 100), size: rand() * 10 + 2 }))
}

const radarLabels = ["Speed", "Power", "Range", "Comfort", "Price", "Safety"]
const days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
const hours = ["9", "11", "13", "15", "17"]

function heatmap() {
  const rand = seeded(7)
  return days.flatMap((x) => hours.map((y) => ({ x, y, value: Math.round(rand() * 100) })))
}

function candles() {
  const rand = seeded(11)
  let price = 100
  return Array.from({ length: 20 }, (_, i) => {
    const open = price
    const close = open + (rand() - 0.5) * 10
    const high = Math.max(open, close) + rand() * 4
    const low = Math.min(open, close) - rand() * 4
    price = close
    return { date: Date.UTC(2026, 0, 1 + i), open, high, low, close, volume: Math.round(rand() * 1000) }
  })
}

const funnel = [
  { label: "Visits", value: 1000 },
  { label: "Sign-ups", value: 420 },
  { label: "Trials", value: 180 },
  { label: "Paid", value: 64 }
]

const treemap = [
  { label: "Compute", value: 40 },
  { label: "Storage", value: 25 },
  { label: "Network", value: 15 },
  { label: "Support", value: 12 },
  { label: "Other", value: 8 }
]

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="stress-card">
      <h2>{title}</h2>
      {children}
    </div>
  )
}

function readParams(): { renderer: SkiaRenderer; max: number | undefined } {
  const params = new URLSearchParams(window.location.search)
  const r = params.get("renderer")
  const renderer: SkiaRenderer = r === "webgl" || r === "software" ? r : "auto"
  const maxParam = Number(params.get("max"))
  const max = Number.isFinite(maxParam) && maxParam >= 0 && params.has("max") ? maxParam : undefined
  return { renderer, max }
}

/** Reports which kind of context each canvas on the page holds. */
function countContexts(): string {
  const counts = { webgl2: 0, webgl: 0, "2d": 0, none: 0 }
  for (const canvas of document.querySelectorAll("canvas")) {
    // getContext() with a type other than the canvas's existing one returns
    // null without creating anything, so probing in this order is safe for
    // canvases that already have a context.
    if (canvas.getContext("webgl2")) counts.webgl2++
    else if (canvas.getContext("webgl")) counts.webgl++
    else if (canvas.getContext("2d")) counts["2d"]++
    else counts.none++
  }
  const total = document.querySelectorAll("canvas").length
  return `${total} canvases: webgl2=${counts.webgl2} webgl=${counts.webgl} 2d(software)=${counts["2d"]} other=${counts.none}`
}

/** TEST ONLY: forces a WebGL context loss on the first canvas on the page. */
function loseFirstContext(): string {
  const canvas = document.querySelector("canvas")
  if (!canvas) return "No canvas found."
  const ext =
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context") ??
    canvas.getContext("webgl")?.getExtension("WEBGL_lose_context")
  if (!ext) return "First canvas has no WebGL context (already software?)."
  ext.loseContext()
  return "Called loseContext() on the first canvas; it should re-render in software mode (see console)."
}

function TestTools() {
  const [status, setStatus] = useState("")
  return (
    <div className="test-tools">
      <button type="button" onClick={() => setStatus(loseFirstContext())}>
        [TEST] Simulate WebGL context loss on first canvas
      </button>
      <button type="button" onClick={() => setStatus(countContexts())}>
        [TEST] Count canvas contexts
      </button>
      <output aria-live="polite">{status}</output>
    </div>
  )
}

/** A five-second 440 Hz tone as a same-origin WAV blob URL (no audio asset needed). */
function useTestToneUrl(): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const rate = 8000
    const samples = rate * 5
    const view = new DataView(new ArrayBuffer(44 + samples * 2))
    const text = (offset: number, value: string) => {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
    }
    text(0, "RIFF")
    view.setUint32(4, 36 + samples * 2, true)
    text(8, "WAVEfmt ")
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true) // PCM
    view.setUint16(22, 1, true) // mono
    view.setUint32(24, rate, true)
    view.setUint32(28, rate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    text(36, "data")
    view.setUint32(40, samples * 2, true)
    for (let i = 0; i < samples; i++) {
      view.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / rate) * 8000, true)
    }
    const objectUrl = URL.createObjectURL(new Blob([view], { type: "audio/wav" }))
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [])
  return url
}

function StressGrid() {
  const [slider, setSlider] = useState(40)
  const [on, setOn] = useState(true)
  const [knob, setKnob] = useState(60)
  // Close thumbs: the value labels must be pushed apart, not overlap
  const [range, setRange] = useState<[number, number]>([48, 51])
  const toneUrl = useTestToneUrl()

  return (
    <div className="stress-grid">
      {/* 24 charts */}
      <Card title="1. Line">
        <LineChart series={[{ name: "a", data: series(1) }]} width={W} height={H} showGrid />
      </Card>
      <Card title="2. Line (2 series)">
        <LineChart series={[{ name: "a", data: series(2) }, { name: "b", data: series(3) }]} width={W} height={H} showLegend />
      </Card>
      <Card title="3. Line (points)">
        <LineChart series={[{ name: "a", data: series(4, 10) }]} width={W} height={H} showPoints />
      </Card>
      <Card title="4. Area">
        <AreaChart series={[{ name: "a", data: series(5) }]} width={W} height={H} showGrid />
      </Card>
      <Card title="5. Area (stacked)">
        <AreaChart series={[{ name: "a", data: series(6) }, { name: "b", data: series(7) }]} width={W} height={H} stacked />
      </Card>
      <Card title="6. Area (gradient)">
        <AreaChart series={[{ name: "a", data: series(8) }]} width={W} height={H} gradient />
      </Card>
      <Card title="7. Bar">
        <BarChart data={bars(9)} width={W} height={H} showGrid />
      </Card>
      <Card title="8. Bar (horizontal)">
        <BarChart data={bars(10)} width={W} height={H} horizontal />
      </Card>
      <Card title="9. Bar (values)">
        <BarChart data={bars(11)} width={W} height={H} showValues />
      </Card>
      <Card title="10. Pie">
        <PieChart data={slices(12)} width={W} height={H} showLabels />
      </Card>
      <Card title="11. Donut">
        <PieChart data={slices(13)} width={W} height={H} donut />
      </Card>
      <Card title="12. Pie (legend)">
        <PieChart data={slices(14)} width={W} height={H} showLegend showPercentages />
      </Card>
      <Card title="13. Gauge">
        <GaugeChart value={72} width={W} height={H} />
      </Card>
      <Card title="14. Gauge (label)">
        <GaugeChart value={35} width={W} height={H} label="CPU" />
      </Card>
      <Card title="15. Sparkline (line)">
        <SparklineChart data={sparkline(15)} width={W} height={60} type="line" showLast />
      </Card>
      <Card title="16. Sparkline (bar)">
        <SparklineChart data={sparkline(16)} width={W} height={60} type="bar" />
      </Card>
      <Card title="17. Sparkline (area)">
        <SparklineChart data={sparkline(17)} width={W} height={60} type="area" showMinMax />
      </Card>
      <Card title="18. Scatter">
        <ScatterChart series={[{ name: "a", data: scatter(18) }]} width={W} height={H} showGrid />
      </Card>
      <Card title="19. Scatter (trend)">
        <ScatterChart series={[{ name: "a", data: scatter(19), shape: "diamond" }]} width={W} height={H} showTrendLine />
      </Card>
      <Card title="20. Radar">
        <RadarChart
          series={[
            { label: "A", data: radarLabels.map((label, i) => ({ label, value: 40 + ((i * 17) % 50) })) },
            { label: "B", data: radarLabels.map((label, i) => ({ label, value: 30 + ((i * 29) % 60) })) }
          ]}
          max={100}
          width={W}
          height={H}
        />
      </Card>
      <Card title="21. Heatmap">
        <HeatmapChart data={heatmap()} xLabels={days} yLabels={hours} width={W} height={H} />
      </Card>
      <Card title="22. Candlestick">
        <CandlestickChart data={candles()} width={W} height={H} />
      </Card>
      <Card title="23. Funnel">
        <FunnelChart data={funnel} width={W} height={H} showValues />
      </Card>
      <Card title="24. Treemap">
        <TreemapChart data={treemap} width={W} height={H} showLabels />
      </Card>

      {/* 8 widgets */}
      <Card title="W1. Slider">
        <SkiaSlider value={slider} onChange={setSlider} width={W - 20} height={40} showValue aria-label="Test slider" />
      </Card>
      <Card title="W2. Switch">
        <SkiaSwitch checked={on} onChange={setOn} width={60} height={30} aria-label="Test switch" />
      </Card>
      <Card title="W3. Knob">
        <SkiaKnob value={knob} onChange={setKnob} size={100} showValue aria-label="Test knob" />
      </Card>
      <Card title="W4. Progress">
        <SkiaProgress value={slider} width={W - 20} height={12} />
      </Card>
      <Card title="W5. Range (close thumbs)">
        <SkiaRangeSlider value={range} onChange={setRange} width={W - 20} height={44} showValues aria-label="Test range" />
      </Card>
      <Card title="W6. Range (vertical)">
        <SkiaRangeSlider value={range} onChange={setRange} orientation="vertical" width={80} height={H - 20} showValues aria-label="Test vertical range" />
      </Card>
      <Card title="W7. Meter">
        <SkiaMeter value={knob} orientation="horizontal" width={W - 20} height={24} showValue aria-label="Test meter" />
      </Card>
      <Card title="W8. Audio player">
        {toneUrl && <SkiaAudioPlayer src={toneUrl} width={W - 20} height={120} />}
      </Card>
    </div>
  )
}

export default function StressPage() {
  const { renderer, max } = readParams()
  return (
    <SkiaProvider wasmPath="/wasm/canvaskit/" renderer={renderer} maxWebGLContexts={max}>
      <main className="stress">
        <div className="test-banner" role="note">
          <h1>TEST PAGE: WebGL budget stress test</h1>
          <p>
            32+ canvases (24 charts + 8 widgets) on one page. renderer=<code>{renderer}</code>, maxWebGLContexts=
            <code>{max ?? "default (8)"}</code>. Change with <code>?renderer=auto|webgl|software&amp;max=N</code>.
            Not part of the dashboard demo. <a href="/">Back to dashboard</a>
          </p>
          <TestTools />
        </div>
        <StressGrid />
      </main>
    </SkiaProvider>
  )
}
