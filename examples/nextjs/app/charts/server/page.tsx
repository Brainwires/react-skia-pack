// A Server Component: no "use client" here. Data is prepared on the server with
// the React-free `/utils` entry, and the chart (a client component exported by
// the package) is rendered with serializable props only.
import Link from "next/link"
import { BarChart } from "@brainwires/react-skia-pack/charts"
import { formatAxisValue, formatPercent } from "@brainwires/react-skia-pack/utils"

const revenue = [
  { region: "North", amount: 1_240_000 },
  { region: "South", amount: 860_000 },
  { region: "East", amount: 1_530_000 },
  { region: "West", amount: 970_000 }
]

export default function ServerChartPage() {
  const total = revenue.reduce((sum, r) => sum + r.amount, 0)
  const data = revenue.map((r) => ({ label: r.region, value: r.amount }))

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/" className="text-blue-500 hover:underline mb-4 inline-block">
          ← Back
        </Link>

        <h1 className="text-3xl font-bold mb-2">Server Component</h1>
        <p className="text-gray-600 dark:text-gray-400 mb-6">
          This page has no <code>&quot;use client&quot;</code>. The table is rendered on the server with{" "}
          <code>@brainwires/react-skia-pack/utils</code>; the chart hydrates on the client.
        </p>

        <div className="grid md:grid-cols-2 gap-8">
          <div className="border rounded-lg p-6 flex justify-center">
            <BarChart data={data} width={350} height={300} showValues />
          </div>

          <table className="border rounded-lg w-full text-left">
            <thead>
              <tr>
                <th className="p-3">Region</th>
                <th className="p-3">Revenue</th>
                <th className="p-3">Share</th>
              </tr>
            </thead>
            <tbody>
              {revenue.map((r) => (
                <tr key={r.region} className="border-t">
                  <td className="p-3">{r.region}</td>
                  <td className="p-3">{formatAxisValue(r.amount)}</td>
                  <td className="p-3">{formatPercent(r.amount / total, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
