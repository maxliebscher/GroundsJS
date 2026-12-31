// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Adapted the living bed and shoot finish to native TSL and cached relief.
// Added chipped shoulders, dry runner colour and the sheltered water film.
// Share the woodland pigments with bark and limit glare in wet litter.
// Broaden wet highlights over porous forest soil and the root collar.
import { DataTexture, LinearFilter, NodeUpdateType, StorageTexture, Vector3 } from 'three/webgpu'
import { pigmentAtlas } from '../litter/support.js'
import {
  Fn, If, abs, attribute, clamp, dFdx, dFdy, dot, float, fract, fwidth, instanceIndex, length,
  max, min, mix, normalize, positionGeometry, positionLocal, sign, smoothstep, texture, textureStore, uint,
  uniform, uvec2, vec2, vec3, vec4,
} from 'three/tsl'

const caches = new WeakMap()
const atlases = new WeakMap()
const fields = new WeakMap()

// An explicit root or stone mask alongside depth pages and a shadow
// would need a seventeenth texture. Both fields are linear RGBA8 without
// mips. Clamp at texel centres so even a one-row bed cannot bleed.
function fieldSampler(g, info, climate) {
  let atlas = fields.get(info)
  if (!atlas) {
    const w = Math.max(info.image.width, climate.image.width)
    const h = info.image.height + climate.image.height
    const data = new Uint8Array(4*w*h)
    const map = new DataTexture(data, w, h)
    map.minFilter = map.magFilter = LinearFilter
    map.name = 'Moss contacts and climate'
    function copy({ image: { data: src, width, height } }, y) {
      for (let j = 0; j < height; j++)
        data.set(src.subarray(4*j*width,4*(j+1)*width),4*(j+y)*w)
    }
    let a, b
    function update() {
      if (a === info.version && b === climate.version) return
      if (a !== info.version) copy(info,0)
      if (b !== climate.version) copy(climate,info.image.height)
      a = info.version
      b = climate.version
      map.needsUpdate = true
    }
    update()
    fields.set(info,atlas = { map, update })
    info.addEventListener('dispose',function release() {
      info.removeEventListener('dispose',release)
      fields.delete(info)
      map.dispose()
    })
  }
  const { map, update } = atlas
  const size = vec2(map.image.width, map.image.height)
  return (tex, uv) => {
    if (tex !== g.gMap && tex !== g.gWeather) return tex.sample(uv)
    const { width, height } = tex.value.image
    const box = vec2(width,height)
    const p = clamp(uv.mul(box),vec2(.5),box.sub(.5))
    const at = tex === g.gMap ? p : p.add(vec2(0,info.image.height))
    const sample = texture(map,at.div(size))
    sample.updateBeforeType = NodeUpdateType.RENDER
    sample.updateBefore = update
    return sample
  }
}

// Loose litter normally supplies this atlas. A standalone depth bed may
// have only the needle carpet, which still needs the shared sampler.
export function packMoss(uniforms) {
  const tile = uniforms.gMossTile?.value
  if (!tile || uniforms.gMossWindow || !uniforms.dPaint0 || !uniforms.gNeedles) return
  let atlas = atlases.get(tile)
  if (!atlas) {
    atlas = pigmentAtlas(uniforms.gNeedles.value.image, tile.image)
    atlases.set(tile,atlas)
    tile.addEventListener('dispose',function release() {
      tile.removeEventListener('dispose',release)
      atlases.delete(tile)
      atlas.map.dispose()
    })
  }
  uniforms.gNeedles = { value: atlas.map }
  uniforms.gNeedleWindow = atlas.window
  uniforms.gMossWindow = atlas.shoots
}

