// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import { bakeContacts, ploughMaterial } from '../src/index.js'
import { smooth, swellNoise as noise } from '../src/surfaces/base.js'
import { bankGeometry, randomStream, TIERS } from './study-scene.js'
import { RADIUS } from './lab-study.js'

const dryLand = new Set(['sand', 'desert', 'volcanic', 'crackedClay', 'curledMud', 'washedSilt', 'ironMud',
  'duneTrail', 'slateScree', 'windCrust', 'honeycombRock', 'rainPits', 'lavaRafts', 'ashStripes',
  'saltPan', 'wadiGravel', 'clayRills', 'hotEarth', 'dryingPool'])
const paved = new Set(['floorboards', 'parquet', 'terrazzo', 'largeTerrazzo', 'encaustic', 'treadPlate'])
const snow = new Set(['snow', 'slush', 'ruttedIce', 'puddleIce'])
const roadside = new Set(['roadAsphalt', 'roadSlabs', 'asphalt', 'zebraCrossing', 'tramJunction', 'brokenAsphalt'])
const widths = {
  'Flower beds': 5.38, 'Old lawn': 3.35, 'Village green': 5, 'Village lane': 3.1,
  'Park path': 2.45, 'Court with pit': 3.3, 'Loaded models': 3.25, 'Planting from afar': 3.7,
  'Cart track': 2.05, 'Wheel tracks': 2.05, 'Open field': 4.3, 'Fountain rim': 2.9,
  Gravel: 1.45, 'Blend: terrace': 2.8, 'Roman roundel': 3.12
}

