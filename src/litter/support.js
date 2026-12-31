// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to pack the node moss leaves beside the litter maps.
// Rasterise the settled footprints once for contact shade and distant colour.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, Vector4 } from 'three'
import { ownerOf } from '../ownership.js'

export const bands = [[.82, 1.32], [2.4, 3.6], [4.65, 6.45]]

export function pile(size, centre, floor, quality) {
  const x0 = centre[0] - size[0] * .5, z0 = centre[1] - size[1] * .5
  const resolution = Math.min(quality === 'low' ? 96 : 224, 1536 / Math.max(...size))
  const width = Math.ceil(size[0] * resolution), height = Math.ceil(size[1] * resolution)
  const rx = width / size[0], rz = height / size[1], count = width * height
  const dry = new Float32Array(count).fill(-Infinity)
  const paint = new Uint8Array(4 * count)
  const shade = new Uint8Array(count)
  let capacity = 0, x, z, base
  function cell(a, b) {
    const i = Math.floor((a - x0) * rx), j = Math.floor((b - z0) * rz)
    return i >= 0 && i < width && j >= 0 && j < height ? j * width + i : -1
  }
  function place(geo, item) {
    const { cx, cz, dx, dz, length, breadth, colour } = item
    const p = geo.attributes.position.array, n = p.length / 3, ratio = breadth / length
    if (n > capacity) {
      capacity = n
      x = new Float64Array(n)
      z = new Float64Array(n)
      base = new Float64Array(n)
    }
    const a = item.fit[0].dry
    for (let i = 0; i < n; i++) {
      const u = p[3*i], v = p[3*i+2]
      x[i] = (cx + dx*u - dz*ratio*v - x0)*rx - .5
      z[i] = (cz + dz*u + dx*ratio*v - z0)*rz - .5
      base[i] = a[3] + a[0]*u + a[2]*v + a[1]*p[3*i+1]
    }
    // Rasterise the actual projected triangles, including gaps between
    // forks, lobes and petioles. Only the upper skin deposits pigment.
    raster(geo, width, height, x, z, (k, t, j, l, m, r, f, g, light) => {
      const y = (1 - f - g) * base[l] + f * base[m] + g * base[r]
      if (y < dry[k]) return
      dry[k] = y
      const strength = 1 - .84 * Math.max(0, (item.age - .58) / .42)
      const gain = 255 * light * strength * (item.kind === 'wood' ? .61 : .94)
      paint[4*k] = Math.min(255, gain * colour.r)
      paint[4*k+1] = Math.min(255, gain * colour.g)
      paint[4*k+2] = Math.min(255, gain * colour.b)
      paint[4*k+3] = 255 * strength
      const clearance = y - floor(x0 + (t + .5) / rx, z0 + (j + .5) / rz)
      shade[k] = 255 * strength / (1 + Math.max(0, clearance) * 55)
    })
  }

  return {
    place,
    top(x, z) { return dry[cell(x, z)] ?? -Infinity },
    bake(ground, contacts, mat, bakedOnly) {
      // A low frequency contact term survives replacement of user contacts.
      // Keep leaf edges and pigment in their own premultiplied mip pyramid.
      const stride = Math.ceil(width/4)
      const shadow = new Float32Array(stride * Math.ceil(height/4))
      for (let i = 0; i < count; i++) {
        const a = shade[i], b = i % width ? shade[i-1] : 0, c = (i+1) % width ? shade[i+1] : 0
        const d = shade[i-width] ?? 0, e = shade[i+width] ?? 0
        const soft = (4 * a + b + c + d + e) / 8
        const x = (i%width) >> 2, z = (i/width) >> 2
        shadow[z*stride+x] += soft * (.45 / (255*16))
        if (!paint[4*i+3]) paint[4*i+3] = soft * .87
      }
      addPigment(ground, paint, width, height, mat, bakedOnly)
      keepContacts(ground, contacts, shadow, stride, x0, z0, rx/4, rz/4)
    },
  }
}

// Keep only the coarse contact channel when hosts replace their props.
// Keeping the rasteriser's closure here would pin the full height cache.
function keepContacts(ground, contacts, shadow, stride, x0, z0, rx, rz) {
  const field = { shade(x, z) {
    const i = Math.floor((x-x0)*rx), j = Math.floor((z-z0)*rz)
    return i >= 0 && i < stride && j >= 0 ? shadow[j*stride+i] ?? 0 : 0
  } }
  const set = ground.setContacts
  ground.setContacts = inputs => set([...inputs, field])
  ground.setContacts(contacts)
}