// Four diagonals and one up-sun height used to be read at every pixel.
// Resolve them at the actual deposit texel centres, once per bed and sun.
// The filtered result carries the two slope components, hollow and shade.
// A GL backend skips this secondary relief and keeps the displaced mesh.
export function mossRelief(deposit, box, sun, reach) {
  let cache = caches.get(deposit)
  if (cache) return cache
  const { width, height } = deposit.image
  const map = new StorageTexture(width, height)
  map.name = 'Moss relief'
  const light = uniform(sun)
  const kernel = Fn(() => {
    const pixel = uvec2(instanceIndex.mod(uint(width)), instanceIndex.div(uint(width)))
    const step = vec2(1/width, 1/height)
    const uv = vec2(pixel).add(.5).mul(step)
    const size = vec2(box.z, box.w)
    const field = texture(deposit, vec2(0))
    const sample = at => field.sample(at).level(0).a
    const span = max(vec2(reach).div(size), step)
    const diag = span.mul(vec2(1,-1))
    const a = sample(uv.add(span)), b = sample(uv.sub(span))
    const c = sample(uv.add(diag)), d = sample(uv.sub(diag))
    const h = sample(uv)
    const slope = b.sub(a).add(d.sub(c).mul(vec2(1,-1))).div(span.mul(size).mul(4))
    const hollow = smoothstep(.025,.39,a.add(b).add(c).add(d).mul(.25).sub(h).div(reach))
    const run = reach*1.83
    const blocker = sample(uv.add(light.xz.mul(run).div(size)))
    const shade = smoothstep(0,.56,blocker.sub(h).sub(light.y.mul(run)).div(reach))
    textureStore(map, pixel, vec4(clamp(slope,-1,1).mul(.5).add(.5), hollow, shade)).toWriteOnly()
  })().compute(width*height)
  const state = new WeakMap()
  function update({ renderer }) {
    const previous = state.get(renderer)
    const device = renderer.backend.device
    if (previous?.device === device && previous?.version === deposit.version && previous.sun.equals(sun)) return
    renderer.compute(kernel)
    state.set(renderer, { device, version: deposit.version, sun: new Vector3().copy(sun) })
  }
  function release() {
    deposit.removeEventListener('dispose', release)
    caches.delete(deposit)
    kernel.dispose()
    map.dispose()
  }
  deposit.addEventListener('dispose', release)
  cache = { map, kernel, update }
  caches.set(deposit, cache)
  return cache
}