export function verge(name, ground, options, quality, plant) {
  const { size, field, posts = [] } = options
  const key = ground.layers?.[0].surface.name
  const dry = dryLand.has(key), winter = snow.has(key), court = paved.has(key), street = roadside.has(key)
  const width = widths[name] ?? (court ? 2.9 : street ? (size[0] > 10 ? 4.4 : 2.45) : dry ? 2.25 : 1.79)
  const length = field ? 10 : Math.min(size[1] / 2 - 1.08, 7.3)
  const palette = winter ? [0xa6b2c4, 0xf1f1e8] : dry ? [0x775541, 0xc3a574] : [0x485023, 0x92934c]
  const { grid, density } = TIERS[quality]
  const fixed = court || street
  const edge = (x, z) => {
    const turn = smooth(2.1, 5.3, -z)
    const run = name === 'Park path' ? .19 * Math.min(z, 2) : .24 * Math.sin(z * .87) - .73 * turn
    const fray = .36 * (noise(x * .87, z * .87, 45) - .5) + .1 * Math.sin(4 * z + x)
    const end = Math.abs(z) - length + (fixed ? 0 : turn * (.36 * x + .24 * Math.sin(x * 2)))
    return Math.max(Math.abs(x - (fixed ? 0 : run)) - width, end) + (fixed ? 0 : fray)
  }
  const at = (x, z) => field ? 0 : ground.at(x, z) ?? 0
  function elevation(x, z) {
    const d = edge(x, z)
    if (d < -.68) return -.79
    const base = at(T.MathUtils.clamp(x, -.49 * size[0], .49 * size[0]), T.MathUtils.clamp(z, -.49 * size[1], .49 * size[1]))
    const ridge = noise(.38 * x, .38 * z, 27), erosion = noise(2 * x, 2 * z, 83)
    const bank = (.12 + .73 * ridge + .1 * erosion) * smooth(.13, 2.9, d)
    const rise = (1.35 + 2.4 * noise(x * .12, z * .13, 34)) * smooth(3, 14, d)
    return base + .062 + bank + rise - .21 * (1 - smooth(-.5, .15, d))
  }
  const bank = bankGeometry(7.5, grid, elevation, palette)
  const { put, shrub, grove, random, finish } = plant({ bank, quality, seed: dry ? 718 : 409, winter })
  // Plant in groups with breathing room between them. The low sun picks out
  // the tuft tips and projects a broken canopy across one side of the plot.
  if (!dry) {
    for (const [x, z, s] of [[-1.42, name === 'Park path' ? -4.48 : -3.86, 1.04], [1.73, -4.18, 1.1], [-2.7, 2.8, 1.18],
      [2.4, 3.1, .95], [-.46, -7.5, .88], [.09, -9.1, 1.22], [-3.6, -6.31, .87]]) {
      grove(x + Math.sign(x) * width, z, s)
    }
    const n = Math.round(11 * density)
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, r = 9 + random() * 5
      const x = Math.sin(a) * r, z = Math.cos(a) * r
      // Leave a window in the western tree line for light on the foreground.
      const gap = x < -5 && Math.abs(z - .6 * x) < 1.6
      grove(x, gap ? z + 1.96 : z, .8 + .51 * random())
    }
  }
  for (let i = 0; i < 1360 * density; i++) {
    const x = (random() - .5) * 15, z = (random() - .55) * 17, d = edge(x, z)
    if (d < .045 || d > 3.5) continue
    const y = bank.height(x, z), patch = noise(x * 1.16, z * 1.16, 93)
    const r = random()
    if (r < .18 || (dry && patch < .54)) {
      const size = .016 + .215 * random() ** 3
      put(2, x, y - size * .09, z, size, size * (.39 + random() * .52), size * .78,
        winter ? 0xdcdee1 : dry ? 0x907359 : 0x796f58, r * 42, .29 * random())
    } else if (!winter && patch > .38) {
      if (!dry && d > .7 && r > .82) shrub(x, z, .43 + .68 * random())
      const h = (.065 + .28 * random() ** 2) * (.66 + patch)
      put(3, x, y, z, h * .64, h, h * .64, dry ? 0xb59958 : r > .78 ? 0xa39a4e : 0x687433, 24 * r)
    }
  }
  // Coarse chips settle on the material side of the join. Keep the centre
  // and the ball clear, even in a close view of the edge.
  if (!court && !field) for (let i = 0; i < 620 * density; i++) {
    const z = (random() - .5) * Math.min(10, length * 2)
    const x = (i % 2 ? 1 : -1) * (width - .4 + random() * .6)
    const d = edge(x, z)
    if (d > .15 || d < -.63) continue
    const y = Math.max(at(x, z), bank.height(x, z))
    const r = .006 + random() ** 3 * .031
    if (!winter && !dry && random() < .18)
      put(5, x, y + .002, z, r * .8, r, r * 1.45, 0x925727, random() * 6.28, .04)
    else put(2, x, y, z, r, .58 * r, r * .86, winter ? 0xe7eaf0 : dry ? 0xb39176 : 0x786651, random() * 6.28)
  }
  // A shallow stone base and pergola frame finished floors. Both the slats
  // and the posts cast real shadows, leaving the floor pattern unobstructed.
  if (court || street) for (const sign of [-1, 1]) {
    const x = sign * width
    const count = Math.ceil(2 * length / .82), run = 2 * length / count
    for (let i = 0; i < count; i++) {
      const z = -length + (i + .5) * run
      put(0, x, at(x, z) + .035, z, .22, .21, run - .007, 0xa6977f)
    }
    if (court) {
      for (const z of [-4.6, -1.6, 1.4, 4.4]) {
        put(0, x, 1.42, z, .16, 2.84, .16, 0x624b3a)
        put(0, x, .18, z, .27, .37, .27, 0x97836c)
      }
      put(0, x, 2.86, 0, .18, .18, 9.84, 0x584532)
    }
  }
  if (court) for (let j = -6; j <= 6; j++) put(0, 0, 3, .78 * j, 2 * width + .64, .13, .093, 0x856641)
  for (const [x, z] of posts) put(0, x, at(x, z) + .7, z, .4, 1.4, .4, 0xbdb4a2)
  const result = finish()
  if (options.hole) {
    const pit = new T.Mesh(new T.PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x4a3d2d }))
    pit.position.y = -.58
    pit.receiveShadow = true
    result.group.add(pit)
    const dispose = result.dispose
    result.dispose = () => { pit.geometry.dispose(); pit.material.dispose(); dispose() }
  }
  return result
}

