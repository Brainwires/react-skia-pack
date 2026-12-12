/** @type {import('next').NextConfig} */
// No bundler configuration is needed: SkiaProvider loads canvaskit.js and
// canvaskit.wasm at runtime from `wasmPath` (copied into public/ by the
// postinstall `react-skia-pack copy-wasm`), so they never pass through
// webpack or Turbopack.
const nextConfig = {}

module.exports = nextConfig
