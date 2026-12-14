"use client"

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  forwardRef,
  type MutableRefObject
} from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaInteractiveCanvas, type PointerEventData } from "../skia-interactive-canvas"
import {
  createColor,
  getThemeColors,
  detectDarkMode,
  type ColorTuple
} from "../utils/colors"
import { drawRoundedRect, drawLine } from "../primitives/shapes"
import { drawText, createFont } from "../primitives/text"
import { clamp } from "../utils/geometry"
import {
  drawFocusRingCircle,
  drawFocusRingRect,
  overlayStyle,
  visuallyHiddenStyle
} from "./widget-utils"

// ============================================================================
// Types
// ============================================================================

export interface SkiaAudioPlayerProps {
  src: string
  width?: number
  height?: number
  className?: string
  autoPlay?: boolean
  showVisualization?: boolean
  showControls?: boolean
  /**
   * Show the playback position: the progress overlay on the visualization
   * (click to seek), the elapsed / total time text and the Seek control.
   * @default true
   */
  showTimeline?: boolean
  /**
   * Show the volume slider and mute button in the controls bar (and their
   * accessible controls).
   * @default true
   */
  showVolume?: boolean
  visualizationMode?: "waveform" | "frequency"
  /** Number of frequency bins to display in spectrum analyzer (default: 64) */
  frequencyBins?: number
  accentColor?: ColorTuple
  onError?: (error: string) => void
  onLoadedMetaData?: () => void
  onTimeUpdate?: () => void
  onEnded?: () => void
  onCanPlay?: () => void
  onPlay?: () => void
  onPause?: () => void
  /**
   * CORS mode for the underlying `<audio>` element. Not set by default, so any
   * source plays.
   *
   * The live waveform/spectrum needs Web Audio, and routing a cross-origin
   * source WITHOUT CORS through Web Audio outputs silence. So the analyser is
   * only connected when `showVisualization` is on AND the source is
   * same-origin (incl. blob:/data:) or `crossOrigin` is set. For a cross-origin
   * source served with CORS headers, pass `crossOrigin="anonymous"` to get the
   * real visualization; otherwise a synthetic placeholder animation is drawn.
   * Once an element has been routed through Web Audio it stays routed, so
   * switching `src` to a non-CORS cross-origin URL afterwards plays silence.
   */
  crossOrigin?: "anonymous" | "use-credentials" | ""
  /**
   * Accessible name for the player region.
   * @default "Audio player"
   */
  "aria-label"?: string
  /** Id of the element that labels the player region. */
  "aria-labelledby"?: string
}

type ControlId = "play" | "mute" | "volume" | "seek"

interface AudioPlayerContextProps {
  isAudioReady: boolean
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  isMuted: boolean
  togglePlay: () => void
  toggleMuted: () => void
  seek: (time: number) => void
  setVolume: (volume: number) => void
  visualizationMode: "waveform" | "frequency"
  toggleVisualizationMode: () => void
  /** Overlay control that has keyboard-visible focus (drawn as a focus ring). */
  focusedControl: ControlId | null
}

// ============================================================================
// Context
// ============================================================================

const AudioPlayerContext = createContext<AudioPlayerContextProps | undefined>(undefined)

const useAudioPlayerContext = () => {
  const context = useContext(AudioPlayerContext)
  if (!context) {
    throw new Error("Audio player sub-components must be used within SkiaAudioPlayer")
  }
  return context
}

// ============================================================================
// Helper Functions
// ============================================================================

