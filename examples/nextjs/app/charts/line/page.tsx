// Server Component (no "use client"): the chart components ship with a
// "use client" directive, so they can be rendered from a server page as long
// as every prop is serializable (plain data, no functions).
import { LineChart } from "@brainwires/react-skia-pack/charts"
import Link from "next/link"

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const series = [
  {
    name: "2025",
    data: months.map((_, i) => ({ x: i, y: Math.round(40 + Math.sin(i / 2) * 20 + i * 2) }))
  },
  {
    name: "2026",
    data: months.map((_, i) => ({ x: i, y: Math.round(50 + Math.cos(i / 3) * 15 + i * 3) }))
  }
]

export default function LineChartPage() {
  return (
    <div className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/" className="text-blue-500 hover:underline mb-4 inline-block">
          ← Back
        </Link>

        <h1 className="text-3xl font-bold mb-2">Line Chart Example</h1>
        <p className="text-gray-600 dark:text-gray-400 mb-6">
          Rendered from a Server Component with static, serializable props.
        </p>

        <div className="border rounded-lg p-6 flex justify-center">
          <LineChart
            series={series}
            xAxisLabels={months}
            width={640}
            height={320}
            showGrid
            showLegend
            showPoints
            aria-label="Monthly values for 2025 and 2026"
          />
        </div>
      </div>
    </div>
  )
}
