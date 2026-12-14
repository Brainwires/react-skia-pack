"use client"

import { useState } from "react"
import { SkiaKnob } from "@brainwires/react-skia-pack/widgets"
import Link from "next/link"

export default function KnobPage() {
  const [volume, setVolume] = useState(65)
  const [pan, setPan] = useState(0)

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/" className="text-blue-500 hover:underline mb-4 inline-block">
          ← Back
        </Link>

        <h1 className="text-3xl font-bold mb-6">Knob Example</h1>

        <div className="grid md:grid-cols-2 gap-8">
          <div className="border rounded-lg p-6 flex flex-col items-center">
            <h2 className="text-lg font-semibold mb-4">Volume: {volume}</h2>
            <SkiaKnob value={volume} onChange={setVolume} min={0} max={100} size={140} showValue aria-label="Volume" />
          </div>
          <div className="border rounded-lg p-6 flex flex-col items-center">
            <h2 className="text-lg font-semibold mb-4">Pan: {pan}</h2>
            <SkiaKnob
              value={pan}
              onChange={setPan}
              min={-50}
              max={50}
              size={140}
              showValue
              interactionMode="vertical"
              aria-label="Pan"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
