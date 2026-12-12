/* eslint-disable @typescript-eslint/no-explicit-any */
// Per-chart prop fixtures: a "normal" case plus edge cases (empty, single
// point, all-equal, negatives, NaN/Infinity, huge inputs, ...).
// The suite adds a "tiny" (20x20) variant of each normal case automatically.
const NaN_ = Number.NaN
const series = (name: string, ys: number[], xs?: number[]) => ({ name, data: ys.map((y, i) => ({ x: xs ? xs[i] : i, y })) })
const items = (vals: number[]) => vals.map((value, i) => ({ label: `Item ${i}`, value }))
const big = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i))

export const fixtures: Array<{ chart: string; cases: Record<string, any> }> = [
  {
    chart: "LineChart",
    cases: {
      normal: { series: [series("A", [1, 4, 2, 8, 5]), series("B", [3, 2, 6, 1, 7])] },
      empty: { series: [] },
      emptySeries: { series: [series("A", [])] },
      singlePoint: { series: [series("A", [5])] },
      singlePointNoDots: { series: [series("A", [5])], showPoints: false },
      allEqual: { series: [series("A", [3, 3, 3, 3])] },
      negatives: { series: [series("A", [-1, -5, -3, -8])] },
      zeros: { series: [series("A", [0, 0, 0])] },
      nan: { series: [series("A", [1, NaN_, 3, Infinity, 2])] },
      allNaN: { series: [series("A", [NaN_, NaN_])] },
      nearFloatLimit: { series: [series("A", [1e16, 1e16 + 2, 1e16 + 4])] },
      stringX: { series: [{ name: "A", data: [{ x: "Jan", y: 1 }, { x: "Feb", y: 2 }] }], xAxisLabels: ["Jan", "Feb"] },
      large150k: { series: [series("A", big(150_000, (i) => Math.sin(i / 100)))], showPoints: false },
      axisTitles: { series: [series("A", [1, 4, 2, 8, 5])], xAxisLabel: "Time (s)", yAxisLabel: "Amplitude (dB)" },
      longXAxisLabels: {
        series: [series("A", big(12, (i) => i * 2))],
        xAxisLabels: big(12, (i) => `Mittwoch, ${i + 1}. Dezember 2026`),
        xAxisLabel: "A very long x axis title that cannot possibly fit in the plot area at all"
      }
    }
  },
  {
    chart: "BarChart",
    cases: {
      normal: { data: items([10, 25, 15, 30]) },
      empty: { data: [] },
      single: { data: items([7]) },
      allEqual: { data: items([5, 5, 5]) },
      negatives: { data: items([-10, -25, -5]) },
      mixed: { data: items([-10, 20, -5, 15]) },
      zeros: { data: items([0, 0, 0]) },
      nan: { data: items([1, NaN_, 3, Infinity]) },
      horizontalNegatives: { data: items([-10, -25, 5]), horizontal: true }
    }
  },
  {
    chart: "PieChart",
    cases: {
      normal: { data: items([30, 20, 50]) },
      empty: { data: [] },
      single: { data: items([42]) },
      zeros: { data: items([0, 0]) },
      negatives: { data: items([-5, -10]) },
      mixedNegative: { data: items([50, -50, 50]) },
      nan: { data: items([NaN_, 10, Infinity]) },
      donut: { data: items([1, 2, 3]), donut: true }
    }
  },
  {
    chart: "AreaChart",
    cases: {
      normal: { series: [series("A", [1, 4, 2, 8]), series("B", [3, 2, 6, 1])] },
      stacked: { series: [series("A", [1, 4, 2, 8]), series("B", [3, 2, 6, 1])], stacked: true },
      empty: { series: [] },
      allEmptySeries: { series: [series("A", []), series("B", [])] },
      singlePoint: { series: [series("A", [5])], showPoints: true },
      allEqual: { series: [series("A", [2, 2, 2])] },
      negatives: { series: [series("A", [-1, -4, -2])] },
      zeros: { series: [series("A", [0, 0, 0])] },
      zerosNoGradient: { series: [series("A", [0, 0, 0])], gradient: false },
      nan: { series: [series("A", [1, NaN_, 3])], stacked: true },
      nanX: { series: [{ name: "A", data: [{ x: NaN_, y: 1 }, { x: 2, y: 3 }] }] }
    }
  },
  {
    chart: "SparklineChart",
    cases: {
      normal: { data: [1, 5, 3, 8, 2], showMinMax: true, showLast: true },
      empty: { data: [] },
      singleLine: { data: [4], showMinMax: true, showLast: true },
      singleBar: { data: [4], type: "bar" },
      singleArea: { data: [4], type: "area" },
      allEqual: { data: [2, 2, 2], type: "area" },
      negatives: { data: [-3, -1, -4], type: "bar", showMinMax: true },
      zeros: { data: [0, 0, 0] },
      nan: { data: [1, NaN_, 3, Infinity, 2], fill: true, showMinMax: true, showLast: true, curveType: "smooth" },
      allNaN: { data: [NaN_, NaN_] },
      mixedBars: { data: [3, -2, 5, -4, 0], type: "bar", showMinMax: true }
    }
  },
  {
    chart: "ScatterChart",
    cases: {
      normal: {
        series: [{ name: "A", data: [{ x: 1, y: 2, size: 3 }, { x: 2, y: 5, size: 8 }, { x: 4, y: 3 }] }],
        showTrendLine: true
      },
      empty: { series: [] },
      single: { series: [{ name: "A", data: [{ x: 1, y: 1 }] }], showTrendLine: true },
      allXEqual: { series: [{ name: "A", data: [{ x: 0.1, y: 1 }, { x: 0.1, y: 2 }, { x: 0.1, y: 3 }] }], showTrendLine: true },
      allEqual: { series: [{ name: "A", data: [{ x: 1, y: 1 }, { x: 1, y: 1 }] }], showTrendLine: true },
      negatives: { series: [{ name: "A", data: [{ x: -1, y: -2 }, { x: -3, y: -5 }], shape: "diamond" }] },
      nan: {
        series: [{ name: "A", data: [{ x: NaN_, y: 1 }, { x: 1, y: NaN_ }, { x: 2, y: 2, size: NaN_ }, { x: 3, y: 4 }] }],
        showTrendLine: true
      }
    }
  },
  {
    chart: "GaugeChart",
    cases: {
      normal: { value: 65 },
      minEqualsMax: { value: 5, min: 5, max: 5 },
      emptyColors: { value: 40, colors: [] },
      singleColor: { value: 40, colors: [[1, 0, 0, 1]] },
      tickCountZero: { value: 40, tickCount: 0 },
      nanValue: { value: NaN_ },
      reversedRange: { value: 50, min: 100, max: 0 },
      overMax: { value: 500 },
      thresholds: {
        value: 95,
        thresholds: [
          { value: 80, color: [1, 0, 0, 1] },
          { value: 0, color: [0, 1, 0, 1] },
          { value: 50, color: [1, 1, 0, 1] }
        ]
      },
      thresholdNaN: { value: 30, thresholds: [{ value: NaN_, color: [1, 0, 0, 1] }] }
    }
  },
  {
    chart: "RadarChart",
    cases: {
      normal: {
        series: [
          { label: "A", data: [{ label: "a", value: 3 }, { label: "b", value: 5 }, { label: "c", value: 2 }, { label: "d", value: 4 }] },
          { label: "B", data: [{ label: "a", value: 1 }, { label: "b", value: 2 }, { label: "c", value: 5 }, { label: "d", value: 3 }] }
        ]
      },
      empty: { series: [] },
      twoAxes: { series: [{ data: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }] },
      zeros: { series: [{ data: [{ label: "a", value: 0 }, { label: "b", value: 0 }, { label: "c", value: 0 }] }] },
      negatives: { series: [{ data: [{ label: "a", value: -1 }, { label: "b", value: -2 }, { label: "c", value: -3 }] }] },
      nan: { series: [{ data: [{ label: "a", value: NaN_ }, { label: "b", value: 2 }, { label: "c", value: 3 }] }], showValues: true },
      maxZero: { series: [{ data: [{ label: "a", value: 1 }, { label: "b", value: 2 }, { label: "c", value: 3 }] }], max: 0 }
    }
  },
  {
    chart: "HeatmapChart",
    cases: {
      normal: { data: [{ x: "a", y: "1", value: 1 }, { x: "b", y: "1", value: 5 }, { x: "a", y: "2", value: 3 }, { x: "b", y: "2", value: 9 }] },
      empty: { data: [] },
      emptyWithLabels: { data: [], xLabels: ["a", "b"], yLabels: ["1", "2"] },
      nan: { data: [{ x: "a", y: "1", value: NaN_ }, { x: "b", y: "1", value: 2 }] },
      allNaN: { data: [{ x: "a", y: "1", value: NaN_ }] },
      allEqual: { data: [{ x: "a", y: "1", value: 2 }, { x: "b", y: "1", value: 2 }] },
      emptyColorScale: { data: [{ x: "a", y: "1", value: 2 }, { x: "b", y: "1", value: 4 }], colorScale: [] },
      keyCollision: { data: [{ x: "a-b", y: "c", value: 1 }, { x: "a", y: "b-c", value: 9 }] }
    }
  },
  {
    chart: "CandlestickChart",
    cases: {
      normal: {
        data: big(20, (i) => ({ date: `2024-01-${String(i + 1).padStart(2, "0")}`, open: 10 + i, high: 14 + i, low: 8 + i, close: 12 + (i % 3) - 1 + i, volume: 100 + i * 10 }))
      },
      empty: { data: [] },
      single: { data: [{ date: "2024-01-01", open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }] },
      allEqual: { data: big(5, (i) => ({ date: i, open: 5, high: 5, low: 5, close: 5 })) },
      nan: { data: [{ date: "x", open: NaN_, high: 2, low: 1, close: 1 }, { date: "y", open: 1, high: 3, low: 0, close: 2, volume: NaN_ }] },
      longDates: {
        data: big(8, (i) => ({ date: `Mittwoch, ${i + 1}. Dezember 2026`, open: 1, high: 3, low: 0, close: 2 }))
      }
    }
  },
  {
    chart: "FunnelChart",
    cases: {
      normal: { data: items([1000, 600, 300, 100]) },
      horizontal: { data: items([1000, 600, 300, 100]), orientation: "horizontal" },
      empty: { data: [] },
      single: { data: items([5]) },
      zeros: { data: items([0, 0, 0]), orientation: "horizontal" },
      negatives: { data: items([-5, -2]) },
      nan: { data: items([NaN_, 3, 1]), orientation: "horizontal" }
    }
  },
  {
    chart: "TreemapChart",
    cases: {
      normal: { data: [{ label: "A", value: 50 }, { label: "B", value: 30 }, { label: "C", value: 20 }, { label: "D", value: 5 }] },
      empty: { data: [] },
      single: { data: [{ label: "A", value: 1 }] },
      zeros: { data: [{ label: "A", value: 0 }, { label: "B", value: 0 }] },
      negatives: { data: [{ label: "A", value: -3 }, { label: "B", value: 10 }] },
      nan: { data: [{ label: "A", value: NaN_ }, { label: "B", value: 10 }, { label: "C", value: Infinity }] },
      allEqual: { data: big(6, (i) => ({ label: `N${i}`, value: 1 })) }
    }
  }
]