// The atlas contains two exposed leaf colours and their folded heights.
// Reuse the bed's broad fields to bend the weave without another noise
// sample. Keep gradients in metres across wraps and atlas boundaries.
function leaves(g, uniforms, normal, edge, spot, p, f, grain, pad, vigour, cover, forest, closeDetail) {
  const axis = uniform(uniforms.gMossBed.value).xy
  const across = vec2(axis.y.negate(),axis.x)
  const turn = v => vec2(dot(v,axis),dot(v,across))
  const pitch = forest ? 4.8 : 7.1
  const low = smoothstep(.38,.93,f.r.mul(.65).add(f.g.mul(.35)))
  const tuft = forest ? mix(float(.76).sub(low.mul(.69)), vigour.mul(.34).add(.66), pad) : float(1)
  const form = vec2(tuft,tuft.oneMinus())
  const weave = p.add(spot.rg.mul(.049)).add(edge.gb.mul(.013)).add(grain.rb.mul(.0014))
  const at = turn(weave).mul(pitch).toVar()
  const window = uniforms.gMossWindow && uniform(uniforms.gMossWindow.value)
  const tile = window ? g.gNeedles : texture(uniforms.gMossTile.value, vec2(0))
  const grad = v => turn(v).mul(pitch*1.1).mul(window ? window.zw : 1)
  const dx = grad(g.gDx), dy = grad(g.gDy)
  function read(uv, blur = 1) {
    const coord = window ? window.xy.add(fract(uv).mul(window.zw)) : uv
    return tile.sample(coord).grad(dx.mul(blur),dy.mul(blur))
  }
  const h = float(.34).toVar(), blade = float(.276).toVar()
  const cluster = float(0).toVar(), under = float(0).toVar()
  const exact = vec2(0).toVar()
  const close = closeDetail ? smoothstep(.00045,.00135,g.gFp).oneMinus() : float(0)
  const detail = smoothstep(.003,.009,g.gFp).oneMinus()
  If(cover.greaterThan(0).and(detail.greaterThan(0)), () => {
    if (closeDetail && forest) If(close.greaterThan(0), () => {
      const guide = dot(read(at,4.6).ba,form)
      cluster.assign(guide.sub(.34).mul(close))
      const nv = dot(normal,g.gV)
      const ray = g.gV.xz.sub(normal.xz.mul(nv)).div(max(.48,nv))
      at.addAssign(turn(ray).mul(pitch).mul(mix(.0024,.0032,pad)).mul(guide.sub(.43)).mul(close))
    })
    const leaf = read(at)
    h.assign(dot(leaf.ba,form))
    blade.assign(dot(leaf.rg.mul(vec2(.96,1.13)),form))
    if (closeDetail) If(close.greaterThan(0), () => {
      const x = dot(read(at.add(vec2(.0026,0))).ba,form)
      const y = dot(read(at.add(vec2(0,.0026))).ba,form)
      exact.assign(axis.mul(h.sub(x)).add(across.mul(h.sub(y))))
      if (forest) {
        const nl = max(0,dot(normal,g.gSun))
        const ahead = turn(g.gSun.xz.sub(normal.xz.mul(nl))).mul(pitch*.0017)
        const shadow = dot(read(at.add(ahead)).ba,form).sub(h).sub(nl.mul(mix(.47,.27,pad)))
        under.assign(smoothstep(.03,.31,shadow).mul(close).mul(cover))
      }
    })
  })
  // Below a pixel per fold the filtered centre sample already has both
  // screen derivatives. Invert the projected footprint on the XZ plane.
  const x = dFdx(h), y = dFdy(h)
  const det = g.gDx.x.mul(g.gDy.y).sub(g.gDx.y.mul(g.gDy.x))
  const slope = vec2(y.mul(g.gDx.y).sub(x.mul(g.gDy.y)), x.mul(g.gDy.x).sub(y.mul(g.gDx.x)))
    .mul(sign(det).mul(.0026/pitch).div(max(abs(det),1e-10)))
  const fold = mix(clamp(slope,-.42,.42),exact,close)
  const gap = forest ? smoothstep(float(.13).sub(pad.mul(.11)),float(.62).sub(pad.mul(.23)),h).oneMinus().mul(detail) : float(0)
  const apex = smoothstep(.165,.75,blade).mul(detail)
  let crown = blade.add(.078)
  if (forest) crown = crown.add(pad.mul(h.mul(.18).sub(blade.mul(.06)).add(cluster.mul(.205))))
  crown = mix(.354,crown,detail).mul(gap.mul(float(.56).sub(pad.mul(.15))).oneMinus()).mul(under.mul(.28).oneMinus())
  const pearl = smoothstep(.58,.87,crown).mul(smoothstep(.46,.79,h)).mul(smoothstep(.00062,.0034,g.gFp).oneMinus())
  return { crown, gap, apex, pearl, under, fold: fold.mul(detail).mul(forest ? 1.32 : 1.04) }
}

// These calls run on the existing weather stack. No material pass, extra
// blend layer or independent fallback shader is needed.
export const runnerColours = [[.096,.081,.016],[.061,.079,.014]]

