// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Subdivide the same twelve corners at each distance. Water-worn pieces
// keep the shell. Rough ones break along a few oblique fracture planes.
export function shingle(round, level, variant, pos, rgb, uv, index) {
  const phi = (1 + Math.sqrt(5)) / 2
  const axes = [[-1,phi,0],[1,phi,0],[-1,-phi,0],[1,-phi,0],[0,-1,phi],[0,1,phi],
    [0,-1,-phi],[0,1,-phi],[phi,0,-1],[phi,0,1],[-phi,0,-1],[-phi,0,1]]
  let faces = [0,11,5,0,5,1,0,1,7,0,7,10,0,10,11,1,5,9,5,11,4,11,10,2,10,7,6,7,1,8,
    3,9,4,3,4,2,3,2,6,3,6,8,3,8,9,4,9,5,2,4,11,6,2,10,8,6,7,9,8,1]
  function unit(x, y, z) {
    const s = 1 / Math.hypot(x, y, z)
    return [x * s, y * s, z * s]
  }
  for (let i = 0; i < axes.length; i++) axes[i] = unit(...axes[i])
  for (let step = level; step < 2; step++) {
    const cache = new Map(), next = []
    function split(a, b) {
      const key = Math.min(a, b) * 1024 + Math.max(a, b)
      if (cache.has(key)) return cache.get(key)
      const u = axes[a], v = axes[b], id = axes.length
      axes.push(unit(u[0] + v[0], u[1] + v[1], u[2] + v[2]))
      cache.set(key, id)
      return id
    }
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i], b = faces[i + 1], c = faces[i + 2]
      const x = split(a, b), y = split(b, c), z = split(c, a)
      next.push(a,x,z, b,y,x, c,z,y, x,y,z)
    }
    faces = next
  }

  const phase = variant * 2.71, height = (round ? .19 : .29) + .053 * Math.sin(phase + .3)
  for (const [a, b, d] of axes) {
    const tooth = Math.sin(31 * a + 37 * b - 27 * d + phase)
    const warp = Math.sin(3 * a + 2 * d + phase) * Math.cos(3 * d - 2 * b)
    // A worn crest sits off centre. Keep the low points broad enough to
    // settle into a bed without making the whole silhouette an ellipse.
    let r = 1 + (round ? .096 * warp + .075 * Math.sin(phase + 2 * a - d) * d : .14 * warp)
    if (!round) {
      const chipped = Math.max(.001, .87 * b + .29 * a - .16 * d,
        .91 * a + .52 * d, -.66 * a + .68 * b + .38 * d, -.95 * d - .32 * b)
      r = Math.min(r, .8 / chipped) - .064 * Math.max(0, -tooth) ** 4
    }
    const offset = round ? b : 0
    const x = .47 * r * a + .055 * offset * Math.cos(phase)
    const y = height * (1 + b * r) * (1 + .34 * Math.min(0, offset))
    const z = round ? .335 * r * d * (1 + .23 * a) + .039 * b * Math.sin(phase)
      : .406 * r * d * (1 + .14 * a)
    pos.push(x, y, z)
    // An equal-area polar projection keeps pores round at the shoulder.
    const polar = .294 * Math.sqrt(2 / Math.max(.58, 1 + b))
    uv.push(.5 + polar * a, .5 + polar * d)
    const c = (.89 + .148 * tooth + .213 * warp) * (.68 + .32 * b)
    rgb.push(c, c * (1 - .04 * warp), c * (1 - .086 * warp))
  }
  index.push(...faces)
}