const formatTime = (time: number): string => {
  if (!Number.isFinite(time) || time < 0) time = 0
  const minutes = Math.floor(time / 60)
  const seconds = Math.floor(time % 60)
  return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`
}

interface AudioGraph {
  ctx: AudioContext
  source: MediaElementAudioSourceNode
  analyser: AnalyserNode
  closeTimer: ReturnType<typeof setTimeout> | null
}

// createMediaElementSource() may only be called once per media element, so the
// Web Audio graph is tracked per element. This lets a remount that keeps the
// same element (React StrictMode's simulated unmount/remount) reuse its graph
// instead of throwing or leaving the element routed into a closed context.
const audioGraphs = new WeakMap<HTMLMediaElement, AudioGraph>()

function scheduleGraphRelease(audio: HTMLMediaElement): void {
  const graph = audioGraphs.get(audio)
  if (!graph || graph.closeTimer) return
  graph.closeTimer = setTimeout(() => {
    audioGraphs.delete(audio)
    audio.pause()
    try {
      graph.source.disconnect()
      graph.analyser.disconnect()
    } catch {
      // already disconnected
    }
    graph.ctx.close().catch(() => {})
  }, 0)
}

function reclaimGraph(audio: HTMLMediaElement): AudioGraph | null {
  const graph = audioGraphs.get(audio)
  if (!graph) return null
  if (graph.closeTimer) {
    clearTimeout(graph.closeTimer)
    graph.closeTimer = null
  }
  return graph
}

/** Same-origin (or blob:/data:) sources can go through Web Audio without CORS. */
function isSameOriginSource(src: string): boolean {
  if (typeof window === "undefined") return false
  try {
    const url = new URL(src, window.location.href)
    if (url.protocol === "blob:" || url.protocol === "data:") return true
    return url.origin === window.location.origin
  } catch {
    return false
  }
}

// Controls bar layout (shared by the canvas drawing, hit testing and the
// accessible overlay controls)
function getControlsLayout(width: number, height: number) {
  const buttonSize = Math.max(0, Math.min(36, height - 8))
  const padding = 8
  const playButtonX = padding
  const timeTextX = padding + buttonSize + 10
  const muteButtonX = width - padding - buttonSize
  const volumeSliderWidth = 80
  const volumeSliderX = muteButtonX - volumeSliderWidth - 10
  const buttonY = (height - buttonSize) / 2
  return { buttonSize, padding, playButtonX, timeTextX, muteButtonX, volumeSliderWidth, volumeSliderX, buttonY }
}

// ============================================================================
// Waveform Visualization Component
// ============================================================================

interface WaveformProps {
  width: number
  height: number
  accentColor: ColorTuple
  analyserRef: React.RefObject<AnalyserNode | null>
  dummyDataRef: React.RefObject<Uint8Array | null>
  frequencyBins: number
  /** Draw the progress overlay and seek on click. */
  showTimeline: boolean
}

function WaveformVisualization({ width, height, accentColor, analyserRef, dummyDataRef, frequencyBins, showTimeline }: WaveformProps) {
  const { isPlaying, visualizationMode, currentTime, duration, seek, focusedControl } = useAudioPlayerContext()
  const [hoverProgress, setHoverProgress] = useState<number | null>(null)
  const bufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null)

  const handlePointerDown = useCallback(
    (e: PointerEventData) => {
      if (showTimeline && duration > 0) {
        const progress = clamp(e.x / width, 0, 1)
        seek(progress * duration)
      }
    },
    [showTimeline, width, duration, seek]
  )

  const handlePointerMove = useCallback(
    (e: PointerEventData) => {
      if (showTimeline) setHoverProgress(clamp(e.x / width, 0, 1))
    },
    [showTimeline, width]
  )

  const handlePointerLeave = useCallback(() => {
    setHoverProgress(null)
  }, [])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.surface))

      // Get audio data
      let dataArray: Uint8Array
      const usingRealData = analyserRef.current !== null

      if (usingRealData && analyserRef.current) {
        const analyser = analyserRef.current
        const size = visualizationMode === "waveform" ? analyser.fftSize : analyser.frequencyBinCount
        // Reuse one buffer across frames
        if (!bufferRef.current || bufferRef.current.length !== size) {
          bufferRef.current = new Uint8Array(size)
        }
        const typedArray = bufferRef.current
        if (visualizationMode === "waveform") {
          analyser.getByteTimeDomainData(typedArray)
        } else {
          analyser.getByteFrequencyData(typedArray)
        }
        dataArray = typedArray
      } else {
        dataArray = dummyDataRef.current || new Uint8Array(2048)
        if (isPlaying && dummyDataRef.current) {
          // Animate dummy data
          const first = dummyDataRef.current[0]
          for (let i = 0; i < dummyDataRef.current.length - 1; i++) {
            dummyDataRef.current[i] = dummyDataRef.current[i + 1]
          }
          dummyDataRef.current[dummyDataRef.current.length - 1] = first
        }
      }

      // Draw visualization
      if (visualizationMode === "waveform") {
        // Waveform
        const paint = new ck.Paint()
        paint.setColor(createColor(ck, accentColor))
        paint.setStrokeWidth(2)
        paint.setStyle(ck.PaintStyle.Stroke)
        paint.setAntiAlias(true)

        const pathBuilder = new ck.PathBuilder()
        const sliceWidth = w / dataArray.length
        let x = 0

        for (let i = 0; i < dataArray.length; i++) {
          const v = dataArray[i] / 128.0
          const y = (v * h) / 2

          if (i === 0) {
            pathBuilder.moveTo(x, y)
          } else {
            pathBuilder.lineTo(x, y)
          }
          x += sliceWidth
        }

        const path = pathBuilder.detachAndDelete()
        canvas.drawPath(path, paint)
        path.delete()
        paint.delete()
      } else {
        // Frequency bars - aggregate data into frequencyBins
        const numBars = Math.max(1, Math.min(Math.floor(frequencyBins) || 1, dataArray.length))
        const barWidth = w / numBars
        const samplesPerBar = Math.floor(dataArray.length / numBars)
        const gap = Math.max(1, barWidth * 0.1) // 10% gap between bars

        for (let i = 0; i < numBars; i++) {
          // Average the samples for this bar
          let sum = 0
          const startIdx = i * samplesPerBar
          const endIdx = Math.min(startIdx + samplesPerBar, dataArray.length)

          for (let j = startIdx; j < endIdx; j++) {
            let value = dataArray[j]
            if (!usingRealData) {
              value = Math.abs(Math.sin(j * 0.1) * 128) + (isPlaying ? Math.random() * 50 : 0)
            }
            sum += value
          }

          const avgValue = endIdx > startIdx ? sum / (endIdx - startIdx) : 0
          const barHeight = (avgValue / 255) * h

          // Improved color: brighter base with intensity variation
          const intensity = 0.6 + (avgValue / 255) * 0.4 // Range 0.6-1.0
          const barPaint = new ck.Paint()
          barPaint.setColor(
            createColor(ck, [
              Math.min(1, accentColor[0] * intensity + 0.2),
              Math.min(1, accentColor[1] * intensity + 0.2),
              Math.min(1, accentColor[2] * intensity + 0.2),
              1.0
            ])
          )
          barPaint.setAntiAlias(true)

          const x = i * barWidth
          canvas.drawRect(ck.XYWHRect(x, h - barHeight, barWidth - gap, barHeight), barPaint)
          barPaint.delete()
        }
      }

      if (!showTimeline) return

      // Draw progress overlay
      const progress = duration > 0 ? clamp(currentTime / duration, 0, 1) : 0
      const progressX = w * progress

      const progressPaint = new ck.Paint()
      progressPaint.setColor(createColor(ck, [0, 0, 0, 0.3]))
      canvas.drawRect(ck.XYWHRect(progressX, 0, w - progressX, h), progressPaint)
      progressPaint.delete()

      // Draw progress line
      const linePaint = new ck.Paint()
      linePaint.setColor(createColor(ck, theme.text))
      linePaint.setStrokeWidth(2)
      linePaint.setAntiAlias(true)
      drawLine(canvas, ck, progressX, 0, progressX, h, linePaint)
      linePaint.delete()

      // Draw hover line
      if (hoverProgress !== null) {
        const hoverX = w * hoverProgress
        const hoverPaint = new ck.Paint()
        hoverPaint.setColor(createColor(ck, [1, 1, 1, 0.5]))
        hoverPaint.setStrokeWidth(1)
        hoverPaint.setAntiAlias(true)
        drawLine(canvas, ck, hoverX, 0, hoverX, h, hoverPaint)
        hoverPaint.delete()
      }

      // Keyboard focus ring for the (overlaid) seek slider
      if (focusedControl === "seek") {
        drawFocusRingRect(canvas, ck, 1, 1, w - 2, h - 2, 4, accentColor)
      }
    },
    [visualizationMode, isPlaying, currentTime, duration, hoverProgress, accentColor, analyserRef, dummyDataRef, frequencyBins, focusedControl, showTimeline]
  )

  return (
    <SkiaInteractiveCanvas
      // Decorative: the accessible element is the overlay / wrapper
      role="presentation"
      width={width}
      height={height}
      onDraw={draw}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      cursor={showTimeline ? "pointer" : "default"}
      // Redraw every frame while playing so the analyser data is live
      animate={isPlaying}
    />
  )
}

// ============================================================================
// Controls Component
// ============================================================================

interface ControlsProps {
  width: number
  height: number
  accentColor: ColorTuple
  /** Draw the elapsed / total time text. */
  showTimeline: boolean
  /** Draw (and hit test) the volume slider and mute button. */
  showVolume: boolean
}

function ControlsBar({ width, height, accentColor, showTimeline, showVolume }: ControlsProps) {
  const { isPlaying, togglePlay, currentTime, duration, volume, isMuted, toggleMuted, setVolume, focusedControl } =
    useAudioPlayerContext()
  const [isDraggingVolume, setIsDraggingVolume] = useState(false)
  const [hoverArea, setHoverArea] = useState<"play" | "mute" | "volume" | null>(null)

  // Layout constants
  const { buttonSize, playButtonX, timeTextX, muteButtonX, volumeSliderWidth, volumeSliderX } =
    getControlsLayout(width, height)

  const handlePointerDown = useCallback(
    (e: PointerEventData) => {
      // Check play button
      if (e.x >= playButtonX && e.x <= playButtonX + buttonSize && e.y >= (height - buttonSize) / 2 && e.y <= (height + buttonSize) / 2) {
        togglePlay()
        return
      }

      if (!showVolume) return

      // Check mute button
      if (e.x >= muteButtonX && e.x <= muteButtonX + buttonSize && e.y >= (height - buttonSize) / 2 && e.y <= (height + buttonSize) / 2) {
        toggleMuted()
        return
      }

      // Check volume slider
      if (e.x >= volumeSliderX && e.x <= volumeSliderX + volumeSliderWidth) {
        setIsDraggingVolume(true)
        const newVolume = clamp((e.x - volumeSliderX) / volumeSliderWidth, 0, 1)
        setVolume(newVolume)
      }
    },
    [playButtonX, buttonSize, height, togglePlay, showVolume, muteButtonX, toggleMuted, volumeSliderX, volumeSliderWidth, setVolume]
  )

  const handlePointerMove = useCallback(
    (e: PointerEventData) => {
      if (isDraggingVolume && showVolume) {
        const newVolume = clamp((e.x - volumeSliderX) / volumeSliderWidth, 0, 1)
        setVolume(newVolume)
      }

      // Update hover state
      if (e.x >= playButtonX && e.x <= playButtonX + buttonSize) {
        setHoverArea("play")
      } else if (showVolume && e.x >= muteButtonX && e.x <= muteButtonX + buttonSize) {
        setHoverArea("mute")
      } else if (showVolume && e.x >= volumeSliderX && e.x <= volumeSliderX + volumeSliderWidth) {
        setHoverArea("volume")
      } else {
        setHoverArea(null)
      }
    },
    [isDraggingVolume, showVolume, volumeSliderX, volumeSliderWidth, setVolume, playButtonX, buttonSize, muteButtonX]
  )

  const handlePointerUp = useCallback(() => {
    setIsDraggingVolume(false)
  }, [])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.background))

      // Draw play/pause button
      const playPaint = new ck.Paint()
      playPaint.setColor(createColor(ck, hoverArea === "play" ? accentColor : theme.surface))
      playPaint.setAntiAlias(true)

      const playCenterX = playButtonX + buttonSize / 2
      const playCenterY = h / 2
      canvas.drawCircle(playCenterX, playCenterY, buttonSize / 2, playPaint)
      playPaint.delete()

      // Draw play/pause icon
      const iconPaint = new ck.Paint()
      iconPaint.setColor(createColor(ck, theme.text))
      iconPaint.setAntiAlias(true)

      if (isPlaying) {
        // Pause icon (two bars)
        const barWidth = 4
        const barHeight = 14
        const gap = 4
        canvas.drawRect(
          ck.XYWHRect(playCenterX - gap - barWidth / 2, playCenterY - barHeight / 2, barWidth, barHeight),
          iconPaint
        )
        canvas.drawRect(
          ck.XYWHRect(playCenterX + gap - barWidth / 2, playCenterY - barHeight / 2, barWidth, barHeight),
          iconPaint
        )
      } else {
        // Play icon (triangle)
        const pathBuilder = new ck.PathBuilder()
        const size = 12
        pathBuilder.moveTo(playCenterX - size / 3, playCenterY - size / 2)
        pathBuilder.lineTo(playCenterX + size / 2, playCenterY)
        pathBuilder.lineTo(playCenterX - size / 3, playCenterY + size / 2)
        pathBuilder.close()
        const path = pathBuilder.detachAndDelete()
        canvas.drawPath(path, iconPaint)
        path.delete()
      }
      iconPaint.delete()

      // Draw time
      if (showTimeline) {
        const timeFont = createFont(ck, typeface, 12)
        const timePaint = new ck.Paint()
        timePaint.setColor(createColor(ck, theme.text))
        timePaint.setAntiAlias(true)

        const timeText = `${formatTime(currentTime)} / ${formatTime(duration)}`
        drawText(canvas, ck, timeText, timeTextX, h / 2 + 4, timeFont, timePaint, "left")
        timeFont.delete()
        timePaint.delete()
      }

      // Keyboard focus ring for the play button
      if (focusedControl === "play") {
        drawFocusRingCircle(canvas, ck, playCenterX, playCenterY, buttonSize / 2 + 3, accentColor)
      }

      if (!showVolume) return

      // Draw volume slider track
      const sliderY = h / 2
      const sliderHeight = 4

      const trackPaint = new ck.Paint()
      trackPaint.setColor(createColor(ck, theme.grid))
      trackPaint.setAntiAlias(true)
      drawRoundedRect(canvas, ck, volumeSliderX, sliderY - sliderHeight / 2, volumeSliderWidth, sliderHeight, 2, trackPaint)
      trackPaint.delete()

      // Draw volume slider fill
      const effectiveVolume = isMuted ? 0 : volume
      const fillWidth = volumeSliderWidth * effectiveVolume

      const fillPaint = new ck.Paint()
      fillPaint.setColor(createColor(ck, accentColor))
      fillPaint.setAntiAlias(true)
      if (fillWidth > 0) {
        drawRoundedRect(canvas, ck, volumeSliderX, sliderY - sliderHeight / 2, fillWidth, sliderHeight, 2, fillPaint)
      }
      fillPaint.delete()

      // Draw volume slider thumb
      const thumbX = volumeSliderX + fillWidth
      const thumbPaint = new ck.Paint()
      thumbPaint.setColor(createColor(ck, theme.text))
      thumbPaint.setAntiAlias(true)
      canvas.drawCircle(thumbX, sliderY, 6, thumbPaint)
      thumbPaint.delete()

      // Draw mute button
      const mutePaint = new ck.Paint()
      mutePaint.setColor(createColor(ck, hoverArea === "mute" ? accentColor : theme.surface))
      mutePaint.setAntiAlias(true)

      const muteCenterX = muteButtonX + buttonSize / 2
      canvas.drawCircle(muteCenterX, h / 2, buttonSize / 2, mutePaint)
      mutePaint.delete()

      // Draw speaker icon
      const speakerPaint = new ck.Paint()
      speakerPaint.setColor(createColor(ck, theme.text))
      speakerPaint.setAntiAlias(true)
      speakerPaint.setStrokeWidth(2)
      speakerPaint.setStyle(ck.PaintStyle.Stroke)

      // Speaker body
      const spkPathBuilder = new ck.PathBuilder()
      spkPathBuilder.moveTo(muteCenterX - 6, h / 2 - 4)
      spkPathBuilder.lineTo(muteCenterX - 2, h / 2 - 4)
      spkPathBuilder.lineTo(muteCenterX + 4, h / 2 - 8)
      spkPathBuilder.lineTo(muteCenterX + 4, h / 2 + 8)
      spkPathBuilder.lineTo(muteCenterX - 2, h / 2 + 4)
      spkPathBuilder.lineTo(muteCenterX - 6, h / 2 + 4)
      spkPathBuilder.close()
      const spkPath = spkPathBuilder.detachAndDelete()
      canvas.drawPath(spkPath, speakerPaint)
      spkPath.delete()

      if (!isMuted && volume > 0) {
        // Sound waves
        if (volume > 0.3) {
          const wavePathBuilder = new ck.PathBuilder()
          wavePathBuilder.moveTo(muteCenterX + 6, h / 2 - 4)
          wavePathBuilder.quadTo(muteCenterX + 10, h / 2, muteCenterX + 6, h / 2 + 4)
          const wavePath = wavePathBuilder.detachAndDelete()
          canvas.drawPath(wavePath, speakerPaint)
          wavePath.delete()
        }
        if (volume > 0.6) {
          const wavePath2Builder = new ck.PathBuilder()
          wavePath2Builder.moveTo(muteCenterX + 8, h / 2 - 6)
          wavePath2Builder.quadTo(muteCenterX + 14, h / 2, muteCenterX + 8, h / 2 + 6)
          const wavePath2 = wavePath2Builder.detachAndDelete()
          canvas.drawPath(wavePath2, speakerPaint)
          wavePath2.delete()
        }
      } else {
        // X for muted
        drawLine(canvas, ck, muteCenterX + 6, h / 2 - 5, muteCenterX + 12, h / 2 + 5, speakerPaint)
        drawLine(canvas, ck, muteCenterX + 12, h / 2 - 5, muteCenterX + 6, h / 2 + 5, speakerPaint)
      }

      speakerPaint.delete()

      // Keyboard focus rings for the overlaid native controls
      if (focusedControl === "mute") {
        drawFocusRingCircle(canvas, ck, muteCenterX, h / 2, buttonSize / 2 + 3, accentColor)
      } else if (focusedControl === "volume") {
        drawFocusRingRect(canvas, ck, volumeSliderX - 8, sliderY - 10, volumeSliderWidth + 16, 20, 10, accentColor)
      }
    },
    [isPlaying, currentTime, duration, volume, isMuted, hoverArea, accentColor, playButtonX, buttonSize, timeTextX, volumeSliderX, volumeSliderWidth, muteButtonX, focusedControl, showTimeline, showVolume]
  )

  return (
    <SkiaInteractiveCanvas
      // Decorative: the accessible element is the overlay / wrapper
      role="presentation"
      width={width}
      height={height}
      onDraw={draw}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      cursor="pointer"
    />
  )
}

// ============================================================================
// Main Component
// ============================================================================

const DEFAULT_AUDIO_ACCENT: ColorTuple = [0.3, 0.6, 1.0, 1.0]

/**
 * Canvas-rendered audio player.
 *
 * Keyboard / assistive tech: the drawn controls are backed by real, transparent
 * native controls laid over their canvas hit regions (play/pause button, seek
 * slider, volume slider, mute button), so Tab reaches each one, they carry
 * proper labels, and native keys work (Enter/Space on buttons; arrows, PageUp/
 * PageDown, Home/End on sliders). A focus ring is drawn in the canvas for the
 * focused control. Space toggles playback while focus is anywhere in the
 * player (except on a button, where Space activates that button).
 */
export const SkiaAudioPlayer = forwardRef<HTMLAudioElement, SkiaAudioPlayerProps>(
  (
    {
      src,
      width = 400,
      height = 120,
      className,
      autoPlay = false,
      showVisualization = true,
      showControls = true,
      showTimeline = true,
      showVolume = true,
      visualizationMode: initialVisualizationMode = "waveform",
      frequencyBins = 64,
      accentColor = DEFAULT_AUDIO_ACCENT,
      onError,
      onLoadedMetaData,
      onTimeUpdate,
      onEnded,
      onCanPlay,
      onPlay,
      onPause,
      crossOrigin,
      "aria-label": ariaLabel = "Audio player",
      "aria-labelledby": ariaLabelledBy
    },
    ref
  ) => {
    // Playback state mirrors the media element's events (autoplay may be blocked)
    const [isPlaying, setIsPlaying] = useState(false)
    const [currentTime, setCurrentTime] = useState(0)
    const [duration, setDuration] = useState(0)
    const [volume, setVolumeState] = useState(1)
    const [isAudioReady, setIsAudioReady] = useState(false)
    const [isMuted, setIsMuted] = useState(false)
    const [visualizationMode, setVisualizationMode] = useState<"waveform" | "frequency">(initialVisualizationMode)
    const [focusedControl, setFocusedControl] = useState<ControlId | null>(null)

    const internalAudioRef = useRef<HTMLAudioElement | null>(null)
    const analyserRef = useRef<AnalyserNode | null>(null)
    const prevVolumeRef = useRef(1)
    const dummyDataRef = useRef<Uint8Array | null>(null)

    // Latest props for the stable event handlers below
    const latestRef = useRef({
      onError, onLoadedMetaData, onTimeUpdate, onEnded, onCanPlay, onPlay, onPause,
      showVisualization, crossOrigin, src
    })
    latestRef.current = {
      onError, onLoadedMetaData, onTimeUpdate, onEnded, onCanPlay, onPlay, onPause,
      showVisualization, crossOrigin, src
    }

    // Merge refs
    const mergedAudioRef = useCallback(
      (node: HTMLAudioElement | null) => {
        internalAudioRef.current = node
        if (!ref) return
        if (typeof ref === "function") {
          ref(node)
        } else {
          (ref as MutableRefObject<HTMLAudioElement | null>).current = node
        }
      },
      [ref]
    )

    // Initialize dummy data
    useEffect(() => {
      if (!dummyDataRef.current) {
        const buffer = new ArrayBuffer(2048)
        const dummyData = new Uint8Array(buffer)
        for (let i = 0; i < dummyData.length; i++) {
          dummyData[i] = 128 + Math.sin(i * 0.01) * 20
        }
        dummyDataRef.current = dummyData
      }
    }, [])

    // Lazily build the Web Audio graph (analyser) when it is wanted and safe
    const tryInitAudioGraph = useCallback((): AudioGraph | null => {
      const audio = internalAudioRef.current
      if (!audio) return null

      const existing = reclaimGraph(audio)
      if (existing) {
        analyserRef.current = existing.analyser
        return existing
      }

      const { showVisualization: wantsViz, crossOrigin: co, src: currentSrc } = latestRef.current
      if (!wantsViz) return null
      // Without CORS a cross-origin source would play silence through Web Audio
      if (co === undefined && !isSameOriginSource(currentSrc)) return null

      const AudioCtor =
        typeof window !== "undefined"
          ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined
      if (!AudioCtor) return null

      let ctx: AudioContext | null = null
      try {
        ctx = new AudioCtor()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 2048
        const source = ctx.createMediaElementSource(audio)
        source.connect(analyser)
        analyser.connect(ctx.destination)

        const graph: AudioGraph = { ctx, source, analyser, closeTimer: null }
        audioGraphs.set(audio, graph)
        analyserRef.current = analyser
        return graph
      } catch (error) {
        console.warn("Audio context initialization failed:", error)
        ctx?.close().catch(() => {})
        return null
      }
    }, [])

    // Web Audio lifecycle. React removes DOM nodes before running passive
    // cleanups, so a still-connected element means the effect is only being
    // torn down temporarily (StrictMode re-run, <Activity mode="hidden">): keep
    // the graph, since the element can never get a second source node. A
    // disconnected element is a real unmount: release (disconnect + close).
    useEffect(() => {
      const audio = internalAudioRef.current
      if (!audio) return
      const graph = reclaimGraph(audio)
      if (graph) analyserRef.current = graph.analyser
      return () => {
        analyserRef.current = null
        if (audio.isConnected) {
          audio.pause()
          const kept = audioGraphs.get(audio)
          if (kept?.ctx.state === "running") kept.ctx.suspend().catch(() => {})
        } else {
          scheduleGraphRelease(audio)
        }
      }
    }, [])

    // Media element events (subscribed once; callbacks read from latestRef)
    useEffect(() => {
      const audio = internalAudioRef.current
      if (!audio) return

      const syncDuration = () => {
        setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
      }

      const handleLoadedMetadata = () => {
        syncDuration()
        setIsAudioReady(true)
        latestRef.current.onLoadedMetaData?.()
      }

      const handleTimeUpdate = () => {
        setCurrentTime(audio.currentTime)
        latestRef.current.onTimeUpdate?.()
      }

      const handleEnded = () => {
        setIsPlaying(false)
        setCurrentTime(0)
        latestRef.current.onEnded?.()
      }

      const handleError = () => {
        setIsAudioReady(false)
        latestRef.current.onError?.("Failed to load audio file.")
      }

      const handleCanPlay = () => {
        setIsAudioReady(true)
        latestRef.current.onCanPlay?.()
      }

      const handlePlay = () => {
        setIsPlaying(true)
        const graph = tryInitAudioGraph()
        if (graph?.ctx.state === "suspended") graph.ctx.resume().catch(() => {})
        latestRef.current.onPlay?.()
      }

      const handlePause = () => {
        setIsPlaying(false)
        latestRef.current.onPause?.()
      }

      const handleVolumeChange = () => {
        setVolumeState(audio.volume)
        setIsMuted(audio.muted)
      }

      // New source loaded into the element: reset derived state
      const handleEmptied = () => {
        setIsPlaying(!audio.paused)
        setCurrentTime(0)
        setDuration(0)
        setIsAudioReady(false)
      }

      audio.addEventListener("loadedmetadata", handleLoadedMetadata)
      audio.addEventListener("durationchange", syncDuration)
      audio.addEventListener("timeupdate", handleTimeUpdate)
      audio.addEventListener("ended", handleEnded)
      audio.addEventListener("error", handleError)
      audio.addEventListener("canplay", handleCanPlay)
      audio.addEventListener("play", handlePlay)
      audio.addEventListener("pause", handlePause)
      audio.addEventListener("volumechange", handleVolumeChange)
      audio.addEventListener("emptied", handleEmptied)

      // Sync with whatever already happened before subscribing (e.g. autoplay)
      setIsPlaying(!audio.paused)
      handleVolumeChange()

      return () => {
        audio.removeEventListener("loadedmetadata", handleLoadedMetadata)
        audio.removeEventListener("durationchange", syncDuration)
        audio.removeEventListener("timeupdate", handleTimeUpdate)
        audio.removeEventListener("ended", handleEnded)
        audio.removeEventListener("error", handleError)
        audio.removeEventListener("canplay", handleCanPlay)
        audio.removeEventListener("play", handlePlay)
        audio.removeEventListener("pause", handlePause)
        audio.removeEventListener("volumechange", handleVolumeChange)
        audio.removeEventListener("emptied", handleEmptied)
      }
    }, [tryInitAudioGraph])

    // Reset displayed progress when the source changes. `src` itself is set
    // only via the JSX attribute (no imperative assignment).
    useEffect(() => {
      setCurrentTime(0)
      setDuration(0)
      setIsAudioReady(false)
    }, [src])

    // Context actions
    const togglePlay = useCallback(async () => {
      const audio = internalAudioRef.current
      if (!audio) return

      if (!audio.paused) {
        audio.pause()
        return
      }

      // Create/resume the AudioContext inside the user gesture
      const graph = tryInitAudioGraph()
      if (graph?.ctx.state === "suspended") {
        await graph.ctx.resume().catch(() => {})
      }

      try {
        await audio.play()
      } catch (error) {
        // A newer load()/pause() interrupting play() is not a failure
        if ((error as { name?: string } | null)?.name === "AbortError") return
        console.error("Error toggling play:", error)
        latestRef.current.onError?.("Failed to play audio.")
      }
    }, [tryInitAudioGraph])

    const toggleMuted = useCallback(() => {
      const audio = internalAudioRef.current
      if (!audio) return
      if (audio.muted || audio.volume === 0) {
        audio.muted = false
        // Unmuting at zero volume would still be silent: restore the last level
        if (audio.volume === 0) audio.volume = prevVolumeRef.current || 1
      } else {
        audio.muted = true
      }
      setIsMuted(audio.muted)
      setVolumeState(audio.volume)
    }, [])

    const seek = useCallback((time: number) => {
      const audio = internalAudioRef.current
      if (!audio) return
      const max = Number.isFinite(audio.duration) ? audio.duration : 0
      const t = clamp(Number.isFinite(time) ? time : 0, 0, max)
      audio.currentTime = t
      setCurrentTime(t)
    }, [])

    const setVolume = useCallback((newVolume: number) => {
      const v = clamp(Number.isFinite(newVolume) ? newVolume : 0, 0, 1)
      if (v > 0) prevVolumeRef.current = v
      const audio = internalAudioRef.current
      if (audio) {
        audio.volume = v
        if (v > 0 && audio.muted) audio.muted = false
        setIsMuted(audio.muted)
      }
      setVolumeState(v)
    }, [])

    const toggleVisualizationMode = useCallback(() => {
      setVisualizationMode((prev) => (prev === "waveform" ? "frequency" : "waveform"))
    }, [])

    const contextValue: AudioPlayerContextProps = {
      isAudioReady,
      isPlaying,
      currentTime,
      duration,
      volume,
      // Volume 0 is presented as muted, as before
      isMuted: isMuted || volume === 0,
      togglePlay,
      toggleMuted,
      seek,
      setVolume,
      visualizationMode,
      toggleVisualizationMode,
      focusedControl
    }

    // Space toggles playback anywhere in the player, except on buttons (which
    // activate natively with Space).
    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== " " && e.key !== "Spacebar") return
        const target = e.target as HTMLElement
        if (target.tagName === "BUTTON") return
        e.preventDefault()
        void togglePlay()
      },
      [togglePlay]
    )

    // Focus tracking for the in-canvas focus rings (keyboard focus only)
    const focusHandlers = (id: ControlId) => ({
      onFocus: (e: React.FocusEvent<HTMLElement>) => {
        let visible = true
        try {
          visible = e.currentTarget.matches(":focus-visible")
        } catch {
          // :focus-visible unsupported
        }
        setFocusedControl(visible ? id : null)
      },
      onBlur: () => setFocusedControl((prev) => (prev === id ? null : prev))
    })

    // Calculate layout
    const controlsHeight = showControls ? 44 : 0
    const waveformHeight = showVisualization ? Math.max(0, height - controlsHeight) : 0
    const layout = getControlsLayout(width, controlsHeight)
    const controlsTop = waveformHeight
    const seekMax = duration > 0 ? duration : 0
    const effectiveMuted = isMuted || volume === 0

    return (
      <AudioPlayerContext.Provider value={contextValue}>
        <div
          className={className}
          style={{
            position: "relative",
            width,
            height,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            borderRadius: 8
          }}
          role="region"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          onKeyDown={handleKeyDown}
        >
          <audio
            ref={mergedAudioRef}
            src={src}
            preload="metadata"
            crossOrigin={crossOrigin}
            autoPlay={autoPlay}
            style={{ display: "none" }}
          />

          {showVisualization && (
            <WaveformVisualization
              width={width}
              height={waveformHeight}
              accentColor={accentColor}
              analyserRef={analyserRef}
              dummyDataRef={dummyDataRef}
              frequencyBins={frequencyBins}
              showTimeline={showTimeline}
            />
          )}

          {showControls && (
            <ControlsBar
              width={width}
              height={controlsHeight}
              accentColor={accentColor}
              showTimeline={showTimeline}
              showVolume={showVolume}
            />
          )}

          {/* Accessible native controls, overlaid on their canvas hit regions
              (or visually hidden when that part is not drawn). Pointer input
              falls through to the canvases. */}
          <button
            type="button"
            aria-label={isPlaying ? "Pause" : "Play"}
            onClick={() => void togglePlay()}
            {...focusHandlers("play")}
            style={
              showControls
                ? overlayStyle(layout.playButtonX, controlsTop + layout.buttonY, layout.buttonSize, layout.buttonSize)
                : visuallyHiddenStyle
            }
          />
          {showTimeline && (
            <input
              type="range"
              aria-label="Seek"
              min={0}
              max={seekMax}
              step={1}
              value={Math.min(currentTime, seekMax)}
              aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
              disabled={seekMax === 0}
              onChange={(e) => seek(Number(e.target.value))}
              {...focusHandlers("seek")}
              style={showVisualization ? overlayStyle(0, 0, width, waveformHeight) : visuallyHiddenStyle}
            />
          )}
          {showVolume && (
            <>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={effectiveMuted ? 0 : volume}
                aria-valuetext={`${Math.round((effectiveMuted ? 0 : volume) * 100)}%`}
                onChange={(e) => setVolume(Number(e.target.value))}
                {...focusHandlers("volume")}
                style={
                  showControls
                    ? overlayStyle(layout.volumeSliderX, controlsTop + layout.buttonY, layout.volumeSliderWidth, layout.buttonSize)
                    : visuallyHiddenStyle
                }
              />
              <button
                type="button"
                aria-label="Mute"
                aria-pressed={effectiveMuted}
                onClick={toggleMuted}
                {...focusHandlers("mute")}
                style={
                  showControls
                    ? overlayStyle(layout.muteButtonX, controlsTop + layout.buttonY, layout.buttonSize, layout.buttonSize)
                    : visuallyHiddenStyle
                }
              />
            </>
          )}
        </div>
      </AudioPlayerContext.Provider>
    )
  }
)

SkiaAudioPlayer.displayName = "SkiaAudioPlayer"