function addPigment(ground, pixels, width, height, mat, bakedOnly) {
  // The unique footprints, flattened leaves and repeating needles share
  // a mipmapped texture. Keep the CPU weather map and UVs unchanged.
  const needles = ground.uniforms.gNeedles?.value.image
  const sampler = needles ? 'gNeedles' : 'gLitter'
  const moss = needles && ground.uniforms.gMossTile?.value.image
  const { map, window, scraps, shoots, w, h } = pigmentAtlas(needles, moss, pixels, width, height, mat)
  const material = ground.mesh.material
  ownerOf(material).keep(map)
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey
  const suffix = '|litter' + (mat ? '-mat' : '') + (scraps ? '-scraps' : '') + (bakedOnly ? '-flat' : '')
  material.customProgramCacheKey = () => key.call(material) + suffix
  const extent = { value: new Vector4(0, 0, width/w, height/h) }
  const duff = mat && { value: new Vector4(0, (h-mat.height)/h, mat.width/w, mat.height/h) }
  const end = 's.colour *= 1. - .30*gI.b*s.wets;'
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.uniforms[sampler] = { value: map }
    shader.uniforms.gFallWindow = extent
    if (needles) shader.uniforms.gNeedleWindow = window
    if (shoots) shader.uniforms.gMossWindow = shoots
    if (scraps) {
      shader.uniforms.gScraps = scraps
      shader.fragmentShader = 'uniform vec4 gScraps;\n' + shader.fragmentShader
    }
    if (duff) {
      shader.uniforms.gMatWindow = duff
      // The winter remnants lie under needles, moss and all wet films.
      // Keep high bark and exposed stone free of the buried leaf layer.
      shader.fragmentShader = '#define LITTER_MAT\n' + 'uniform vec4 gMatWindow;\n' +
        shader.fragmentShader.replace('/* ground-litter */', `
        vec2 matSize=gMatWindow.zw/gBox.zw;
        vec4 oldLeaves=textureGrad(${sampler},gMatWindow.xy+(p-gBox.xy)*matSize,wx*matSize,wy*matSize);
        ${scraps ? `
        if(fp<.003){
          const mat2 drift=mat2(.6,.8,-.8,.6);
          vec2 small=drift*p*1.875+.035*sin(p.yx*8.21)+.006*(spot.rb-.5);
          vec4 flecks=textureGrad(${sampler},gScraps.xy+fract(small)*gScraps.zw,
            (drift*wx)*1.875*gScraps.zw,(drift*wy)*1.875*gScraps.zw);
          float detail=(1.-smoothstep(.0008,.003,fp))*.91*oldLeaves.a;
          oldLeaves.r=oldLeaves.r*(1.-detail*flecks.a)+detail*flecks.r;
          oldLeaves.gb=mix(oldLeaves.gb,.50196+(flecks.gb-.50196)*drift,detail*flecks.a);
        }` : ''}
        float matCover=(1.-.37*gWear)*(1.-.48*gI.b);
#ifdef FOREST_ROOTS
        matCover*=1.-smoothstep(.002,.013,rootProfile.y);
#endif
        float buried=oldLeaves.a*matCover;
        vec3 humus=mix(vec3(.254,.105,.044),vec3(.368,.215,.085),spot.r)
          *oldLeaves.r*(.8+.41*edge.g);
        s.colour=s.colour*(1.-buried)+humus*matCover;
        s.slope=s.slope*(1.-.64*buried)+(oldLeaves.gb-.50196)*1.48*buried;
        s.pores=mix(s.pores,.78,buried);
        s.rough=mix(s.rough,.88,buried);
      `)
    }
    shader.fragmentShader = (needles ? '#define LITTER_ATLAS\n' : 'uniform sampler2D gLitter;\n') +
      'uniform vec4 gFallWindow;\n' + shader.fragmentShader.replace(end, `
      vec2 fallSize=gFallWindow.zw/gBox.zw;
      vec4 fall=textureGrad(${sampler},(p-gBox.xy)*fallSize,wx*fallSize,wy*fallSize);
      ${bakedOnly ? 'float tintShare=1.;' : `
      float tintShare = smoothstep(${bands[2][0]}, ${(bands[2][0] + bands[2][1]) / 2}, gDist);
      vec2 penumbra=vec2(.014)*fallSize;
      vec2 shadeAt=(p-gBox.xy-.007*gSun.xz)*fallSize;
      float shade=textureGrad(${sampler},shadeAt,vec2(penumbra.x,0.),vec2(0.,penumbra.y)).a;
      float coverShade=(.46*fall.a+.54*shade)*(1.-tintShare);
      s.ao *= 1.-.71*coverShade;
      s.lit *= 1.-.83*coverShade;`}
      s.colour *= 1. - fall.a*tintShare;
      s.colour += fall.rgb * tintShare * (1.-.46*gWet);
      ${end}`)
  }
}

