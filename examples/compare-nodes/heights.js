// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to expose required probes and locate height tolerance violations.
// Use the surface lab's 128 × 128 sampling lattice and 0.1 mm tolerance.
// One shader description supplies the reference and the TSL depth probe.
import { FloatType, Mesh, NearestFilter, PlaneGeometry, ShaderMaterial, WebGLRenderTarget } from 'three'
import { getSurface } from 'groundsjs'
import { INPUT_GLSL } from '../../src/shading.js'
import { noiseTexture } from '../../src/textures.js'
import { gridCamera, gridPass } from '../../src/nodes/pass.js'

const side = 128, step = 0.0137
export const heightTolerance = 1e-4

export function hasHeightProbe(name) {
  const surface = getSurface(name)
  return surface.glsl.includes('float ' + (surface.shader ?? name) + 'Depth(')
}

export function heightProbe(name) {
  const surface = getSurface(name)
  const key = (surface.shader ?? name) + 'Depth'
  if (!hasHeightProbe(name)) return null
  const noise = noiseTexture()
  const source = new ShaderMaterial({
    uniforms: { gNoise: { value: noise } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy,0.,1.); }',
    fragmentShader: `#define LEVEL 0
#define RELIEF 0
${INPUT_GLSL.replace(/varying (vec\d g\w+);/g, '$1;')}
${(surface.chunks ?? []).join('')}
${surface.pars ?? ''}
${surface.glsl}
void main() { gl_FragColor = vec4(${key}((floor(gl_FragCoord.xy)-${side / 2}.)*${step})); }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), gridPass(source))
  mesh.frustumCulled = false
  const target = new WebGLRenderTarget(side, side, {
    type: FloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter,
  })
  const cpu = new Float32Array(side * side)
  for (let i = 0; i < cpu.length; i++) {
    cpu[i] = surface.depth((i % side - side / 2) * step, (Math.floor(i / side) - side / 2) * step)
  }
  return {
    mesh, source, target, cpu,
    dispose() { mesh.geometry.dispose(); target.dispose(); source.dispose(); noise.dispose() },
  }
}

function deviations(a, b) {
  if (!a.length || a.length !== b.length) throw new RangeError('Height grid sizes differ')
  let worst = 0, index = 0, off = 0, sum = 0
  for (let i = 0; i < a.length; i++) {
    const delta = Math.abs(a[i] - b[i])
    if (!Number.isFinite(delta)) throw new Error('Non-finite depth sample at ' + i)
    if (delta > worst) { worst = delta; index = i }
    sum += delta
    if (delta > heightTolerance) off++
  }
  return {
    maxMetres: worst, meanMetres: sum / a.length, fractionOverTolerance: off / a.length, overTolerance: off,
    worst: off ? { index, firstMetres: a[index], secondMetres: b[index] } : null,
  }
}

// Read the first channel of the height probe or a live flow target.
export async function readHeight(renderer, target, rawRows = false) {
  const { width, height } = target
  const rgba = renderer.isWebGLRenderer
    ? await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, new Float32Array(width * height * 4))
    : await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)
  const flipped = !rawRows && renderer.backend?.isWebGLBackend
  const stride = rgba.length / height
  const values = new Float32Array(width * height)
  for (let z = 0; z < height; z++) {
    const row = flipped ? height - 1 - z : z
    for (let x = 0; x < width; x++) values[z * width + x] = rgba[row * stride + x * 4]
  }
  return values
}

export function compareFlow(a, b) {
  return {
    samples: a.surface.length, toleranceMetres: heightTolerance,
    nodesVsClassic: deviations(b.surface, a.surface),
    solverSamples: a.solver.length, solverNodesVsClassic: deviations(b.solver, a.solver),
  }
}

export async function compareHeights(name, classic, nodes) {
  const probe = heightProbe(name)
  if (!probe) return null
  const { mesh, source, target, cpu } = probe
  const material = mesh.material
  async function sample(renderer) {
    const previous = renderer.getRenderTarget()
    try {
      mesh.material = renderer === classic ? source : material
      renderer.setRenderTarget(target)
      renderer.render(mesh, gridCamera())
      return await readHeight(renderer, target)
    } finally { renderer.setRenderTarget(previous) }
  }
  try {
    const a = await sample(classic), b = await sample(nodes)
    return {
      samples: cpu.length, toleranceMetres: heightTolerance,
      classicVsCPU: deviations(a, cpu), nodesVsCPU: deviations(b, cpu), nodesVsClassic: deviations(b, a),
    }
  } finally { probe.dispose() }
}
