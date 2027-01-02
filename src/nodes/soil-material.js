// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Native TSL throughout. Keep the renderer's direct BRDF, image lighting
// and shadow inputs, including on the WebGL backend of WebGPURenderer.
import { DoubleSide, FrontSide, MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn, If, abs, attribute, cameraWorldMatrix, clamp, cross, dFdx, dFdy, diffuseColor, dot, exp, faceDirection,
  float, fract, length, max, min, mix, modelWorldMatrixInverse, normalize, normalView, positionGeometry,
  positionLocal, property, sign, smoothstep, step, texture, transformNormalToView, varying,
  vec2, vec3, vec4
} from 'three/tsl'
import { crackPitch, grainPitch } from '../soil/grain.js'
import { leafRow, span, tissueSide, twigRow, twigSpan } from '../soil/beech.js'
import { contactSpan } from '../soil/contact.js'
import {
  archRange, bladeTransmission, bladeRange, cutBladeRange, cutSpread, cutStandingRange, driftRange, fineRange, flagRange, foldRange,
  headRange, isFine, isStand, pieceRange, standingRange, supportRange, thatchRange, tillerRise, tillerRange, tipRange
} from '../soil/pieces.js'
import { mossLeaf, mossTip, reflectanceScale, reliefScale, surveyFilter } from '../soil/print.js'
import { windows } from '../soil/pages.js'

const rgbScale = 255/reflectanceScale
const decodeSlope = n => n.sub(128/255).mul(255/98)
const at = (p,site) => p.sub(vec2(site.x0,site.z0)).div(vec2(site.dx,site.dz)).add(.5).div(vec2(site.w,site.h))
const distance = (p,focus) => length(vec3(p.x,0,p.y).sub(focus))
const pores = (damp,rain) => mix(damp,1,rain)
const absorbed = (water,k) => exp(water.mul(-3.1)).oneMinus().mul(k).oneMinus()

function disappear(range,d,extent) {
  const end = min(range[1],extent)
  return smoothstep(end.mul(range[0]/range[1]),end,d)
}

// Triangular lattice with independent phase at each shared vertex.
// Sharpen the barycentric weights and compensate only the zero-mean
// deviations. Gradients are taken before adding the random origins.
function stochastic(map,uv,dx,dy,preserve) {
  const p = vec2(uv.x.sub(uv.y.mul(.57735027)),uv.y.mul(1.15470054)).mul(1.46)
  const f = fract(p)
  const top = step(1,f.x.add(f.y))
  const id = p.floor().add(top), dir = float(1).sub(top.mul(2))
  const q = mix(f,f.oneMinus(),top)
  const w = vec3(float(1).sub(q.x).sub(q.y),q)
  const w2 = w.mul(w), sharp = w2.mul(w2)
  const weights = sharp.div(dot(sharp,vec3(1)))
  const read = cell => {
    const hash = fract(vec3(cell.xyx).mul(vec3(.1031,.103,.0973)))
    const v = hash.add(dot(hash,hash.yzx.add(33.33)))
    const offset = fract(v.xx.add(v.yz).mul(v.zy))
    return texture(map,uv.add(offset)).grad(dx,dy)
  }
  const a = read(id), b = read(id.add(vec2(dir,0))), c = read(id.add(vec2(0,dir)))
  const blend = a.mul(weights.x).add(b.mul(weights.y)).add(c.mul(weights.z))
  if (!preserve) return blend
  return blend.sub(.5).mul(dot(weights,weights).inverseSqrt()).add(.5)
}

// Mikkelsen's surface gradient. A grazing or collapsed triangle cannot
// turn a fraction of a millimetre of relief into an unbounded normal.
function relief(position,n,h) {
  const u = dFdx(position), v = dFdy(position)
  const a = cross(v,n), b = cross(n,u), det = dot(u,a)
  const slope = a.mul(dFdx(h)).add(b.mul(dFdy(h))).mul(sign(det)).div(max(abs(det),1e-10))
  return normalize(n.sub(clamp(slope,-.73,.73)))
}