// The seam is a closed sinusoid on the sphere. Its recessed margins and the
// fine flecks of felt use one generated texture for colour and bump.
export function tennisBall() {
  const width = 384, height = width / 2, data = new Uint8Array(width * height * 4)
  const random = randomStream(951)
  const felt = new T.Color(0xc9dc26), seam = new T.Color(0xfffce4), colour = new T.Color()
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const a = Math.PI * 4 * (i + .5) / width, lat = Math.PI * ((j + .5) / height - .5)
    const delta = Math.abs(lat - .8 * Math.cos(a)) / Math.hypot(1, 1.6 * Math.sin(a) / Math.max(.65, Math.cos(lat)))
    const line = 1 - smooth(.039, .057, delta)
    const rim = 1 - smooth(.004, .022, Math.abs(delta - .054))
    colour.copy(felt).lerp(seam, line).multiplyScalar((.67 + random() * .33) * (1 - rim * .39))
    const k = 4 * (j * width + i)
    data[k] = colour.r * 255
    data[k + 1] = colour.g * 255
    data[k + 2] = colour.b * 255
    data[k + 3] = 255
  }
  const map = new T.DataTexture(data, width, height)
  map.wrapS = T.RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.needsUpdate = true
  const shape = new T.SphereGeometry(RADIUS, 56, 36)
  const ball = new T.Mesh(shape, new T.MeshStandardMaterial({ map, bumpMap: map, bumpScale: .0018, roughness: .93 }))
  ball.name = 'Tennis ball · 67 mm'
  ball.castShadow = ball.receiveShadow = true
  shape.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(-.42, .37, -.81)))
  // Occlusion beneath the felt is much narrower than a low-tier shadow texel.
  const ring = new T.RingGeometry(0, .057, 28, 7).rotateX(-Math.PI / 2)
  const p = ring.attributes.position, colours = []
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i))
    colours.push(1, 1, 1, .77 * Math.exp(-((r / .025) ** 2)))
  }
  ring.setAttribute('color', new T.Float32BufferAttribute(colours, 4))
  const contact = new T.Mesh(ring, new T.MeshBasicMaterial({
    color: 0x251d16, vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  }))
  ball.add(contact)
  return ball
}

export function supportBall(ball, point, ground, field) {
  ball.position.copy(point)
  // The actual triangulation can cut across a narrow rut or a raised clod.
  const ray = new T.Raycaster(new T.Vector3(point.x, point.y + 2, point.z), new T.Vector3(0, -1, 0))
  const hit = !field && ray.intersectObject(ground.mesh, false)[0]
  const up = new T.Vector3(0, 1, 0), normal = hit ? hit.face.normal : up
  const offset = RADIUS - .0008
  ball.position.y = (hit ? hit.point.y : 0) + offset / Math.max(.85, normal.y)
  const contact = ball.children[0]
  contact.position.copy(normal).multiplyScalar(.0004 - offset)
  contact.quaternion.setFromUnitVectors(up, normal)
}

export function contactModels(renderer, ground, options, contacts) {
  const stone = new T.MeshStandardMaterial({ color: 0xbdb4a2, roughness: .9 })
  const pots = new T.InstancedMesh(new T.CylinderGeometry(.42, .3, .8, 24), stone, 3)
  const matrix = new T.Matrix4()
  for (const [i, [x, z]] of [[-1.6, .4], [.2, -1.1], [1.7, .6]].entries()) {
    pots.setMatrixAt(i, matrix.makeTranslation(x, .4, z))
  }
  const steps = new T.Mesh(new T.BoxGeometry(2.6, .32, 1), stone)
  steps.position.set(-1.2, .16, -3)
  steps.rotation.y = .35
  pots.castShadow = pots.receiveShadow = steps.castShadow = steps.receiveShadow = true
  ground.group.add(pots, steps)
  if (contacts) ground.setContacts([bakeContacts(renderer, [pots, steps], { size: options.size })])
  return () => {
    pots.dispose()
    pots.geometry.dispose()
    steps.geometry.dispose()
    stone.dispose()
  }
}

// Keep a single sheet and mask for the landscape-scale ploughMaterial example.
export function fieldSheet(options) {
  const material = ploughMaterial(new T.MeshStandardMaterial({ color: 0x788144 }), options)
  const sheet = new T.Mesh(new T.PlaneGeometry(100, 100).rotateX(-Math.PI / 2), material)
  sheet.receiveShadow = true
  const compile = material.onBeforeCompile
  let uniforms, wet = 0, wear = 0
  function set(w, amount) {
    wet = w
    wear = amount
    material.roughness = 1 - .63 * wet
    material.color.setHex(0x788144).multiplyScalar(1 - .47 * wet)
    if (!uniforms) return
    uniforms.fieldRidge.value.y = .09 * (1 - .84 * wear)
    uniforms.fieldDark.value.set(.055, .036, .022).multiplyScalar(1 - .56 * wet)
    uniforms.fieldLight.value.set(.19, .135, .085).multiplyScalar(1 - .56 * wet)
  }
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    uniforms = shader.uniforms
    set(wet, wear)
  }
  return { sheet, set }
}