// The same buds, folded tips and older runners also tint exposed bark
// between individual shoots. No second coat of geometry is required.
export function woodlandPigment({ dry, sheltered, vigour, tip, growth, pad,
  amount, exposed, young, apex, grain, fleck, gap }) {
  const old = mix(vec3(.042,.031,.009),vec3(.069,.038,.011),dry)
  const runner = mix(vec3(...runnerColours[0]),vec3(...runnerColours[1]),sheltered)
  const root = mix(vec3(.061,.042,.011),vec3(.034,.061,.013),vigour)
  const mature = mix(vec3(.136,.098,.017),vec3(.081,.137,.014),vigour)
  const bank = mix(root,mature,tip.mul(.39).add(growth.mul(.24)).add(.17))
  const leaf = mix(runner,bank,pad)
  const live = smoothstep(.26,.78,amount).mul(exposed.mul(.34).add(.66))
  const bud = mix(vec3(.205,.139,.034),vec3(.210,.229,.031),young.mul(.26).add(vigour.mul(.74)))
  const fresh = mix(tip.mul(tip),tip.mul(tip.mul(.12).add(.22)).add(apex.mul(.52)),pad)
  return mix(mix(old,leaf,live),bud,fresh.mul(exposed.mul(.42).add(.58)))
    .mul(tip.mul(.96).add(.53).add(grain.sub(.5).mul(.19)).add(fleck.sub(.5).mul(.13)))
    .mul(gap.mul(pad).mul(.17).oneMinus())
}