// Compare the fragment with the fitted pile and three up-sun heights.
// This also catches leaf-on-leaf occlusion without a shadow-map pass.
function nearby(state,light,sun) {
  if (!state.contact) return float(1)
  const p = positionLocal
  // In a dense pile the triangle cap can move the print into the
  // contact radius. Do not shadow that print with the buried geometry.
  const weight = disappear([.77,1.15],distance(p.xz,state.focus),state.extent).oneMinus()
  const result = float(1).toVar()
  const read = q => texture(state.contact,q.div(contactSpan)).level(0).r.add(state.offset)
  const active = weight.greaterThan(0)
  If(light ? active.and(sun.greaterThan(0)) : active,()=>{
    if (light) {
      const direction = modelWorldMatrixInverse.mul(cameraWorldMatrix.mul(vec4(light,0))).xyz
      const run = direction.xz.div(max(.31,direction.y))
      const hit = t => read(p.xz.add(run.mul(t))).sub(p.y).sub(t)
      const occluder = max(hit(.0033),max(hit(.010),hit(.022)))
      result.assign(smoothstep(.0007,.0053,occluder).mul(.81).mul(weight).oneMinus())
    } else {
      const above = read(p.xz).sub(p.y)
      result.assign(smoothstep(.0012,.011,above).mul(.52).mul(weight).oneMinus())
    }
  })
  return result
}

// Use a single shared evaluation of the surface for all four PBR channels.
// Direct sunlight passes through the gaps. Hemisphere and environment
// lighting still reach the ground between them.
function material(state,name,position,shade,{side=FrontSide,transmission,meadow=false}={}) {
  const m = new MeshStandardNodeMaterial({side})
  m.name = name
  m.positionNode = position
  const normal = property('vec3','soilNormal'), rough = property('float','soilRough')
  const contact = property('float','soilContact'), sun = property('float','soilSun')
  const scatter = meadow && property('float','soilScatter')
  m.colorNode = Fn(()=>{
    const s = shade()
    normal.assign(transformNormalToView(s.normal))
    rough.assign(s.rough)
    contact.assign(s.ao.mul(nearby(state)))
    sun.assign(s.sun)
    if (scatter) scatter.assign(s.scatter)
    return s.rgb
  })()
  m.normalNode = normal
  m.roughnessNode = rough
  m.aoNode = contact
  const model = m.setupLightingModel
  m.setupLightingModel = function(builder) {
    const response = model.call(this,builder), direct = response.direct
    response.direct = function(ctx,b) {
      if (!ctx.lightNode?.light?.isDirectionalLight) return direct.call(this,ctx,b)
      const lightColor = ctx.lightColor.mul(sun).mul(nearby(state,ctx.lightDirection,sun))
      direct.call(this,{ ...ctx,lightColor },b)
      if (scatter) {
        ctx.reflectedLight.directDiffuse.addAssign(lightColor.mul(diffuseColor.rgb)
          .mul(vec3(.46,.51,.29)).mul(scatter))
      }
      if (transmission) {
        const back = max(0,dot(ctx.lightDirection,normalView).negate())
        ctx.reflectedLight.directDiffuse.addAssign(lightColor.mul(diffuseColor.rgb)
          .mul(vec3(...transmission)).mul(back))
      }
    }
    return response
  }
  return m
}

function print(p,d,fp,maps,projected) {
  const ink = vec4(0).toVar(), shape = vec4(128/255,128/255,0,0).toVar()
  if (!maps.length) return {ink,shape,distant:float(1)}
  const a = windows[0], b = windows[1]
  const weight = max(smoothstep(a.start,a.end,d),smoothstep(.88,2.1,fp.mul(a.density)))
  const distant = max(smoothstep(b.start,b.end,d),smoothstep(1.13,3,fp.mul(b.density)))
  function sample(page) {
    const dims = vec2(page.nx,page.nz)
    const cell = p.div(page.cell), id = cell.floor()
    const slot = id.sub(id.div(dims).floor().mul(dims))
    const layer = slot.x.add(slot.y.mul(page.nx)).toVar()
    const uv = fract(cell).mul(page.step).add(1).div(page.step+2).toVar()
    const read = map => texture(map,uv).depth(layer).level(0)
    return [read(page.color),read(page.shape)]
  }
  If(distant.lessThan(1),()=>{
    If(weight.lessThan(1),()=>{
      const [color,form] = sample(maps[0])
      If(projected.greaterThan(0),()=>{ ink.assign(color) })
      shape.assign(form)
    })
    If(weight.greaterThan(0),()=>{
      const [color,form] = sample(maps[1])
      If(projected.greaterThan(0),()=>{ ink.assign(mix(ink,color,weight)) })
      shape.assign(mix(shape,form,weight))
    })
  })
  return { ink,shape,distant }
}