/** Project an indexed outline into the bed, keeping its barycentric coordinates. */
export function raster(geo, width, height, x, z, write) {
  const ix = geo.index.array, rgb = geo.attributes.color.array
  for (let i = 0; i < ix.length; i += 3) {
    const l = ix[i], m = ix[i + 1], r = ix[i + 2]
    const left = Math.max(0, Math.ceil(Math.min(x[l], x[m], x[r])))
    const right = Math.min(width - 1, Math.floor(Math.max(x[l], x[m], x[r])))
    const top = Math.max(0, Math.ceil(Math.min(z[l], z[m], z[r])))
    const bottom = Math.min(height - 1, Math.floor(Math.max(z[l], z[m], z[r])))
    if (left > right || top > bottom) continue
    const ax = x[m] - x[l], az = z[m] - z[l], bx = x[r] - x[l], bz = z[r] - z[l]
    const det = ax * bz - az * bx
    if (Math.abs(det) < 1e-8) continue
    const light = (rgb[3*l] + rgb[3*m] + rgb[3*r]) * .295
    for (let j = top; j <= bottom; j++) for (let t = left; t <= right; t++) {
      const f = ((t - x[l]) * bz - (j - z[l]) * bx) / det
      const g = ((j - z[l]) * ax - (t - x[l]) * az) / det
      if (f < 0 || g < 0 || f + g > 1) continue
      const k = j * width + t
      write(k, t, j, l, m, r, f, g, light)
    }
  }
}

// The depth adapter can also pack just the two repeating maps when the
// ground has no loose litter. The same guard width protects both atlases.
export function pigmentAtlas(needles, moss, pixels = new Uint8Array(), width = 0, height = 0, mat) {
  const guard = 16, n = needles?.width ?? 0
  const detail = mat?.detail
  const band = needles ? n + 2*guard : 0
  // Keep the depth pass within the same sampler budget. The three
  // repeating maps occupy one column beside the unique footprints.
  const mossY = band + (detail ? detail.height + 2*guard : 0)
  const column = Math.max(n, detail?.width ?? 0, moss?.width ?? 0)
  const w = Math.max(mat?.width ?? 0, column ? width + column + 3*guard : width)
  const top = Math.max(height, mossY + (moss ? moss.height + 2*guard : 0))
  const h = mat ? top + 2*guard + mat.height : top
  const data = w === width && h === height ? pixels : new Uint8Array(4 * w * h)
  if (data !== pixels) {
    for (let j = 0; j < height; j++) data.set(pixels.subarray(4*j*width,4*(j+1)*width),4*j*w)
  }
  function repeat(image, y) {
    const n = image.width
    for (let j = -guard; j < n+guard; j++) for (let i = -guard; i < n+guard; i++) {
      const from = 4 * ((i+n)%n + (j+n)%n*n)
      const to = 4 * (width + 2*guard + i + w*(j+guard+y))
      for (let k = 0; k < 4; k++) data[to+k] = image.data[from+k]
    }
    return { value: new Vector4((width+2*guard)/w, (guard+y)/h, n/w, n/h) }
  }
  const window = needles && repeat(needles, 0)
  const scraps = detail && repeat(detail, band)
  const shoots = moss && repeat(moss, mossY)
  if (mat) {
    for (let j=0; j<mat.height; j++) {
      const start = 4*j*mat.width
      data.set(mat.data.subarray(start, start + 4*mat.width), 4*w*(h-mat.height+j))
    }
  }
  const map = new DataTexture(data, w, h)
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return { map, window, scraps, shoots, w, h }
}