export function mossFunctions(g, uniforms, builder, sun) {
  const bed = uniforms.gMossBed
  const forest = bed.value.w > .02, detail = bed.quality !== 'low'
  const gpu = builder.renderer.backend.isWebGPUBackend
  const reach = forest ? .035 : .009
  let normal, edge, spot, puddle
  const skin = float(0).toVar(), bead = float(0).toVar()
  return {
    ...(uniforms.dPaint0 && uniforms.gCaps && {
      texture2D: fieldSampler(g,uniforms.gMap.value,uniforms.gWeather.value),
    }),
    mossFrame(n, e, s) { normal = n; edge = e; spot = s },
    mossRunoff(plane,up,deposit,cover,s) {
      // Horizontal paving needs neither of the wall runoff samples.
      // Keep derivatives outside the branch for mixed pixel quads.
      const dx = vec2(0).toVar(), dy = vec2(0).toVar()
      dx.assign(dFdx(plane))
      dy.assign(dFdy(plane))
      const upright = smoothstep(.21,.76,up).oneMinus()
      If(upright.mul(cover).greaterThan(0), () => {
        const fork = vec2(4.2,2.4), run = vec2(1.6,.59)
        const cut = g.gNoise.sample(plane.mul(fork)).grad(dx.mul(fork),dy.mul(fork))
        const vein = g.gNoise.sample(plane.mul(run).add(cut.gb.mul(.12))).grad(dx.mul(run),dy.mul(run))
        const drip = vein.g.mul(.58).add(cut.r.mul(.28)).add(cut.b.mul(.14))
        const film = smoothstep(.48,.65,drip.add(deposit.r.sub(.65).mul(.14)))
        const bare = upright.mul(film.oneMinus())
        s.colour.mulAssign(bare.mul(cover).mul(.28).oneMinus())
        cover.mulAssign(bare.oneMinus())
      })
    },
    mossWall(fleck, plane, weight) {
      // Only steep faces use the side projection. Resolve the gradients
      // before branching so a partly covered pixel quad keeps its mip.
      const uv = plane.mul(13)
      const dx = vec2(0).toVar(), dy = vec2(0).toVar()
      dx.assign(dFdx(uv))
      dy.assign(dFdy(uv))
      If(weight.greaterThan(0), () => {
        fleck.assign(mix(fleck,g.gNoise.sample(uv).grad(dx,dy).rgb,weight))
      })
    },
    mossBedding: () => float(-.0038),
    mossFines(d,l,id,k,v,s) {
      // The seam, its crumbled shoulder and the surviving bevel share
      // a single cut. Both grain bands already belong to the stone.
      If(d.lessThan(g.gFp.mul(.67).add(.024)), () => {
        const damage = k.b.mul(.55).add(v.r.mul(.27)).add(id.z.mul(.18))
        const flake = smoothstep(.46,.79,damage)
        const bite = flake.mul(flake).mul(.014).add(.0043)
        const aa = g.gFp.mul(.67).add(.00055)
        const fines = smoothstep(bite.sub(aa),bite.add(aa),d).oneMinus()
          .mul(bite).div(bite.add(g.gFp.mul(.37)))
        const chip = smoothstep(bite.sub(.0018),bite.add(.001),d)
          .mul(smoothstep(bite.add(.001),bite.add(.005),d).oneMinus()).mul(flake)
        const axis = float(.45).sub(abs(l.x)).lessThan(float(.30).sub(abs(l.y)))
          .select(vec2(sign(l.x),0),vec2(0,sign(l.y)))
        const sand = mix(vec3(.069,.048,.029),vec3(.324,.229,.127),smoothstep(.26,.71,k.g))
        s.colour.assign(mix(s.colour,sand.mul(v.b.mul(.8).add(.62)),fines))
        s.colour.mulAssign(chip.mul(k.r.sub(.71)).add(1))
        s.slope.addAssign(axis.mul(chip.mul(.57)).add(v.gb.sub(.5).mul(fines.mul(.39))))
        s.depth.assign(min(s.depth,fines.mul(-.0058).sub(chip.mul(.002))))
        s.pores.addAssign(fines.mul(.31))
        s.wets.mulAssign(fines.mul(.42).oneMinus())
      })
    },
    mossCoverage(deposit, grain, fleck, s) {
      // Detached leaf tips run into the soil before the crown rises.
      // Break up only the fringe. A zero deposit must never turn green.
      const fringe = grain.g.sub(.5).mul(.21).add(fleck.g.sub(.5).mul(.15))
      const amount = deposit.r.add(fringe.mul(smoothstep(0,.19,deposit.r)))
      let cover = smoothstep(.075,.69,amount)
      if (!forest) {
        const recessed = smoothstep(.0012,.004,s.depth.negate())
        cover = cover.mul(max(recessed,smoothstep(.26,.68,deposit.r)).mul(.8).add(.2))
        s.ao.mulAssign(recessed.mul(cover.oneMinus()).mul(.19).oneMinus())
      }
      return cover
    },
    mossGrowth(p,f,deposit,grain,fleck,cover,s) {
      const crest = smoothstep(bed.value.z,bed.value.w,deposit.a)
      const pad = smoothstep(.11,.87,crest)
      const vigour = smoothstep(.62,.97,deposit.r)
      const sheltered = smoothstep(.24,.86,f.r.mul(.55).add(f.g.mul(.45)))
      const young = smoothstep(.22,.82,f.g.mul(.46).add(deposit.r.mul(.36)).add(crest.mul(.18)))
      const wet = moisture(g.gWet,f.r)
      let slope = vec2(0), hollow = float(0), shade = float(0)
      // Depth pages already supply relief normals and shadowing. With
      // their six textures the ground can use all 16 fragment samplers.
      if (detail && gpu && !uniforms.dPaint0) {
        const cache = mossRelief(uniforms.gDeposit.value,uniforms.gBox.value,uniforms.gSun.value,reach)
        const relief = texture(cache.map,p.sub(g.gBox.xy).div(g.gBox.zw))
        relief.updateBeforeType = NodeUpdateType.RENDER
        relief.updateBefore = cache.update
        const resolved = smoothstep(reach*.49,reach*1.65,g.gFp).oneMinus()
        slope = relief.rg.sub(.5).mul(.72).mul(resolved)
        hollow = relief.b.mul(resolved)
        if (sun) shade = relief.a.mul(resolved)
      }
      const { crown, gap, apex, pearl, under, fold } = detail ?
        leaves(g,uniforms,normal,edge,spot,p,f,grain,pad,vigour,cover,forest,gpu && bed.quality === 'high') :
        { crown: float(.354), gap: float(0), apex: float(0), pearl: float(0), under: float(0), fold: vec2(0) }
      // Only a cast shadow reaches bare ground. A height derivative can
      // cross the last occupied texel, so fade its normal and cavity with
      // the fringe to keep a hard lit edge off the neighbouring stone.
      const surfaceFold = fold.toVar()
      const rooted = smoothstep(0,.4,cover)
      s.lit.mulAssign(shade.mul(.73).oneMinus().mul(under.mul(.78).oneMinus()))
      s.ao.mulAssign(hollow.mul(.49).mul(rooted).oneMinus())
      If(cover.greaterThan(0), () => {
        bead.assign(pearl.mul(young).mul(smoothstep(.3,.82,wet)).mul(cover))
        const exposed = clamp(crest.mul(.62).add(young.mul(.26)).sub(hollow.mul(.34)).add(.17))
        const tip = clamp(crown.mul(young.mul(.56).add(.57)).mul(exposed.mul(.31).add(.86)))
        const dry = sheltered.oneMinus().mul(wet.mul(.64).oneMinus())
        let pigment
        if (forest) {
          pigment = woodlandPigment({ dry, sheltered, vigour, tip, growth:f.g, pad,
            amount:deposit.r, exposed, young, apex, grain:grain.g, fleck:fleck.r, gap })
          s.ao.mulAssign(gap.mul(cover).mul(pad.mul(.15).add(.49)).oneMinus())
        } else {
          const old = mix(vec3(.026,.043,.019),vec3(.059,.035,.012),dry)
          const runner = mix(vec3(.083,.084,.027),vec3(.032,.077,.042),sheltered)
          const crest = mix(vec3(.142,.094,.022),vec3(.068,.116,.024),sheltered)
          const age = smoothstep(.29,.77,spot.g.mul(.34).add(f.g.mul(.36)).add(f.r.mul(.30)))
          const leaf = mix(vec3(.153,.082,.022),mix(runner,crest,pad),age)
          const live = smoothstep(.09,.56,deposit.r).mul(exposed.mul(.32).add(.68))
          pigment = mix(mix(old,leaf,live),leaf.mul(vec3(1.64,1.68,1.13)),tip.mul(tip))
            .mul(tip.mul(.72).add(.89).add(grain.g.sub(.5).mul(.31)).add(fleck.r.sub(.5).mul(.26)))
        }
        const grazing = clamp(g.gV.y).oneMinus(), back = max(0,dot(g.gSun,g.gV).negate())
        if (sun) s.lit.mulAssign(tip.mul(back).mul(back).mul(cover).mul(.69).add(1))
        pigment = pigment.mul(grazing.mul(grazing).mul(.45).mul(young.mul(.68).add(.32)).add(1))
          .mul(wet.mul(.26).mul(tip.mul(.45).oneMinus()).oneMinus())
          .mul(hollow.mul(.38).add(shade.mul(.17)).oneMinus())
        s.colour.assign(mix(s.colour,pigment,cover))
        s.ao.mulAssign(cover.mul(.28).mul(exposed.oneMinus()).oneMinus())
        s.pores.assign(mix(s.pores,.84,cover))
      })
      s.slope.addAssign(slope.add(surfaceFold.mul(bead.mul(.32).add(1))).mul(rooted))
    },
    mossFinish(s,cover,fleck,snow,frost,pool,ice,wet,climate) {
      if (bed.treeFoot) {
        // The needles drink before the hollows fill. Retain the damp
        // pigment across the bank, with a film only in quiet basins.
        const hollow = smoothstep(.44,.8,climate.a.mul(.55).add(spot.g.mul(.32)).add(edge.r.mul(.13)))
        const bare = max(max(snow,frost),max(ice,cover)).oneMinus()
        pool.mulAssign(bare.mul(hollow).mul(smoothstep(.35,.91,g.gWet)))
        wet.mulAssign(mix(1,hollow.mul(.32).add(spot.b.mul(.21)).add(.44),bare))
      }
      if (forest) puddle = pool.toVar()
      skin.assign(cover.mul(max(max(snow,frost),max(pool,ice)).oneMinus()))
      fleck.rg.assign(mix(fleck.rg,vec2(.5),skin.mul(.67)))
      s.rough.assign(mix(mix(s.rough,.83,skin),.225,bead.mul(skin)))
    },
    mossFilm: film => film.mul(skin.oneMinus()),
    mossWetGap(s,n,wet) {
      if (forest) {
        // Drowned hollows keep a narrower highlight. Break up the film
        // elsewhere with the existing soil grain, even between needles.
        const loam = float(.46).add(edge.b.mul(.105)).sub(puddle.mul(.092))
        s.rough.assign(max(s.rough,loam.mul(skin.oneMinus())))
        return
      }
      if (!bed.cobbles) return
      // The water in a recessed cut has its own continuous normal.
      // Leave the dry grit, raised moss and exposed crowns intact.
      const depth = s.depth.negate().div(g.gFrame0.z)
      const gap = smoothstep(.002,.016,depth)
      const water = smoothstep(.13,.7,g.gWet).mul(smoothstep(.35,.68,wet)).mul(skin.oneMinus())
      const calm = water.mul(gap)
      const ripple = spot.rg.sub(.5).mul(.032)
      s.slope.assign(mix(s.slope,ripple,calm.mul(.975)))
      n.assign(normalize(mix(n,vec3(0,1,0),calm.mul(.82))))
      const shoulder = smoothstep(.075,.45,length(s.slope))
      const rough = max(shoulder.mul(.125),gap.mul(.115)).add(.258)
      s.rough.assign(mix(s.rough,max(s.rough,rough),water.mul(smoothstep(.0012,.006,depth))))
    },
    mossHidden: () => skin.greaterThanEqual(.995),
    mossMineral: strength => strength.mul(smoothstep(.01,.995,skin).oneMinus()),
  }
}