export function terrainMaterial(site,maps,state) {
  const { focus,rain,extent } = state
  const filter = surveyFilter(site)
  const mown = !site.wood && !site.long
  const parent = attribute('soilParent','vec4'), fine = attribute('soilSlope','vec2')
  const range = distance(positionGeometry.xz,focus)
  const morph = smoothstep(.78,1,range.mul(parent.y))
  const shape = varying(mix(fine,parent.zw,morph))
  let y = mix(positionGeometry.y,parent.x,morph)
  let crownSlope, lay
  if (!site.wood) {
    // Lift the terrain as the last individual tips hand over to the
    // survey. Let the actual scene lights pick out the sides of a stand.
    const top = attribute('soilCanopy','vec4')
    const blend = attribute('soilCanopyParent',mown ? 'vec4' : 'vec2')
    if (mown) lay = varying(mix(blend.z,blend.w,morph))
    const lift = smoothstep(5.5,14,range)
    y = y.add(mix(top.x,top.y,morph).mul(lift))
    crownSlope = varying(mix(top.zw,blend.xy,morph).mul(lift))
  }
  const vertex = vec3(positionGeometry.x,y,positionGeometry.z)
  return material(state,'GroundsJS '+(site.wood ? 'beech floor' : 'meadow soil'),vertex,()=>{
    const p = positionGeometry.xz, uv = at(p,maps.layout)
    const dx = dFdx(p).toVar(), dy = dFdy(p).toVar()
    const fp = max(length(dx),length(dy))
    const d = distance(p,focus)
    const projected = disappear(site.wood ? pieceRange : thatchRange,d,extent).toVar()
    const { ink,shape:mat,distant } = print(p,d,fp,maps.pages,projected)
    // Beyond the handoff a pixel spans several narrow blades. Integrate
    // the canopy over a wider footprint than the litter itself. The same
    // mip reads cover both ranges, including oblique views.
    const aerial = max(smoothstep(5.5,14,d),smoothstep(.009,.032,fp)).mul(distant).toVar()
    const scale = vec2(site.dx*maps.layout.w,site.dz*maps.layout.h)
    const skyWidth = mix(1,filter.sky,aerial).div(scale)
    const light = texture(maps.climate,uv).grad(dx.mul(skyWidth),dy.mul(skyWidth))
    // Separate the broad illumination from the pigment of individual
    // leaves and blades. Author-supplied shade always takes priority.
    const attenuation = vec4(site.canopy ? .74 : 0,site.wood ? .72 : .94,0,.67)
    const climate = mix(light,state.meanClimate,attenuation.mul(aerial)).toVar()
    const base = vec4(0).toVar(), far = vec4(0).toVar()
    const stand = !site.wood && float(0).toVar()
    if (maps.base) If(distant.lessThan(1),()=>{
      base.assign(texture(maps.base,uv).grad(dx.div(scale),dy.div(scale)))
    })
    If(distant.greaterThan(0),()=>{
      const span = vec2(site.dx*(site.w-1),site.dz*(site.h-1))
      const q = p.sub(vec2(site.x0,site.z0)).div(span)
      const area = mix(1,filter.fine,aerial).div(span)
      const fitted = ()=>{
        far.assign(texture(maps.far,q).grad(dx.mul(area),dy.mul(area)))
        // The second tap measures local colour. Keep the resolved
        // residual, limiting the gain at a dark cut edge or insect hole.
        If(aerial.greaterThan(0),()=>{
          const local = texture(maps.bands,q).grad(dx.div(span),dy.div(span))
          if (stand) stand.assign(local.g.sub(local.r).mul(rgbScale))
          const resolved = far.rgb.add(far.rgb.sub(local.rgb).mul(filter.detail))
          const pigment = max(far.rgb.mul(.45),resolved).mul(local.a.mul(255/128))
          far.assign(vec4(mix(far.rgb,pigment,aerial),far.a))
        })
      }
      if (!maps.far) {
        far.assign(texture(maps.drifts,q).grad(dx.mul(area),dy.mul(area)))
      } else if (maps.drifts) {
        const high = smoothstep(...driftRange,d)
        If(high.lessThan(1),fitted)
        If(high.greaterThan(0),()=>{
          const canopy = texture(maps.drifts,q).grad(dx.mul(area),dy.mul(area))
          far.assign(mix(far,canopy,high))
        })
      } else fitted()
    })
    const water = pores(climate.g,rain)
    const film = smoothstep(.46,.96,water)
    const fade = smoothstep(.0008,.0048,fp).oneMinus()
    const grain = vec4(.5).toVar()
    if (maps.grain) If(fade.greaterThan(0).and(distant.lessThan(1)),()=>{
      grain.assign(stochastic(maps.grain,p.div(grainPitch),dx.div(grainPitch),dy.div(grainPitch),true))
    })
    const speck = grain.r.sub(.5).mul(fade)
    const edge = grain.a.sub(.5).mul(fade)
    const sprig = vec2(.37,.45).toVar()
    if (maps.moss) If(climate.b.greaterThan(.012).and(fp.lessThan(.009)).and(distant.lessThan(1)),()=>{
      const weave = p.add(vec2(climate.g,base.g.mul(2.6)).mul(.047)).add(grain.gb.mul(.0011))
      const leaf = texture(maps.moss,weave.mul(4.8)).grad(dx.mul(5.1),dy.mul(5.1))
      sprig.assign(mix(leaf.ga,leaf.rb,smoothstep(.22,.91,climate.b)))
    })
    // At a fringe, expose the actual soil between distinct folded shoots.
    // Vary the edge with both grain and shoot height, then recover the
    // fractional optical coverage as the footprint grows.
    const fringe = climate.b.mul(climate.b.oneMinus()).mul(4).mul(fade)
    const density = climate.b.add(speck.mul(1.74)).add(edge.mul(.63))
      .add(sprig.y.sub(.45).mul(.69)).add(sprig.x.sub(.37).mul(.41))
    const moss = mix(climate.b,smoothstep(.32,.68,density),fringe)
    const tone = site.drought ? float(.5) : base.a
    const green = vec3(...mossLeaf).mul(tone.mul(.96).add(.38))
      .add(vec3(...mossTip).mul(smoothstep(.47,.84,tone)))
    const detail = smoothstep(.0012,.009,fp).oneMinus().mul(moss)
    const cut = vec4(128/255,128/255,128/255,0).toVar()
    if (maps.cracks) {
      const sun = smoothstep(.51,.91,climate.r)
      const brittle = sun.mul(smoothstep(.20,.49,water).oneMinus())
        .mul(smoothstep(.03,.38,moss).oneMinus()).mul(base.a.oneMinus())
        .mul(smoothstep(.002,.007,fp).oneMinus())
      If(brittle.greaterThan(0),()=>{
        const network = stochastic(maps.cracks,p.div(crackPitch),dx.div(crackPitch),dy.div(crackPitch),false)
        cut.assign(mix(cut,network,brittle))
      })
    }
    const body = mix(base.rgb.mul(rgbScale),green,moss)
      .mul(clamp(speck.mul(1.46).add(1),.31,1.88))
      .mul(vec3(1).add(vec3(.24,.09,-.18).mul(edge)))
      .mul(sprig.x.sub(.37).mul(detail).mul(1.52).add(1))
      .mul(cut.r.mul(255/128))
    // At the handoff the middle print spans several pixels per texel.
    // Recover a crisp edge there, then restore the box average before
    // minification. Keep the RGB premultiplied throughout the transition.
    const sharpen = smoothstep(.0022,.0061,fp).oneMinus().mul(mown ? .32 : .68)
    const outline = mix(ink.a,smoothstep(.22,.78,ink.a),sharpen)
    const cover = outline.mul(projected)
    // Grass tips already intercept the near sun in the contact field.
    // Count their printed shadow progressively as the crowns recede.
    const contact = site.wood ? mat.b : mat.b.mul(projected.mul(.46).add(.54))
    const under = contact.mul(cover.oneMinus()).mul(distant.oneMinus())
    const paper = ink.rgb.mul(rgbScale).mul(cover.div(max(.005,ink.a)))
    const bed = body.mul(cover.oneMinus()).add(paper)
    // Restore bilinear contrast only while a projected shape is still
    // resolved. Sharpening a minified footprint produces sparkles.
    const raw = far.rgb.mul(rgbScale)
    const filtered = max(vec3(.001),mix(raw.mul(state.gain).add(state.bias),raw,aerial))
    const pigment = mix(bed,filtered,distant)
    const flat = film.mul(.31).oneMinus()
    const earth = decodeSlope(grain.gb).mul(fade).mul(.61).add(decodeSlope(cut.gb).mul(.95))
    const bump = earth.mul(cover.oneMinus()).add(decodeSlope(mat.rg).mul(projected))
    const slope = shape.mul(mix(1,.38,aerial)).add(bump.mul(distant.oneMinus()).mul(flat))
    const resolved = crownSlope ? slope.add(crownSlope) : slope
    const n = normalize(vec3(resolved.x,1,resolved.y))
    // Keep the shadows of millimetre steps even when the colour has
    // converged. The height term shares the moss gradient evaluation.
    const folded = mat.a.mul(reliefScale*.29).mul(projected)
    const residual = far.a.mul(site.wood ? .009 : .012).add(far.g.mul(.032)).add(moss.mul(.012))
    const rise = mix(folded,residual,distant).mul(smoothstep(.018,.075,fp).oneMinus())
      .mul(mix(1,.08,aerial))
    const normal = relief(positionLocal,n,sprig.y.mul(.0021).mul(detail).add(rise))
    const litter = mix(cover,far.a,distant)
    // Green crowns take up less pore water than the dead fibre beneath.
    // Wetness and sheen follow the stand at altitude. Otherwise a single
    // straw crossing a green blade can flip both responses in one pixel.
    const greenCover = site.wood ? null : smoothstep(-.012,.045,
      mix(pigment.g.sub(pigment.r),stand,aerial.mul(.73))).mul(litter)
    const uptake = site.wood ? mix(.51,.37,litter) : mix(mix(.51,.48,litter),.22,greenCover)
    const wet = absorbed(water,uptake)
    const blocked = climate.a.mul(mix(.24,1,site.wood ? distant : projected))
    // Grass casts into the gaps. A crown facing the sky receives direct
    // light even when the ground beneath it is fully covered.
    const shade = site.wood ? litter : smoothstep(.09,.85,litter).oneMinus().mul(projected)
    // On a short lawn the rim casting contact shade and the folded
    // grass in the projection are the same obstruction. Count it once.
    const diffuseLoss = mown ? max(under.mul(.42),shade.mul(.23)) :
      under.mul(.42).add(shade.mul(site.wood ? .16 : .23))
    const ao = diffuseLoss.add(cut.a.mul(.37)).oneMinus().mul(blocked.oneMinus())
    const rough = clamp(float(.91).sub(litter.mul(.14)).sub(water.mul(.13)).sub(film.mul(.34))
      .add(speck.mul(.115)).add(cut.a.mul(.12)).add(fp.mul(8).min(.14)),.32,1)
    const sun = mown ? climate.r.mul(max(under.mul(.66),shade.mul(.39)).oneMinus()).mul(cut.a.mul(.69).oneMinus()) :
      climate.r.mul(under.mul(.66).oneMinus()).mul(cut.a.mul(.69).oneMinus())
        .mul(shade.mul(site.wood ? .18 : .39).oneMinus())
    // Account for the tall, overlapping blades above the horizontal
    // projection of the uncut meadow. Leave bare patches untouched.
    const rgb = filter.transmission ? pigment.mul(wet).mul(mix(vec3(1),vec3(...filter.transmission),
      aerial.mul(smoothstep(.15,.64,litter)))) : pigment.mul(wet)
    // The projected shapes lose the shadows between individual leaves.
    // Estimate exposure from pigment relative to the bed. The matted
    // summer layer casts earlier than the loose autumn leaves. Tall grass
    // admits less light to the soil than short stubble. Fit to lit samples,
    // leaving the dry reflectance maps and the autumn eye patch intact.
    const y = dot(pigment,vec3(.2126,.7152,.0722))
    const threshold = state.meanY.mul(site.long ? 1.4 : 1.2)
    const visibility = site.autumn ? distant.mul(.32) : site.wood ? projected.mul(.5) :
      projected.mul(mix(.33,.66,distant))
    // Below the pixel scale, use average occlusion. A sub-pixel seam
    // cannot cast a full-strength black shadow into a resolved patch.
    const exposed = clamp(threshold.div(max(.018,y)).oneMinus(),-1,.70)
    // Match the footprint-averaged eye image. Overlapping summer
    // sheets hide more sky than a standing sward at the same coverage.
    const occlusion = site.wood ? (site.autumn ? .23 : .34) : .12
    const response = mix(exposed,-occlusion,aerial.mul(.73)).mul(visibility)
    const shadeFactor = min(response,0).mul(mown ? litter : 1).add(1)
    const surface = {rgb,normal,rough,ao:ao.mul(shadeFactor),sun:sun.mul(shadeFactor)}
    if (!site.wood) {
      // Only a directional source scatters light from the exposed fibres.
      const blade = max(.39,float(.66).sub(water.mul(.11)).sub(film.mul(.31)))
      surface.rough = mix(rough,blade,greenCover)
      // Soil moisture alone doesn't form a specular film on dry
      // blades. Rain can still wet the blade and the soil together.
      const dry = projected.mul(rain.oneMinus())
      surface.rough = mix(surface.rough,max(.83,surface.rough),dry)
      if (mown) {
        const stripe = projected.mul(aerial.oneMinus()).mul(litter).mul(lay)
        surface.rgb = rgb.mul(stripe.mul(.135).add(1))
      }
      surface.scatter = max(0,response)
    }
    return surface
  },{meadow:!site.wood})
}

