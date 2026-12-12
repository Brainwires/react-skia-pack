"use client"

import { useState } from "react"
import { SkiaSlider, SkiaRangeSlider } from "@brainwires/react-skia-pack/widgets"
import Link from "next/link"

export default function SliderPage() {
  const [value, setValue] = useState(40)
  const [range, setRange] = useState<[number, number]>([20, 80])

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/" className="text-blue-500 hover:underline mb-4 inline-block">
          ← Back
        </Link>

        <h1 className="text-3xl font-bold mb-6">Slider Example</h1>

        <div className="space-y-8">
          <div className="border rounded-lg p-6">
            <h2 className="text-lg font-semibold mb-4">Slider: {value}</h2>
            <SkiaSlider
              value={value}
              onChange={setValue}
              min={0}
              max={100}
              width={400}
              height={48}
              showValue
              aria-label="Value"
            />
          </div>

          <div className="border rounded-lg p-6">
            <h2 className="text-lg font-semibold mb-4">
              Range: {range[0]} – {range[1]}
            </h2>
            <SkiaRangeSlider
              value={range}
              onChange={setRange}
              min={0}
              max={100}
              width={400}
              height={48}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