// A slowly moving front darkens the lower mat before the exposed tips.
// At zero every stand is dry. Saturation is continuous in the live input.
export function moisture(wet, damp) {
  return smoothstep(.17,.95,wet.add(damp.sub(.57).mul(.47).mul(smoothstep(0,.32,wet))))
}

export function taperShoot(state, matrix, position) {
  const eye = uniform(state.eye.value)
  const ranks = uniform(state.capacity.value).onObjectUpdate(() => state.capacity.value)
  const near = clamp(length(matrix.element(3).xyz.sub(eye.xyz)).mul(eye.w).oneMinus())
  const keep = near.mul(near).mul(near).mul(ranks)
  const rank = attribute('mossRank','vec2').x
  return position.mul(smoothstep(0,keep.mul(.21).add(1),keep.sub(rank)))
}

export function shadeShoot(state, colour, roughness, gpu) {
  const uv = attribute('uv','vec2')
  const wet = uniform(state.wetness.value).onObjectUpdate(() => state.wetness.value)
  const water = moisture(wet,attribute('mossRank','vec2').y)
  const fresh = uv.y
  let light = mix(vec3(.64,.56,.45),vec3(1.43,1.36,1.06),fresh)
  if (state.jointTile) {
    const leaf = texture(state.jointTile,positionLocal.xz.add(positionLocal.y.mul(.54)).mul(7.1))
    light = light.mul(leaf.r.mul(1.29).add(.59))
  }
  if (gpu) {
    const p = positionGeometry.xz
    const fine = smoothstep(.00031,.0014,length(fwidth(p))).oneMinus()
    const pore = fract(fract(dot(p.mul(1540).floor(),vec2(.06711,.00584))).mul(52.982))
    const dew = fresh.mul(uv.x.oneMinus()).mul(smoothstep(.32,.82,water)).mul(smoothstep(.69,.94,pore)).mul(fine)
    roughness.assign(mix(.86,.24,dew))
    light = light.mul(pore.sub(.5).mul(.66).mul(fine).add(1))
  }
  colour.rgb.mulAssign(light.mul(water.mul(float(.38).sub(fresh.mul(.12))).oneMinus()))
  return fresh
}