export function pieceMaterial(kind,close,site,maps,state) {
  const leaf = kind==='beech', twig = kind==='twig'
  const grass = kind==='grass', fibre = kind==='stalk' || kind==='thatch'
  const turf = kind==='turf', herb = kind==='herb', clover = kind==='clover'
  const middle = isStand(kind)
  const live = middle || grass || turf || herb || clover || kind==='seedling'
  const moss = kind==='moss' || kind==='cushion'
  const small = isFine(kind)
  const axis = attribute('soil_axis','vec4')
  const life = attribute('soil_life','vec4'), tint = attribute('soil_pigment','vec4')
  const d = distance(axis.zw,state.focus)
  const seat = mix(attribute('soil_seat','vec4'),attribute('soil_support','vec4'),smoothstep(...supportRange,d))
  // Stagger the burial of neighbouring pieces without changing their sites.
  const reach = state.extent.mul(life.y.mul(.10).add(.90))
  const range = small ? fineRange : site.wood ? pieceRange : middle ? headRange : thatchRange
  const full = site.long ? bladeRange : cutBladeRange
  const stand = site.long ? standingRange : cutStandingRange
  const lower = grass && (site.long ? disappear(full,d,reach) :
    smoothstep(min(full[0],reach.mul(.86)),min(reach,life.y.mul(cutSpread).add(full[1]-cutSpread)),d))
  const upper = attribute('soil_upright','float')
  let fade = grass ? mix(lower,disappear(stand,d,reach),upper) :
    kind==='tillers' ? mix(disappear(tillerRange,d,reach),disappear(flagRange,d,reach),upper) :
    disappear(range,d,reach)
  if (middle) fade = max(smoothstep(...tillerRise,d).oneMinus(),fade)
  const tips = grass && !site.long && !close
  const morph = smoothstep(...(tips ? tipRange : grass && site.long ? archRange : foldRange),d)
  const target = attribute('foldShade','vec4')
  const local = close || tips ? mix(positionGeometry,attribute('fold','vec3'),morph) : positionGeometry
  const along = axis.xy, across = vec2(along.y.negate(),along.x)
  const xz = along.mul(local.x).add(across.mul(local.z).mul(tint.a))
  const scale = smoothstep(grass || middle ? .58 : .89,1,fade).oneMinus()
  const v = axis.zw.add(xz.mul(scale))
  const h = dot(local,seat.xyz).add(seat.w)
  const y = mix(h,life.z.sub(.042),grass || middle ? fade : smoothstep(.65,1,fade))
  const vertex = vec3(v.x,y,v.y)
  const dryBlade = (grass && !close || middle) && varying(smoothstep(.94,1.52,d))
  const original = attribute('normal','vec3'), light = attribute('color','vec3')
  const n = close || tips ? mix(original,target.xyz,morph) : original
  const shade = grass ? vec3(light.r) : light
  const value = close || tips ? varying(mix(shade,vec3(target.w),morph)) : shade
  const ny = n.y.div(seat.y)
  const x = n.x.sub(ny.mul(seat.x)), z = n.z.sub(ny.mul(seat.z)).div(tint.a)
  const dir = along.mul(x).add(across.mul(z))
  const bent = varying(normalize(vec3(dir.x,ny.mul(dot(along,along)),dir.y)))
  const side = close && !grass ? FrontSide : DoubleSide
  return material(state,'GroundsJS '+kind+(close ? ' folded' : ''),vertex,()=>{
    const p = positionLocal, field = texture(maps.climate,at(p.xz,maps.layout))
    const water = pores(field.g,state.rain), film = smoothstep(.41,.94,water)
    const normal = side===DoubleSide ? normalize(bent).mul(faceDirection) : normalize(bent)
    const pigment = tint.rgb.mul(value)
    const dry = leaf ? .89 : clover ? .96 : herb ? .86 : turf ? .81 : live ? .68 : moss ? .92 : .86
    const amount = leaf ? .37 : live ? .22 : small ? .43 : .48
    const wet = absorbed(water,amount)
    let color, height, grain
    if (leaf || twig) {
      const uv = attribute('uv','vec2')
      const row = twig ? uv.y.mul(twigSpan).add(twigRow+.5) : uv.y.sub(.5).mul(span).add(leafRow+.5)
      const t = texture(maps.tissue,vec2(uv.x.mul(span).add(8.5),row).div(tissueSide))
      const shift = vec2(life.y,life.y.mul(7.43))
      const decay = leaf ? texture(maps.decay,varying(uv.mul(life.y.mul(.28).add(.68)).add(shift))) : t
      const mottling = smoothstep(.88,.96,life.y).mul(.67).add(.19)
      const stain = leaf ? t.b.add(decay.b.add(decay.a.mul(.47)).mul(mottling)).min(1) : t.b
      const spot = smoothstep(.36,.78,stain.add(life.x.mul(.18)))
      // Linear weighting preserves thin veins when the mip filter makes
      // them narrower than a pixel. An opacity threshold breaks them up.
      const vein = leaf ? t.a : smoothstep(.28,.91,t.a)
      const age = life.x.mul(.15).oneMinus()
      grain = leaf ? mix(t.r,decay.r,.38) : t.r
      const light = grain.mul(1.34).add(.37).add(vein.mul(.49))
      color = pigment.mul(light).mul(age).mul(float(1.08).sub(stain.mul(.66)))
        .mul(mix(vec3(1),vec3(.69,.53,.42),spot.mul(vein.oneMinus())))
      height = leaf ? t.g.mul(.00052).add(decay.g.mul(.00012)) : t.g.mul(.00048)
    } else if (live || fibre) {
      const coords = attribute('uv','vec2')
      // Grain follows the sheath right through a bend. Pick a different
      // part of the unrolled blade for each piece of old straw.
      const uv = fibre ? coords.mul(vec2(.66,.74)).add(life.y.mul(vec2(.31,.25))) :
        tips ? vec2(coords.x,mix(coords.y,coords.y.sub(.5).mul(coords.x).add(.5),morph)) :
        grass && site.long && close ? mix(coords,light.gb,morph) : coords
      const row = grass || middle || turf || fibre || herb ? uv.y.mul(88).add(4.5) : uv.y.mul(150).add(101.5)
      const t = texture(maps.cover,varying(vec2(uv.x.mul(249).add(3.5),row).div(256)))
      grain = t.r
      // Centre the combined fibre, dry edge and ridge gain around one.
      color = fibre ? pigment.mul(grain.sub(.54).mul(1.66).add(1).add(t.b.mul(.26)).sub(t.a.mul(.16))) :
        pigment.mul(grain.sub(.5).mul(1.28).add(1).add(t.a.mul(grass || middle ? .21 : .39)))
      if (grass || middle) {
        const base = smoothstep(.02,.37,uv.x).oneMinus()
        const dry = t.b.mul(life.y.mul(.57).add(.43))
        color = color.mul(mix(vec3(1),vec3(1.46,.75,.93),base))
          .add(dry.mul(vec3(.066,.037,.008)))
        if (!site.long) {
          // One strand can be green while its neighbour has dried to
          // straw. The two values are constant along each blade.
          const age = fract(light.g.add(life.y.mul(.57)))
          const split = float(.986).sub(light.b.mul(.107))
          const end = uv.x.add(t.g.sub(.5).mul(.051)).add(t.b.sub(.55).mul(.026))
          const rim = smoothstep(split,1,end)
          const straw = mix(vec3(.151,.107,.041),vec3(.385,.342,.166),smoothstep(.10,.36,age))
          const fibre = straw.mul(value).mul(grain.mul(.84).add(.53))
          const sheen = rim.mul(age.mul(.34).add(.58))
          color = mix(color,fibre,tips ? sheen.mul(dryBlade.mul(.37).oneMinus()) : sheen)
          if (tips) color = color.mul(dryBlade.mul(life.w).mul(.144).add(1))
        }
      } else if (clover) color = color.add(t.b.mul(vec3(.062,.074,.029)))
      height = t.g.mul(grass || middle ? .000093 : fibre ? .00014 : .00017)
    } else if (moss) {
      const coord = p.xz.add(p.y.mul(vec2(.43,-.27))).mul(4.8).add(life.y)
      const tip = texture(maps.moss,coord)
      grain = tip.r
      color = pigment.mul(grain.sub(.37).mul(1.43).add(1))
      height = tip.b.mul(kind==='moss' ? .00024 : .0018)
    } else {
      const coord = p.xz.add(p.y.mul(vec2(.63,-.48))).mul(8).add(life.y)
      const grit = texture(maps.grain,coord)
      grain = grit.r
      color = pigment.mul(grain.sub(.5).mul(1.38).add(1))
      height = grain.mul(.00038)
    }
    const open = moss ? smoothstep(-.007,.003,p.y.sub(life.z)) : smoothstep(-.002,.018,p.y.sub(life.z))
    const rough = clamp(float(dry).sub(water.mul(.11)).sub(film.mul(leaf ? .33 : clover ? .095 : .31))
      .add(grain.sub(.5).mul(.18)),.29,1)
    const ao = site.wood ? open.mul(.31).add(.68) : open.mul(.18).add(.81)
    const direct = site.wood ? open.mul(.38).add(.62) : open.mul(.23).add(.77)
    const finish = dryBlade ? mix(rough,max(.81,rough),dryBlade.mul(state.rain.oneMinus())) : rough
    return { rgb:color.mul(wet), normal:relief(p,normal,height), rough:finish, ao, sun:field.r.mul(direct) }
  },{ side,transmission:leaf ? [.064,.046,.023] : clover ? [.049,.070,.013] :
    site.long && (grass || kind==='tillers') ? bladeTransmission : live ? [.044,.096,.018] : null })
}
