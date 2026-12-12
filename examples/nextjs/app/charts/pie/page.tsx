// Server Component (no "use client"): see app/charts/line/page.tsx.
import { PieChart } from "@brainwires/react-skia-pack/charts"
import Link from "next/link"

const data = [
  { label: "Desktop", value: 45 },
  { label: "Mobile", value: 35 },
  { label: "Tablet", value: 15 },
  { label: "Other", value: 5 }
]

export default function PieChartPage() {
  return (
    <div className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/" className="text-blue-500 hover:underline mb-4 inline-block">
          ← Back
        </Link>

        <h1 className="text-3xl font-bold mb-6">Pie Chart Example</h1>

        <div className="grid md:grid-cols-2 gap-8">
          <div className="border rounded-lg p-6 flex flex-col items-center">
            <h2 className="text-lg font-semibold mb-4">Pie</h2>
            <PieChart data={data} width={320} height={320} showLabels showPercentages />
          </div>
          <div className="border rounded-lg p-6 flex flex-col items-center">
            <h2 className="text-lg font-semibold mb-4">Donut</h2>
            <PieChart data={data} width={320} height={320} donut showLegend />
          </div>
        </div>
      </div>
    </div>
  )
}
