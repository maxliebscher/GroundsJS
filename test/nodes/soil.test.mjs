// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Check close bends, distant tips, stand formation and mower passes.
// Offline checks for the two opt-in grounds. No canvas or device.
import assert from 'node:assert/strict'
import test from 'node:test'
import { canopyLight, crackExposure, poreWater, soilSite } from '../../src/soil/site.js'
import { woodlandCover } from '../../src/soil/woodland.js'
import { soilMesh, soilView } from '../../src/soil/terrain.js'
import { Color, DataUtils, Group, MeshBasicMaterial, PerspectiveCamera, Ray, Vector3 } from 'three'
import { soilForms } from '../../src/soil/forms.js'
import { bladeWidth, leafRow, soilTissue, span, tissueSide } from '../../src/soil/beech.js'
import { deposits, placeTile } from '../../src/soil/scatter.js'
import { raster } from '../../src/litter/support.js'
import { smooth } from '../../src/surfaces/base.js'
import { limitPeaks, press, printForms, reflectanceScale, restoreDetail, skyLoss, survey, surveyFilter, underlay } from '../../src/soil/print.js'
import { soilPages, windows } from '../../src/soil/pages.js'
import { aggregateMap, coverMap, decayMap, fractureMap } from '../../src/soil/grain.js'
import { cutBladeRange, cutStandingRange, soilPieces } from '../../src/soil/pieces.js'
import { contactField, contactSpan } from '../../src/soil/contact.js'
import { createBeechFloor, createMeadowSoil } from 'groundsjs/nodes'
import { build } from './build.mjs'
import { photoColour, photoExposure, soilStudy, soilFrames, soilTimer } from '../../examples/soil-scene.js'

// World texel to the matching guarded array layer. Use a separate CPU
// implementation of the shader lookup to check the negative quadrants.
function texel(page,x,z) {
  const {step:s,nx,nz} = page
  const u = (x%(nx*s)+nx*s)%(nx*s), v = (z%(nz*s)+nz*s)%(nz*s)
  const layer = Math.floor(u/s)+nx*Math.floor(v/s)
  return ((layer*(s+2)+v%s+1)*(s+2)+u%s+1)*4
}

test('soil uses the same coordinates on a crop, including translated support and boundary samples', () => {
  const options = { centre:[-.25,1.5], seed:61, height:(x,z)=>.16*x-.31*z }
  const a = soilSite('beech',{ ...options, size:[3,3] })
  const b = soilSite('beech',{ ...options, size:[2,2] })
  const c = soilSite('beech',{ ...options, size:[2,2], seed:62 })
  let different = 0
  for (let j=0; j<32; j++) for (let i=0; i<32; i++) {
    const x = -.96+.045*i, z = .8+.045*j
    assert.ok(Math.abs(a.read(x,z)-b.read(x,z)) < 1e-6)
    if (Math.abs(b.read(x,z)-c.read(x,z))>.006) different++
  }
  assert.ok(different>700)
  assert.ok(a.read(a.x1,a.z1)===a.heights.at(-1))
  assert.ok(!a.inside(a.x1+.1,a.z1))
})

test('the sheath has continuous lengthwise fibres and neutral average gain', () => {
  for (const seed of [41,7,82,116]) {
    const map = coverMap(seed), {data,width} = map.image
    let along = 0, across = 0, sum = 0, n = 0
    for (let j=6; j<90; j++) for (let i=8; i<249; i++) {
      const k = 4*(i+j*width)
      along+=Math.abs(data[k]-data[k-4])
      across+=Math.abs(data[k]-data[k-4*width])
    }
    for (let j=0; j<20; j++) for (let y=0; y<=30; y++) for (let x=0; x<=50; x++) {
      const u = Math.round(3+249*(.66*x/50+.31*j/20))
      const v = Math.round(4+88*(.74*y/30+.25*j/20))
      const k = 4*(v*width+u)
      sum+=1+1.66*(data[k]/255-.54)+(.26*data[k+2]-.16*data[k+3])/255
      n++
    }
    assert.ok(across>5*along && along>0 && Math.abs(sum/n-1)<.04)
    map.dispose()
  }
})

test('frame edges retain visible leaf rims and grass tips whose centres are outside', () => {
  for (const kind of ['beech','meadow']) {
    const site = soilSite(kind,{ size:[.5,.5],season:'summer',cut:'long' })
    const group = new Group(), mat = new MeshBasicMaterial(), forms = soilForms(site)
    const pieces = soilPieces(group,site,forms,deposits(site,forms),()=>mat)
    const view = soilView(group), camera = new PerspectiveCamera(32,1.77,.013,70)
    const focus = new Vector3(0,.15,.035)
    camera.position.set(0,site.read(0,.035)+.3,.035)
    camera.lookAt(.086,site.read(.086,-.14),-.14)
    camera.updateMatrixWorld()
    view.update(camera)
    // The entire crop is inside the first fold distance. Compare a
    // vertex projection of every fitted instance with the culled set.
    assert.ok(pieces.update(focus,null,5000)>.7)
    const required = new Set(), point = new Vector3()
    const id = (m,a,i)=>m.id+'/'+a.getZ(i)+'/'+a.getW(i)
    let before = 0, after = 0, crossing = 0
    for (const m of group.children) {
      const {geometry:g} = m
      const {position:p,soil_axis:a,soil_seat:s,soil_pigment:t} = g.attributes
      before+=g.instanceCount
      for (let i=0; i<g.instanceCount; i++) {
        const centre = view.frustum.containsPoint(point.set(a.getZ(i),s.getW(i),a.getW(i)))
        for (let k=0; k<p.count; k++) {
          const u = p.getX(k), v = p.getZ(k), across = v*t.getW(i)
          point.set(a.getZ(i)+a.getX(i)*u-a.getY(i)*across,
            s.getW(i)+s.getX(i)*u+s.getY(i)*p.getY(k)+s.getZ(i)*v,
            a.getW(i)+a.getY(i)*u+a.getX(i)*across)
          if (view.frustum.containsPoint(point)) {
            if (!centre) crossing++
            required.add(id(m,a,i))
            break
          }
        }
      }
    }
    pieces.update(focus,view,5000)
    for (const m of group.children) {
      const g = m.geometry
      after+=g.instanceCount
      for (let i=0; i<g.instanceCount; i++) required.delete(id(m,g.attributes.soil_axis,i))
    }
    assert.ok(crossing>=3 && after<before && required.size===0)
    pieces.dispose()
    mat.dispose()
    for (const model of forms) { model.shape.dispose(); model.fine?.dispose() }
  }
})

test('meadow banks have broad variation without a preferred grid direction', () => {
  const {ground,w} = soilSite('meadow',{size:[10,10]})
  // RMS differences at 25 and 50 cm, in sixteen directions. Several
  // aligned octaves used to give a 40% contrast excess on one diagonal.
  for (const step of [8,16]) {
    const contrast = []
    for (let i=0; i<16; i++) {
      const a = i*Math.PI/16
      const offset = 4*(Math.round(step*Math.cos(a))+w*Math.round(step*Math.sin(a)))
      let sum = 0, count = 0
      for (let j=64; j<256; j+=2) for (let k=64; k<256; k+=2) {
        const p = 4*(j*w+k)+3
        sum+=(ground[p]-ground[p+offset])**2
        count++
      }
      contrast.push(Math.sqrt(sum/count)/255)
    }
    const smallest = Math.min(...contrast), largest = Math.max(...contrast)
    // Keep broad banks visible without the old high-contrast cloud field.
    assert.ok(step===8 ? smallest>.045 && largest<.085 : smallest>.075 && largest<.14)
    assert.ok(largest<1.25*smallest)
  }
})

test('the meadow filter preserves coverage without favouring a diagonal weave', () => {
  for (const long of [false,true]) for (const survey of [false,true]) {
    const data = new Uint8ClampedArray(4*7*7)
    // Equal-amplitude stripes, a checkerboard and a constant channel.
    for (let j=0,k=0; j<7; j++) for (let i=0; i<7; i++,k+=4) {
      data[k] = 100+((i&1) ? 8 : -8)
      data[k+1] = 100+(((i+j)&1) ? 8 : -8)
      data[k+2] = 100
      data[k+3] = 191
    }
    restoreDetail({wood:false,long},data,7,7,survey ? [100,100,100] : undefined)
    for (let j=1; j<6; j++) for (let i=1; i<6; i++) {
      const k = 4*(i+7*j), stripe = Math.abs(data[k]-100), diagonal = Math.abs(data[k+1]-100)
      assert.ok(stripe>8 && diagonal>=stripe && diagonal<=1.55*stripe)
      assert.ok(data[k+2]===100 && data[k+3]===191)
    }
  }
})

test('a 64 m meadow strip bounds survey storage and keeps its translated edges', () => {
  const bed = createMeadowSoil({size:[64,.75],centre:[-13.25,8.5],cut:'long'})
  assert.ok(bed.at(-45.25,8.5)!==null && bed.at(18.75,8.875)!==null)
  assert.ok(bed.at(18.76,8.5)===null && bed.meanReflectance.every(v=>v>0 && v<.5))
  const {builder} = build(bed.mesh)
  const textures = builder.getBindings().flatMap(g=>g.bindings)
    .filter(b=>b.isSampledTexture).map(b=>b.texture)
  const survey = textures.find(map=>map.name==='Projected ground')
  assert.ok(survey.image.width===4096 && survey.image.height===64)
  assert.ok(textures.every(map=>map.image.width<=4096 && map.image.height<=4096))
  bed.dispose()
})

test('middle-distance colour and relief cross both page seams continuously', () => {
  for (const kind of ['beech','meadow']) {
    const site = soilSite(kind,{season:'summer',cut:'long',size:[1.75,1.75]})
    const forms = soilForms(site)
    const page = soilPages(site,printForms(forms),deposits(site,forms),windows[1])
    page.update(new Vector3(0,.8,0))
    assert.ok(page.writes===4)
    for (const map of [page.color,page.shape]) {
      const {data,width} = map.image
      for (let i=-152; i<=152; i++) for (let c=0; c<4; c++) {
        const a = texel(page,0,i)+c, b = texel(page,i,0)+c
        assert.ok(Math.abs(data[a-4]-data[texel(page,-1,i)+c])<=1)
        assert.ok(Math.abs(data[b-4*width]-data[texel(page,i,-1)+c])<=1)
      }
      map.dispose()
    }
    for (const model of forms) { model.shape.dispose(); model.fine?.dispose() }
  }
})

// Two Gauss points on each axis integrate the second moment of a
// bilinear footprint independently of the filter's analytic coefficients.
function sampledMoment(map,gain,mean) {
  const {data,width:w,height:h} = map.image
  const offsets = [.5-.5/Math.sqrt(3),.5+.5/Math.sqrt(3)]
  const source = [0,0,0], filtered = [0,0,0], sum = [0,0,0]
  let count = 0
  for (let j=0; j<h-1; j++) for (let i=0; i<w-1; i++) {
    count+=4
    for (let c=0; c<3; c++) {
      const k = (j*w+i)*4+c
      const a = data[k]/reflectanceScale, b = data[k+4]/reflectanceScale
      const d = data[k+4*w]/reflectanceScale, e = data[k+4*w+4]/reflectanceScale
      const m = mean[c]
      source[c]+=(a-m)**2+(b-m)**2+(d-m)**2+(e-m)**2
      for (const x of offsets) for (const y of offsets) {
        const sample = (a*(1-x)+b*x)*(1-y)+(d*(1-x)+e*x)*y
        const value = Math.max(.001,m+(sample-m)*gain[c])
        filtered[c]+=(value-m)**2
        sum[c]+=value
      }
    }
  }
  return {mean:sum.map(v=>v/count),ratio:filtered.map((v,i)=>v/source[i])}
}

test('reconstruction keeps the area mean and contrast between survey texels', () => {
  for (const options of [{season:'autumn'},{season:'summer'},{cut:'mown'},{cut:'long'}]) {
    const site = soilSite(options.season ? 'beech' : 'meadow',{size:[3,3],...options})
    const forms = soilForms(site)
    const maps = survey(site,printForms(forms),deposits(site,forms))
    const sample = sampledMoment(maps.far,maps.gain,maps.mean)
    for (let c=0; c<3; c++) {
      assert.ok(Math.abs(sample.mean[c]/maps.mean[c]-1)<.01)
      assert.ok(Math.abs(sample.ratio[c]-1)<.01)
    }
    for (const t of [maps.base,maps.far,maps.climate,maps.bands]) if (t) t.dispose()
    for (const model of forms) { model.shape.dispose(); model.fine?.dispose() }
  }
})

test('the meadow retains a shared subset of upright blades beyond the flat thatch', () => {
  const bed = soilSite('meadow',{cut:'long',size:[6,6]})
  const forms = soilForms(bed), scan = deposits(bed,forms)
  const group = new Group(), mat = new MeshBasicMaterial()
  const pieces = soilPieces(group,bed,forms,scan,()=>mat)
  const camera = new PerspectiveCamera(43,16/9,.013,95)
  camera.position.set(0,1.6,1.5)
  camera.lookAt(0,0,-.37)
  camera.updateMatrixWorld()
  const view = soilView(group)
  view.update(camera)
  pieces.update(new Vector3(0,.8,1.5),view,20000)
  let extended = 0, cost = 0
  for (const m of forms) if (m.sparse) {
    const g = m.sparse.mesh.geometry
    assert.ok(g.attributes.position===m.shape.attributes.position)
    assert.ok(g.index.count*2<m.shape.index.count && g.index.count%3===0)
    for (const k of g.index.array) assert.ok(g.attributes.soil_upright.getX(k)===1)
    extended+=g.instanceCount
  }
  for (const mesh of group.children) cost+=mesh.geometry.index.count*mesh.geometry.instanceCount/3
  assert.ok(cost<320000 && extended>100)
  pieces.update(new Vector3(0,15,0),view,4000)
  assert.ok(group.children.every(c=>!c.visible))
  pieces.dispose()
  mat.dispose()
})

test('separate shoots and cushions cross the moss fringe without sprouting through cover', () => {
  for (const kind of ['beech','meadow']) {
    const site = soilSite(kind,{ size:[3,3] })
    const forms = soilForms(site), scan = deposits(site,forms)
    const field = contactField(site,printForms(forms),site.read(0,0))
    let fringe = 0, cushions = 0, buried = 0
    for (let j=-1; j<=0; j++) for (let i=-1; i<=0; i++) {
      const items = placeTile(site,scan,i,j,true,field)
      for (const p of items) if (p.kind==='moss' || p.kind==='cushion') {
        assert.ok(!field.covered(p.cx,p.cz))
        const m = site.read(p.cx,p.cz,{}).moss
        if (m<.29 && p.kind==='moss') fringe++
        if (m<.29 && p.kind==='cushion') cushions++
        assert.ok(p.pose[3]===p.y && p.model.shape.boundingBox.max.y>0)
      }
      scan(i/2,j/2,i/2+.5,j/2+.5,p=>{
        if (p.kind==='moss' && field.covered(p.cx,p.cz)) buried++
      })
    }
    assert.ok(fringe>20 && cushions>3 && buried>10)
    field.map.dispose()
  }
})

test('grass binds exposed roots, clover has its own crowns and summer seedlings stay isolated', () => {
  for (const cut of ['mown','long']) {
    const site = soilSite('meadow',{cut,size:[3,3]})
    const forms = soilForms(site), scan = deposits(site,forms)
    const crowns = new Set(), roots = [], grass = [], rosettes = []
    let clovers = 0, casts = 0
    const stamps = printForms(forms)
    const tray = press(stamps,384,384,-1,-1,192,192,false)
    const green = press(stamps,384,384,-1,-1,192,192,false)
    const closed = press(stamps,384,384,-1,-1,192,192,false)
    scan(-1.18,-1.18,1.18,1.18,p=>{
      if (p.kind==='grass' || p.kind==='clover') green.stamp(p)
      if (p.kind!=='root' && p.kind!=='crumb') {
        closed.stamp(p)
        if (p.kind!=='tillers' && p.kind!=='panicle') tray.stamp(p)
      }
      if (Math.max(Math.abs(p.cx),Math.abs(p.cz))>=1) return
      const key = p.cx+'/'+p.cz
      if (p.kind==='grass') { crowns.add(key); grass.push(p) }
      if (p.kind==='root') roots.push(key)
      if (p.kind==='clover') { clovers++; rosettes.push(p) }
      if (p.kind==='cast') casts++
    })
    const area = t=>{
      let total = 0
      for (let k=3; k<t.color.length; k+=4) total+=t.color[k]
      return total/(255*384*384)
    }
    const coverage = area(tray), live = area(green)
    assert.ok(site.long ? live>.32 && live<.44 : live>.44 && live<.62)
    assert.ok(site.long ? coverage>.55 && coverage<.88 : coverage>.875 && coverage<.975)
    // The underlying close bed retains its old coverage. The complete
    // print also sees through the gaps between the tall middle leaves.
    if (site.long) assert.ok(area(closed)>.88 && area(closed)<.97 && area(closed)>coverage+.04)
    assert.ok(clovers>45 && crowns.size>360 && casts<8)
    assert.ok(roots.length>75 && roots.every(key=>crowns.has(key)))
    for (const p of rosettes) for (const q of grass)
      assert.ok((p.cx-q.cx)**2+(p.cz-q.cz)**2>=(.10*p.length+.002)**2)
  }
  for (const season of ['summer','autumn']) {
    const site = soilSite('beech',{season,size:[8,8]})
    const seeds = [], scan = deposits(site,soilForms(site))
    scan(-4,-4,4,4,p=>{
      if (p.kind==='seedling') { seeds.push(p); assert.ok(p.length<.074) }
    },{fines:false})
    assert.ok(season==='summer' ? seeds.length>=3 && seeds.length<24 : seeds.length===0)
    for (const {cx,cz} of seeds) scan(cx-.08,cz-.08,cx+.08,cz+.08,p=>{
      if (p.kind!=='beech') return
      const u = ((cx-p.cx)*p.dx+(cz-p.cz)*p.dz)/p.length
      const v = ((cz-p.cz)*p.dx-(cx-p.cx)*p.dz)/p.length
      assert.ok(Math.abs(u)>.5*p.length || Math.abs(v)>.32*p.breadth)
    })
  }
})

test('rooted blades keep the crown, fold onto their proxy and end with the right cut', () => {
  for (const cut of ['mown','long']) {
    const site = soilSite('meadow',{cut,size:[3,3]})
    const forms = soilForms(site), scan = deposits(site,forms)
    const grasses = placeTile(site,scan,0,0).filter(p=>p.kind==='grass')
    assert.ok(grasses.length>12)
    let top = 0
    for (const p of grasses) {
      assert.ok(p.pose[3]===p.y)
      const {fine,shape} = p.model
      const {position,fold,foldShade} = fine.attributes, proxy = shape.attributes
      top = Math.max(top,fine.boundingBox.max.y*p.pose[1])
      const extra = site.long ? 0 : position.count-proxy.position.count/6*15
      const divisions = site.long ? 6 : 2
      assert.ok(fine.boundingBox.min.y<0 && fine.index.count===shape.index.count*2*divisions+extra*3)
      const last = (site.long ? 3 : 2)*divisions*3
      const a = new Vector3(), b = new Vector3()
      const width = i=>a.fromBufferAttribute(position,i).distanceTo(b.fromBufferAttribute(position,i+2))
      assert.ok(site.long ? width(last)<.1*width(0) : width(last)>.65*width(0))
      for (let i=0; i<proxy.position.count; i++) {
        const rows = site.long ? 4 : 3
        const k = Math.floor(i/(rows*2))*(last+3)+(Math.floor(i/2)%rows)*divisions*3+2*(i%2)
        assert.ok(a.fromBufferAttribute(fold,k).distanceTo(b.fromBufferAttribute(proxy.position,i))<1e-6)
        assert.ok(a.fromBufferAttribute(foldShade,k).distanceTo(b.fromBufferAttribute(proxy.normal,i))<1e-6)
      }
    }
    assert.ok(site.long ? top>.105 && top<.26 : top>.024 && top<.062)
  }
})

// Compare the same 2 m square without changing the crop, light or exposure.
// Integration at 32 samples/m covers 10x10, 6x6 or 3x3 native texels.
function colourMoments(site,scan,stamps,maps,ppm) {
  const edge = 2*ppm, scale = ppm/32
  const page = windows.find(w=>w.density===ppm)
  const near = page && soilPages(site,stamps,scan,page)
  if (near) near.update(new Vector3(0,0,0),{frustum:{intersectsBox:b=>
    b.max.x>-.95 && b.min.x<.95 && b.max.z>-.95 && b.min.z<.95}},{min:{y:-1},max:{y:1}})
  const {width:w} = maps.base.image, {data:far,width:f} = maps.far.image
  const base = underlay(site,maps.base.image.data)
  const ink = near?.color.image.data, values = new Float64Array(64*64*3)
  const mean = [0,0,0], native = [0,0,0], filtered = [0,0,0]
  for (let j=0; j<edge; j++) for (let i=0; i<edge; i++) {
    const x = i-ppm, z = j-ppm
    const px = (x+.5)/scale+(w-1)/2, pz = (z+.5)/scale+(w-1)/2
    const a = Math.floor(px), b = Math.floor(pz), u = px-a, v = pz-b
    const k = 4*(a+b*w)
    const p = near ? texel(near,x,z) : 4*((f>>1)+x+((f>>1)+z)*f)
    const off = (Math.floor(i/scale)+64*Math.floor(j/scale))*3
    for (let c=0; c<3; c++) {
      const t = k+c
      const floor = (1-v)*((1-u)*base[t]+u*base[t+4])+v*((1-u)*base[t+4*w]+u*base[t+4*w+4])
      const value = (near ? ink[p+c]+(1-ink[p+3]/255)*floor : far[p+c])/reflectanceScale
      mean[c]+=value/(edge*edge)
      native[c]+=value*value/(edge*edge)
      values[off+c]+=value/(scale*scale)
    }
  }
  for (let i=0; i<values.length; i++) filtered[i%3]+=values[i]**2/(64*64)
  for (let i=0; i<3; i++) {
    native[i]-=mean[i]**2
    filtered[i]-=mean[i]**2
  }
  near?.color.dispose()
  near?.shape.dispose()
  return {mean,native,filtered}
}

test('close, eye and survey retain linear RGB mean and variance over the same ground', () => {
  const variants = [{season:'autumn'},{season:'summer'},{cut:'mown'},{cut:'long'}]
  for (const options of variants) for (const seed of [41,7,82,116]) {
    const site = soilSite(options.season ? 'beech' : 'meadow',{ size:[3,3], seed, ...options })
    const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
    const maps = survey(site,stamps,scan)
    // The lower resolution reference integrates actual projected RGB.
    {
      const {data,width,height} = maps.bands.image
      assert.ok(width===24 && height===24 && maps.bands.generateMipmaps)
      for (let c=0; c<3; c++) {
        let sum = 0
        for (let k=c; k<data.length; k+=4) sum+=data[k]
        const mean = sum/(width*height*reflectanceScale)
        assert.ok(Math.abs(mean/maps.mean[c]-1)<.005)
      }
    }
    const results = [320,192,96].map(n=>colourMoments(site,scan,stamps,maps,n))
    for (const key of ['mean','native','filtered']) for (let c=0; c<3; c++) {
      const values = results.map(row=>row[key][c])
      const limit = key==='mean' ? 1.03 : key==='native' ? 1.08 : 1.10
      assert.ok(Math.min(...values)>0 && Math.max(...values)/Math.min(...values)<limit,
        (options.season ?? options.cut)+' '+seed+' '+key+' '+'RGB'[c]+' '+values.map(v=>v.toFixed(7)).join(' / '))
    }
    for (const t of [maps.base,maps.far,maps.climate,maps.bands]) if (t) t.dispose()
    for (const model of forms) { model.shape.dispose(); model.fine?.dispose() }
  }
})

test('woodland penumbra follows the solar disc and never blurs an authored shade field', () => {
  const w = 64, h = 16, dx = 1/64
  const field = new Uint8Array(w*h*4)
  for (let k=0; k<w*h; k++) field[k*4] = k%w<w/2 ? 0 : 255
  canopyLight(field,w,h,dx,dx)
  let span = 0, sum = 0
  for (let i=0; i<w; i++) {
    const value = field[i*4]
    if (i) assert.ok(value>=field[(i-1)*4] && value-field[(i-1)*4]<36)
    if (value>0 && value<255) span+=dx
    sum+=value
  }
  assert.ok(span>=.15 && span<=.20 && Math.abs(sum-255*w/2)<2)
  const cut = soilSite('beech',{size:[1,1],shade:x=>+(x<0)})
  assert.ok(cut.read(-1/32,0,{}).sun===0 && cut.read(0,0,{}).sun===1)
  const open = soilSite('meadow',{size:[2,2]})
  for (let i=0; i<open.w*open.h; i++) assert.ok(open.climate[4*i]===255)
})

function summerStack(seed) {
  const site = soilSite('beech',{size:[5,5],season:'summer',seed})
  const scan = deposits(site,soilForms(site))
  const side = 256, layers = new Uint8Array(side*side), id = new Uint32Array(side*side)
  const top = new Float32Array(side*side).fill(-Infinity)
  const x = new Float32Array(128), z = new Float32Array(128)
  const strata = new Set()
  let leaves = 0, bites = 0
  for (let j=-2; j<2; j++) for (let i=-2; i<2; i++) for (const p of placeTile(site,scan,i,j)) {
    if (p.kind!=='beech') continue
    leaves++
    strata.add(p.layer)
    if (p.model.variant===4) bites++
    const g = p.model.shape, v = g.attributes.position
    for (let a=0; a<v.count; a++) {
      const t = v.getX(a), r = v.getZ(a)*p.breadth/p.length
      x[a] = (p.cx+t*p.dx-r*p.dz+1)*128-.5
      z[a] = (p.cz+t*p.dz+r*p.dx+1)*128-.5
    }
    const y = a => p.pose[3]+p.pose[0]*v.getX(a)+p.pose[1]*v.getY(a)+p.pose[2]*v.getZ(a)
    raster(g,side,side,x,z,(k,u,v,a,b,c,f,t)=>{
      if (id[k]!==leaves) { id[k] = leaves; layers[k]++ }
      top[k] = Math.max(top[k],(1-f-t)*y(a)+f*y(b)+t*y(c))
    })
  }
  // Drop the perimeter where another tray could contribute half a blade.
  let occupied = 0, area = 0, depth = 0, typical = 0
  const heights = []
  for (let j=10; j<side-10; j++) for (let i=10; i<side-10; i++) {
    const k = j*side+i
    area++
    const y = top[k]-site.read((i+.5)/128-1,(j+.5)/128-1)
    if (y<=0) continue
    occupied++
    depth+=layers[k]
    if (layers[k]>=2 && layers[k]<=5) typical++
    heights.push(y)
  }
  heights.sort((a,b)=>a-b)
  return { coverage:occupied/area, layers:depth/occupied, typical:typical/occupied, bands:strata.size,
    median:heights[occupied>>1], high:heights[Math.floor(.95*occupied)], wear:bites/leaves }
}

test('wintered leaf meshes cover about 90% in summer with several pressed layers', () => {
  for (const seed of [41,7,82,116]) {
    const s = summerStack(seed)
    assert.ok(s.coverage>.875 && s.coverage<.925)
    assert.ok(s.bands===5 && s.layers>2.4 && s.layers<3.6 && s.typical>.72)
    assert.ok(s.median>.006 && s.median<.017 && s.high<.03)
    assert.ok(s.wear>.035 && s.wear<.09)
  }
})

test('a beech blade has an entire wavy margin and eight straight veins per wing', () => {
  const forms = soilForms({wood:true}), data = soilTissue()
  for (const {kind,fine,variant} of forms) if (kind==='beech' && variant!==4) {
    const {rails} = fine.userData, uv = fine.attributes.uv
    for (let i=0; i<=36; i++) for (const j of [0,rails.length-1]) {
      const t = i/36, k = i*rails.length+j
      const ratio = Math.abs(uv.getY(k)-.5)/bladeWidth(t)
      assert.ok(Math.abs(uv.getX(k)-t)<1e-6 && ratio>.945 && ratio<1.055)
    }
  }
  for (const sign of [-1,1]) for (let i=0; i<8; i++) {
    for (const rail of [8,25,48]) {
      const x = 8+Math.round(span*((sign<0 ? .061 : .048)+.114*i)+rail*.79)
      const off = 4*((leafRow+sign*rail)*tissueSide+x)+3
      assert.ok(data[off]>176 && data[off-16]<64 && data[off+16]<64)
    }
  }
  const site = soilSite('beech',{size:[3,3]})
  let old = 0, bitten = 0
  deposits(site,forms)(-1,-1,1,1,p=>{
    if (p.kind!=='beech') return
    if (p.band===3) assert.ok(p.model.variant!==4)
    else { old++; if (p.model.variant===4) bitten++ }
  })
  assert.ok(bitten/old>.02 && bitten/old<.09)
})

test('the autumn eye patch keeps the centres and directions from e0a9394 at the new size', () => {
  const site = soilSite('beech',{ season:'autumn', size:[6,6] })
  const count = [0,0,0,0], moments = [0,0,0,0]
  deposits(site,soilForms(site))(-2,-2.5,2,1.5,p=>{
    if (p.kind!=='beech') return
    count[p.band]++
    const values = [p.cx,p.cz,p.dx/p.length,p.dz/p.length]
    const weight = (1+p.band)*(1+p.cx*.25+p.cz*.31)
    for (let i=0; i<values.length; i++) moments[i]+=values[i]*weight
  })
  const expected = [5292.038079387042,277.3416882679892,14.558189941650113,-35.6869061709798]
  assert.ok(count.join('/')==='1598/998/0/3330')
  assert.ok(moments.every((value,i)=>Math.abs(value-expected[i])<1e-7))
})

test('only a drought meadow binds fissures and the small casts stay sparse', () => {
  for (const drought of [false,true]) {
    const bed = createMeadowSoil({size:[1,1],shade:0,...(drought ? {drought} : {})})
    let peak = 0
    for (let j=-8; j<=8; j++) for (let i=-8; i<=8; i++)
      peak = Math.max(peak,bed.surfaceAt(i/16,j/16).crackExposure)
    assert.ok(drought ? peak>.5 : peak===0)
    for (const api of ['webgpu','webgl']) {
      const {builder} = build(bed.mesh,api)
      const bound = builder.getBindings().flatMap(g=>g.bindings)
        .some(b=>b.isSampledTexture && b.texture.name==='Shrinkage cracks')
      assert.ok(bound===drought)
    }
    bed.setWetness(1)
    assert.ok(bed.surfaceAt(0,0).crackExposure===0)
    bed.dispose()
  }
  const site = soilSite('meadow',{size:[5,5]})
  let count = 0
  deposits(site,soilForms(site))(-2.5,-2.5,2.5,2.5,p=>{
    if (p.kind!=='cast') return
    assert.ok(p.length>=.007 && p.length<.020)
    count++
  },{fines:false})
  assert.ok(count>0 && count<38,'casts on 25 square metres '+count)
})

test('the sky mask cancels planar slopes and distinguishes a hollow from an exposed ridge', () => {
  const w = 17, n = w*w, k = Math.floor(n/2)
  const heights = Float32Array.from({length:n},(_,i)=>(i%w)*.003-Math.floor(i/w)*.012)
  const climate = new Uint8Array(4*n).fill(127), coverage = new Uint8Array(4*n)
  const sample = ()=>skyLoss({w,h:w,dx:1/32,dz:1/32,climate,heights,wood:true},coverage)
  assert.ok(sample().every((v,i)=>i%4===3 ? v===0 : v===127))
  heights[k]-=.014
  assert.ok(sample()[k*4+3]>65)
  heights[k]+=.028
  assert.ok(sample()[k*4+3]===0)
  heights[k]-=.014
  coverage[4*(k-1)+3] = coverage[4*(k+1)+3] = 255
  assert.ok(sample()[k*4+3]>25 && climate[4*k+3]===127)
  coverage.fill(0)
  const crowns = new Float32Array(w*w)
  crowns[k-1] = crowns[k+1] = .031
  const mat = skyLoss({w,h:w,dx:1/32,dz:1/32,climate,heights,wood:false},coverage,crowns)
  assert.ok(mat[4*k+3]>70 && mat[4*(k+1)+3]===0)
})

test('both cut lengths keep closed sides through the switch to a three-sided culm', () => {
  for (const long of [false,true]) for (const {kind,fine,shape} of soilForms({long})) {
    if (kind!=='stalk') continue
    const fold = fine.attributes.fold, lower = shape.attributes.position
    assert.ok(fold.count===fine.attributes.position.count && lower.count%3===0)
    for (let i=0; i<lower.count; i++) {
      const row = Math.floor(i/3), col = i%3
      const a = new Vector3().fromBufferAttribute(fold,12*row+2*col)
      const b = new Vector3().fromBufferAttribute(lower,i)
      assert.ok(a.distanceTo(b)<1e-6)
    }
    const a = new Vector3(), b = new Vector3(), c = new Vector3()
    function volume(p,ix) {
      let v = 0
      for (let i=0; i<ix.length; i+=3) {
        a.fromBufferAttribute(p,ix[i])
        b.fromBufferAttribute(p,ix[i+1])
        c.fromBufferAttribute(p,ix[i+2])
        v+=a.dot(b.cross(c))/6
      }
      return v
    }
    const small = volume(lower,shape.index.array)
    assert.ok(small>1e-5 && Math.abs(volume(fold,fine.index.array)-small)<1e-8)
  }
})

test('rotating a ground view retains every visible sample without rebuilding terrain vertices', () => {
  const bed = soilSite('meadow',{size:[8,7]})
  const {geometry:g,update} = soilMesh(bed), camera = new PerspectiveCamera(38,1.77,.013,70)
  const view = soilView(new Group()), eye = new Vector3(.2,.37,0)
  camera.position.copy(eye)
  update(eye)
  const all = g.index.array.slice(0,g.drawRange.count), p = g.attributes.position
  const point = new Vector3(), version = p.version
  const key = (ix,j)=>ix[j]+','+ix[j+1]+','+ix[j+2]
  for (const z of [-.57,.48]) {
    camera.lookAt(.13,.01,z)
    camera.updateMatrixWorld()
    view.update(camera)
    update(eye,view)
    const visible = new Set()
    for (let j=0; j<g.drawRange.count; j+=3) visible.add(key(g.index.array,j))
    const current = g.index.version
    update(eye,view)
    assert.ok(g.index.version===current && p.version===version)
    assert.ok(g.drawRange.count<all.length*.62)
    let hits = 0
    for (let j=0; j<all.length; j+=3) {
      point.fromBufferAttribute(p,all[j])
      if (view.frustum.containsPoint(point)) {
        assert.ok(visible.has(key(all,j)))
        hits++
      }
    }
    assert.ok(hits>100)
  }
  g.dispose()
})

test('the first close photo populates just the visible print and a turn fills newly visible cells', () => {
  const bed = createMeadowSoil({size:[4,4]})
  const camera = new PerspectiveCamera(35,1.77,.013,95)
  camera.position.set(.13,bed.at(.13,0)+.3,0)
  camera.lookAt(0,0,-.52)
  bed.update(camera)
  const {builder} = build(bed.mesh,'webgpu',null,false,null,{camera})
  const maps = builder.getBindings().flatMap(g=>g.bindings)
    .filter(b=>b.isSampledTexture && b.texture.isDataArrayTexture).map(b=>b.texture)
  assert.ok(maps.length===4)
  const old = maps.map(map=>new Set(map.layerUpdates))
  for (const map of maps) {
    assert.ok(map.layerUpdates.size>0 && map.layerUpdates.size<map.image.depth)
    map.clearLayerUpdates()
  }
  bed.setWetness(.6)
  bed.update(camera)
  assert.ok(maps.every(m=>!m.layerUpdates.size))
  camera.lookAt(0,0,.52)
  bed.update(camera)
  for (const [i,map] of maps.entries()) {
    assert.ok(map.layerUpdates.size>0)
    for (const k of map.layerUpdates) assert.ok(!old[i].has(k))
  }
  bed.dispose()
})

test('a negative one metre crop needs only four cells in each rolling texture', () => {
  const site = soilSite('meadow',{size:[1,1],centre:[-5,6]})
  const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
  for (const window of windows) {
    const page = soilPages(site,stamps,scan,window), {width,height,depth,data} = page.color.image
    const n = window.density
    assert.ok(width===n+2 && height===n+2 && depth===4)
    page.update(new Vector3(-4.75,.15,6.42))
    const ref = press(stamps,n,n,-5.5,5.5,n,n,false)
    // Root and crumb geometry remains below the cut canopy.
    scan(-5.5,5.5,-4.5,6.5,p=>{
      if (p.kind!=='root' && p.kind!=='crumb') ref.stamp(p)
    },{shoots:false})
    let covered = 0, errors = 0
    for (let j=0; j<n; j++) for (let i=0; i<n; i++) {
      const k = texel(page,i-5.5*n,j+5.5*n)
      if (data[k+3]!==ref.color[4*(j*n+i)+3]) errors++
      if (data[k+3]>0) covered++
    }
    assert.ok(errors<16 && covered>n)
    page.update(new Vector3(-5.6,.15,5.39))
    assert.ok(page.writes===4)
    page.color.dispose(); page.shape.dispose()
  }
})

test('the twelve photo presets have fixed clearances, stay on the 36 m bed and return to the same target', () => {
  for (const variant of ['summer','autumn','mown','long']) {
    const kind = ['summer','autumn'].includes(variant) ? 'beech' : 'meadow'
    const study = soilStudy(kind,variant,{size:4})
    const { camera,target,ground,pose,resize } = study
    const [sky,key] = study.scene.children.filter(c=>c.isLight)
    const opening = kind==='meadow' ? 1 : variant==='autumn' ? .25 : .16
    const irradiance = sky.intensity+opening*key.intensity*key.position.y/key.position.length()
    assert.ok(Math.abs(.18*irradiance/Math.PI-.18)<1e-6 && sky.intensity/Math.PI>.55)
    for (const light of [sky.color,sky.groundColor,key.color])
      assert.ok(light.r===light.g && light.g===light.b)
    const initial = target.clone()
    for (const [view,h] of [['eye',1.6],['far',30],['close',.3]]) {
      pose(view)
      const eye = camera.position, floor = ground.at(eye.x,eye.z) ?? 0
      if (view==='far') assert.ok(camera.getWorldDirection(new Vector3()).y<-.99999999)
      assert.ok(Math.abs(eye.y-floor-h)<1e-6)
      for (const ratio of [.56,1,16/9,2.4]) {
        resize(ratio)
        const centre = target.clone().project(camera)
        assert.ok(Math.abs(centre.x)+Math.abs(centre.y)<1e-6)
        for (const u of [-1,1]) for (const v of [-1,1]) {
          const ray = new Vector3(u,v,.5).unproject(camera).sub(eye)
          assert.ok(ray.y<0)
          const hit = ray.multiplyScalar((-.33-eye.y)/ray.y).add(eye)
          assert.ok(Math.max(Math.abs(hit.x),Math.abs(hit.z))<18)
        }
      }
    }
    assert.ok(initial.distanceTo(target)<1e-6)
    study.dispose()
  }
})

test('projected folds keep real height above the old layer, including at the filtered handoff', () => {
  const forms = soilForms({wood:true}), stamps = printForms(forms)
  const fly = { kind:'beech',model:forms[1],cx:0,cz:0,dx:.085,dz:0,length:.085,
    breadth:.084,curl:.8,age:.14,rgb:[.25,.12,.04] }
  for (const pitch of [320,192]) {
    const draw = band => {
      const t = press(stamps,pitch,pitch,-.5,-.5,pitch,pitch,true)
      t.stamp({...fly,band})
      return t.slope
    }
    const a = draw(0), b = draw(3)
    let top = 0, bottom = 1, common = 0
    for (let k=2; k<a.length; k+=3) if (a[k]>0) {
      assert.ok(b[k]>=a[k] && b[k]<=1)
      if (b[k]-a[k]>.12) common++
      top = Math.max(top,a[k])
      bottom = Math.min(bottom,a[k])
    }
    assert.ok(common>45 && top-bottom>.16)
  }
})

test('the decay field gives neighbouring leaves independent stain locations at a fixed rib coordinate', () => {
  const tile = decayMap(41), {data,width:w} = tile.image
  const samples = new Set()
  let pits = 0, dark = 0
  for (let k=0; k<data.length; k+=4) {
    if (data[k+3]>100) pits++
    if (data[k+2]>130) dark++
  }
  for (let i=0; i<128; i++) {
    const phase = i/128, at = .5*(.68+.28*phase)
    const x = Math.floor(w*((at+phase)%1)), y = Math.floor(w*((at+phase*7.43)%1))
    samples.add(data[4*(x+y*w)+2])
  }
  assert.ok(pits>900 && dark>pits && dark<.23*w*w && samples.size>30)
  tile.dispose()
})

test('the local contact field carries fitted tops, handles wrap and restores a displaced tray', () => {
  const site = soilSite('beech',{size:[2,2],height:()=>32})
  const forms = soilForms(site), scan = deposits(site,forms)
  const contact = contactField(site,printForms(forms),site.read(0,0))
  const {width:w, data} = contact.map.image
  const pp = w/contactSpan
  placeTile(site,scan,-1,0,true,contact)
  assert.ok(contact.has(-1,0))
  const row = new Uint16Array(pp/2)
  let above = 0
  for (let j=0; j<pp/2; j++) for (let i=0; i<pp/2; i++) {
    const k = j*w+w-pp/2+i
    const base = site.read((i+.5)/pp-.5,(j+.5)/pp)
    const gap = contact.offset+DataUtils.fromHalfFloat(data[k])-base
    assert.ok(gap>=-.00025 && gap<.105)
    if (gap>.003) above++
    if (j===31) row[i] = data[k]
  }
  assert.ok(above>pp*pp*.028)
  placeTile(site,scan,contactSpan*2-1,0,true,contact)
  assert.ok(!contact.has(-1,0))
  placeTile(site,scan,-1,0,true,contact)
  for (let i=0; i<row.length; i++) assert.ok(row[i]===data[w*32-row.length+i])
  contact.map.dispose()
})

test('both soil factories build native WGSL and GLSL with the real instance layouts and a shadow', () => {
  for (const options of [{season:'autumn'},{season:'summer'},{cut:'mown'},{cut:'long'}]) {
    const create = options.season ? createBeechFloor : createMeadowSoil
    const bed = create({ size:[1,1], ...options }), camera = new PerspectiveCamera(40,1.77,.02,60)
    camera.position.set(0,.27,.15)
    camera.lookAt(0,0,-.17)
    bed.update(camera)
    const seen = new Set()
    for (const m of bed.group.children) {
      if (seen.has(m.material)) continue
      seen.add(m.material)
      for (const api of ['webgpu','webgl']) {
        const { vertex,fragment,builder } = build(m,api,null,true,null,{camera})
        assert.ok(!/NaN|undefined|Infinity/.test(vertex+fragment))
        assert.ok(fragment.includes('soilSun') && fragment.includes('soilRough'))
        assert.ok(fragment.includes('soilContact') && fragment.includes('soilNormal'))
        if (m===bed.mesh) {
          assert.ok(vertex.includes('soilParent'))
          assert.ok(fragment.includes(api==='webgpu' ? 'textureSampleGrad' : 'textureGrad'))
          assert.ok(fragment.includes(api==='webgpu' ? 'texture_2d_array' : 'sampler2DArray'))
        } else {
          assert.ok(vertex.includes('soil_axis') && vertex.includes('soil_seat'))
          if (api==='webgpu' && /^soil (grass|herb|clover|stalk|thatch) /.test(m.name)) {
            const bindings = builder.getBindings().flatMap(g=>g.bindings)
              .filter(b=>b.isSampledTexture).map(b=>b.texture.name)
            assert.ok(bindings.includes('Blades and leaflets') && !bindings.includes('Mineral and fibre'))
          }
        }
      }
    }
    assert.ok(seen.size>=5)
    bed.dispose()
  }
})

test('translated bed queries and wetting keep the same support, no loose draws in a high view, dispose once', () => {
  const bed = createMeadowSoil({size:[1,1],centre:[-1,2],shade:0,cut:'long'})
  const parent = new Group(), camera = new PerspectiveCamera(45,1.6,.02,100)
  parent.position.set(8,3,-4)
  parent.rotation.y = 1.1
  parent.add(bed.group)
  const base = parent.localToWorld(new Vector3(-1,bed.at(-1,2),2))
  camera.position.copy(base).add(new Vector3(0,.3,.13))
  camera.lookAt(base)
  bed.update(camera)
  assert.ok(bed.group.children.some(m=>m!==bed.mesh && m.visible))
  const dry = bed.surfaceAt(-1,2), result = {}
  assert.ok(dry.sun===1 && dry.wet<1 && dry.height===bed.at(-1,2))
  assert.ok(bed.surfaceAt(2,1)===null && bed.at(-1,20)===null)
  bed.setWetness(1)
  assert.ok(bed.surfaceAt(-1,2,result)===result && result.wet===1 && !result.crackExposure)
  assert.ok(result.height===dry.height && result.normal!==dry.normal)
  assert.throws(()=>bed.setWetness(NaN),RangeError)
  camera.position.y+=30
  bed.update(camera)
  assert.ok(bed.group.children.every(m=>m===bed.mesh || !m.visible))
  let releases = 0
  bed.mesh.material.addEventListener('dispose',()=>releases++)
  bed.dispose(); bed.dispose()
  assert.ok(releases===1 && !parent.children.length)
})

test('moving to a survey hides every loose draw and returning restores fitted instances under budget', () => {
  const bed = soilSite('beech',{size:[2,2]}), forms = soilForms(bed)
  let visits = 0
  const sample = bed.read
  bed.read = (...args)=>{ visits++; return sample(...args) }
  const group = new Group(), mat = new MeshBasicMaterial()
  const pieces = soilPieces(group,bed,forms,deposits(bed,forms),()=>mat)
  const eye = new Vector3(0,.15,.23)
  const camera = new PerspectiveCamera(50,1.7,.01,60)
  camera.position.set(0,.25,.23)
  camera.lookAt(0,0,-.17)
  camera.updateMatrixWorld()
  const signature = () => group.children.map(m=>m.geometry.instanceCount).join(',')
  const revision = () => group.children.map(m=>m.geometry.attributes.soil_axis.data.version).join(',')
  const cost = () => group.children.reduce((sum,m)=>sum+m.geometry.instanceCount*m.geometry.index.count/3,0)
  const view = soilView(group)
  view.update(camera)
  pieces.update(eye,view,40000)
  const counts = signature(), uploads = revision(), first = visits
  assert.ok(group.children.some(m=>m.visible && m.name.endsWith('close')))
  assert.ok(cost()>10000 && cost()<=320000)
  view.update(camera)
  pieces.update(eye,view,40000)
  assert.ok(revision()===uploads && visits===first)
  camera.lookAt(.8,.1,.4)
  camera.updateMatrixWorld()
  view.update(camera)
  pieces.update(eye,view,40000)
  assert.ok(visits>first && signature()!==counts)
  camera.lookAt(0,0,-.17)
  camera.updateMatrixWorld()
  pieces.update(eye,null,380000)
  assert.ok(cost()<=115000)
  pieces.update(new Vector3(0,15,0),null,5000)
  assert.ok(cost()===0 && group.children.every(m=>!m.visible))
  view.update(camera)
  pieces.update(eye,view,40000)
  assert.ok(signature()===counts)
  pieces.dispose(); mat.dispose()
  assert.ok(!group.children.length)
})

test('the procedural aggregate and fracture maps carry continuous edge slopes and distinct cavities', () => {
  for (const make of [aggregateMap,fractureMap]) {
    const map = make(70), {data,width:w} = map.image
    let deep=0, flat=0, slope=0, seam=0, middle=0
    for (let k=0; k<data.length; k+=4) {
      if (data[k]<92) deep++
      if (data[k]===128) flat++
      slope+=Math.abs(data[k+1]-128)
    }
    for (let j=0; j<w; j++) {
      const k = 4*j*w
      seam+=Math.abs(data[k]-data[k+4*w-4])
      middle+=Math.abs(data[k+4*256]-data[k+4*255])
    }
    assert.ok(deep>500 && slope>w*w*1.9)
    assert.ok(seam < middle*3+80)
    if (make===fractureMap) assert.ok(flat>w*w*.64)
    map.dispose()
  }
})

test('all four far colours measure area in linear light and thin stems survive minification', () => {
  for (const options of [{season:'autumn'},{season:'summer'},{cut:'mown'},{cut:'long'}]) {
    const kind = options.season ? 'beech' : 'meadow'
    const site = soilSite(kind,{ size:[3,3], ...options })
    const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
    const result = survey(site,stamps,scan)
    const far = result.far.image.data, area = result.far.image.width*result.far.image.height
    assert.ok(area===9*(site.w-1)*(site.h-1) && result.far.generateMipmaps)
    for (let c=0; c<3; c++) {
      let sum = 0
      for (let k=0; k<area; k++) sum+=far[4*k+c]
      assert.ok(Math.abs(result.mean[c]-sum/(area*reflectanceScale))<1e-7)
    }
    const [red,green,blue] = result.mean
    assert.ok(Math.min(red,green)>blue && (site.wood ? red>green : green>1.08*red))
    const ratios = [96,192,320].map(ppm=>{
      const tray = press(stamps,2*ppm,2*ppm,-1,-1,ppm,ppm,false)
      scan(-1,-1,1,1,tray.stamp,{fines:false})
      let sum = 0
      for (let k=3; k<tray.color.length; k+=4) sum+=tray.color[k]
      return sum/(255*4*ppm**2)
    })
    assert.ok(ratios[0]>(kind==='beech' ? .26 : .07))
    assert.ok(Math.max(...ratios)-Math.min(...ratios)<.003)
    for (const t of [result.base,result.far,result.climate,result.bands]) if (t) t.dispose()
  }
})

test('page borders match a continuous print and camera travel preserves overlapping and revisited cells', () => {
  const site = soilSite('beech',{ size:[8,2] })
  const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
  const pages = soilPages(site,stamps,scan,windows[0])
  const eye = new Vector3(.1,.2,.1)
  pages.update(eye)
  const n = pages.writes, first = pages.color.version, data = pages.color.image.data
  const {width:side,depth} = pages.color.image
  assert.ok(side===322 && depth===24 && pages.nz===4)
  const {color,stamp} = press(stamps,256,256,-.4,-.4,320,320,false)
  scan(-.7,-.7,.7,.7,stamp,{shoots:false})
  let errors = 0
  for (let i=0; i<256; i++) for (let j=0; j<256; j++) {
    const k = texel(pages,i-128,j-128)
    if (color[4*(j*256+i)+3]!==data[k+3]) errors++
  }
  assert.ok(errors<8,'mismatches '+errors)
  for (const map of [pages.color,pages.shape]) {
    const a = map.image.data
    for (let j=-128; j<128; j++) for (let c=0; c<4; c++) {
      assert.ok(Math.abs(a[texel(pages,0,j)-4+c]-a[texel(pages,-1,j)+c])<=1)
      assert.ok(Math.abs(a[texel(pages,j,0)-4*side+c]-a[texel(pages,j,-1)+c])<=1)
    }
    map.clearLayerUpdates()
  }
  const copy = data.slice(0,side*4)
  eye.x+=.04
  pages.update(eye)
  assert.ok(pages.color.version===first && pages.writes===n)
  eye.x+=.5
  pages.update(eye)
  assert.ok(pages.writes===n+4)
  assert.ok(pages.color.layerUpdates.size===4 && pages.shape.layerUpdates.size===4)
  for (let k=0; k<160*4; k++) assert.ok(data[k]===copy[k])
  eye.x=.1
  pages.update(eye)
  for (let k=0; k<copy.length; k++) assert.ok(data[k]===copy[k])
  pages.color.dispose(); pages.shape.dispose()
})

test('autumn adds a fresh upper layer over the faded litter at the same sites', () => {
  function sample(season) {
    const site = soilSite('beech',{ season,size:[2,2] })
    const scan = deposits(site,soilForms(site))
    const result = []
    for (let j=-1; j<=0; j++) for (let i=-1; i<=0; i++) result.push(...placeTile(site,scan,i,j))
    return result
  }
  const summer = sample('summer'), autumn = sample('autumn')
  const old = autumn.filter(p=>p.band<=1), young = autumn.filter(p=>p.band===3)
  assert.ok(old.length>70 && young.length>4*summer.filter(p=>p.band===3).length)
  const scraps = summer.filter(p=>p.kind==='scrap')
  assert.ok(scraps.length>30 && scraps.every(p=>p.length<.041 && p.pose[3]<=p.y))
  assert.ok(autumn.some(p=>p.kind==='twig') && autumn.some(p=>p.kind==='husk'))
  const mean = (a,fn) => a.reduce((r,p)=>r+fn(p),0)/a.length
  assert.ok(mean(young,p=>p.pose[3]-p.y)>mean(old,p=>p.pose[3]-p.y)+.001)
  assert.ok(mean(old,p=>p.rgb[2]/p.rgb[0])>mean(young,p=>p.rgb[2]/p.rgb[0]))
  const used = new Set()
  for (const p of autumn) {
    assert.ok(p.pose.every(Number.isFinite))
    assert.ok(p.pose[3]-p.y<.08)
    assert.ok(!used.has(p.cx+','+p.cz))
    used.add(p.cx+','+p.cz)
  }
  assert.ok(summer.filter(p=>p.band===0 && used.has(p.cx+','+p.cz)).length>60)
})

test('mown ground carries short cut fragments while the long meadow keeps bent thatch', () => {
  function collect(cut) {
    const s = soilSite('meadow',{ cut, size:[2,2] })
    const scan = deposits(s,soilForms(s))
    const items = placeTile(s,scan,0,0)
    assert.ok(items.some(p=>p.kind==='crumb'))
    assert.ok(items.every(p=>p.pose.every(Number.isFinite)))
    const stalks = items.filter(p=>p.kind==='stalk')
    assert.ok(stalks.length>10)
    return stalks.reduce((sum,p)=>sum+p.length,0)/stalks.length
  }
  assert.ok(collect('long')>collect('mown')*2)
})

test('the six rolled beech forms have physical skins and collapse to the same middle stations', () => {
  const leaves = soilForms({wood:true}).filter(m=>m.kind==='beech')
  assert.ok(leaves.length===6)
  for (const {shape,fine} of leaves) {
    const {position:p,fold,foldShade} = fine.attributes, a = new Vector3(), b = new Vector3()
    const n = fine.userData.sheet, rails = fine.userData.rails
    let rise = 0
    for (let i=0; i<n; i++) {
      a.fromBufferAttribute(p,i); b.fromBufferAttribute(p,i+n)
      assert.ok(Math.abs(a.distanceTo(b)-.00185)<1e-6)
      rise = Math.max(rise,a.y)
      const row = Math.floor(i/rails.length), rail = rails[i%rails.length]
      if (row%4 || rail%2) continue
      const k = row/4*5+rail/2
      a.fromBufferAttribute(fold,i)
      b.fromBufferAttribute(shape.attributes.position,k)
      assert.ok(a.distanceTo(b)<1e-6)
      b.fromBufferAttribute(shape.attributes.normal,k)
      assert.ok(a.fromBufferAttribute(foldShade,i).distanceTo(b)<1e-6)
      assert.ok(a.fromBufferAttribute(foldShade,i+n).add(b).length()<1e-6)
      assert.ok(Math.abs(foldShade.getW(i+n)-shape.attributes.color.getX(k))<1e-6)
    }
    assert.ok(rise>.04 && fine.index.count>shape.index.count*5)
  }
})

test('husks, casts, fibres, wood and leaf skins have finite normals and nonzero triangle area', () => {
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  for (const options of [{wood:true,autumn:false},{long:true},{long:false}]) for (const m of soilForms(options)) {
    for (const g of [m.shape,m.fine]) if (g) {
      const p = g.attributes.position, n = g.attributes.normal, ix = g.index.array
      for (let i=0; i<p.count; i++) assert.ok(Math.abs(a.fromBufferAttribute(n,i).length()-1)<1e-4,g.name)
      let volume = 0
      for (let i=0; i<ix.length; i+=3) {
        a.fromBufferAttribute(p,ix[i]); b.fromBufferAttribute(p,ix[i+1]); c.fromBufferAttribute(p,ix[i+2])
        const area = b.sub(a).cross(c.sub(a))
        volume+=area.dot(a)/6
        assert.ok(area.lengthSq()>1e-20,g.name)
      }
      if (m.kind==='cast' || m.kind==='husk' || (m.fine===g && m.kind!=='grass')) assert.ok(volume>0,g.name)
      g.dispose()
    }
  }
})

test('adaptive terrain has shared internal edges, upward faces and exact close support', () => {
  const bed = soilSite('beech',{ size:[5,4], centre:[.7,-.3] })
  const { geometry:g,update } = soilMesh(bed)
  const p = g.attributes.position, ix = g.index.array
  const verify = eye => {
    update(eye)
    const edges = new Set()
    let area = 0, hits = 0
    function edge(a,b) {
      if (!edges.delete(b*p.count+a)) edges.add(a*p.count+b)
    }
    for (let i=0; i<g.drawRange.count; i+=3) {
      const a = ix[i], b = ix[i+1], c = ix[i+2]
      const x = p.getX(a), z = p.getZ(a)
      const face = (p.getZ(b)-z)*(p.getX(c)-x)-(p.getX(b)-x)*(p.getZ(c)-z)
      assert.ok(face>0)
      area+=face/2
      edge(a,b); edge(b,c); edge(c,a)
      if (Math.hypot(x-eye.x,z-eye.z)<.75 && eye.y<1) {
        const u = (x+p.getX(b)+p.getX(c))/3, v = (z+p.getZ(b)+p.getZ(c))/3
        assert.ok(Math.abs((p.getY(a)+p.getY(b)+p.getY(c))/3-bed.read(u,v))<.00001)
        hits++
      }
    }
    assert.ok(Math.abs(area-20)<1e-4)
    if (eye.y<1) assert.ok(hits>100)
    for (const pair of edges) {
      const a = Math.floor(pair/p.count), b = pair%p.count
      assert.ok([bed.x0,bed.x1].some(x=>Math.abs(p.getX(a)-x)+Math.abs(p.getX(b)-x)<1e-5) ||
        [bed.z0,bed.z1].some(z=>Math.abs(p.getZ(a)-z)+Math.abs(p.getZ(b)-z)<1e-5))
    }
    return g.drawRange.count
  }
  const close = verify({x:0,y:.3,z:0})
  const version = p.version
  update({x:.01,y:.3,z:.01})
  assert.ok(p.version===version)
  verify({x:2.86,y:.36,z:.05})
  assert.ok(verify({x:0,y:30,z:0}) < close*.15)
  g.dispose()
})

test('moss and moisture collect on the shoulders of roots and stones and recede at their crowns', () => {
  const outcrops = [{ kind:'root',points:[[-.75,-.4],[.63,-.4]],radius:.15 },
    { kind:'stone', centre:[0,.35], radius:.16 }]
  const site = soilSite('beech',{ outcrops, size:[2,2], shade:.73 })
  let moss=0, wet=0, n=0, far=0, dry=0, m=0
  for (let j=0; j<site.h; j++) for (let i=0; i<site.w; i++) {
    const x = site.x0+i*site.dx, z = site.z0+j*site.dz
    const p = site.read(x,z,{}), d = Math.hypot(x,z-.35)
    if ((d>.16 && d<.208) || (Math.abs(x+.51)<.13 && Math.abs(z+.4)>.12 && Math.abs(z+.4)<.18)) {
      moss+=p.moss; wet+=p.damp; n++
    }
    if (Math.abs(x)>.75 && z>.25) { far+=p.moss; dry+=p.damp; m++ }
  }
  assert.ok(moss/n>far/m+.09 && wet/n>dry/m+.04)
  const top = site.read(0,.35,{})
  assert.ok(top.rock>.9 && top.moss<.12 && top.drift<.07)
  assert.ok(site.read(-.6,-.4,{}).root>.9)
  // Litter catches just beyond the moss apron, away from exposed bark.
  const apron = site.read(-.6,-.08,{})
  assert.ok(apron.trap>.61 && apron.moss<.12 && top.trap<.08)
  assert.ok(site.read(-.6,.08,{}).trap<.15)
})

test('meadow cracks require direct sun, exposed soil and dry pores', () => {
  const s = soilSite('meadow',{ size:[2,2], shade:x=>x<0 ? 1 : 0 })
  let cracked = 0
  for (let j=0; j<64; j++) for (let i=0; i<64; i++) {
    const x = (i-32)/32, p = s.read(x,j/32-1,{})
    const cut = rain => crackExposure(p.sun,poreWater(p.damp,rain),p.moss)
    if (x<0) assert.ok(!cut(0))
    assert.ok(!cut(1))
    if (cut(0)>.5) cracked++
  }
  assert.ok(cracked>170)
})

test('soil input errors are reported before the renderer sees a nonfinite field', () => {
  for (const options of [{seed:NaN},{size:[2,Infinity]},{size:[3,0]},{shade:NaN},{height:()=>Infinity},
    {centre:[3,NaN]},{centre:[0,1e20]},{size:[1e-50,1]},{cut:'other'},{height:()=>1e45},
    {outcrops:[{kind:'stone',radius:.1,centre:[NaN,1]}]},
    {outcrops:[{kind:'root',radius:.1,points:[[0,0],[1,Infinity]]}]}])
    assert.throws(()=>soilSite('meadow',{size:[1,1],...options}),RangeError)
  assert.throws(()=>soilSite('beech',{season:'other'}),RangeError)
})

test('capture waits for the last visible material, a rendered frame and a paint', async () => {
  const calls = [], queue = new Map(), pending = []
  let serial = 0, tick = 0
  const host = {
    requestAnimationFrame(fn) { queue.set(++serial,fn); return serial },
    cancelAnimationFrame(id) { queue.delete(id) }
  }
  const advance = ()=>{
    const [id,fn] = queue.entries().next().value
    queue.delete(id)
    return fn(tick+=20)
  }
  const renderer = {
    compileAsync() { calls.push('compile'); return new Promise(resolve=>pending.push(resolve)) },
    render() { calls.push('draw') }
  }
  const children = [{visible:true},{visible:false}]
  const ground = { group:{children},update(){} }
  let ready = false
  const frames = soilFrames(renderer,{ground},{
    clear() { ready = false },
    drawn() { calls.push('hide') },
    ready() { ready = true },
    fail(e) { throw e }
  },host)
  frames.request()
  const first = advance()
  children[1].visible = true
  frames.request()
  frames.request()
  assert.ok(queue.size===0 && !ready && calls.join()==='compile')
  pending.shift()()
  await first
  const last = advance()
  assert.ok(calls.join()==='compile,compile' && !ready)
  pending.shift()()
  await last
  assert.ok(calls.join()==='compile,compile,draw,hide' && !ready)
  advance()
  assert.ok(ready && !queue.size)
  frames.request()
  assert.ok(!ready)
  await advance()
  assert.ok(pending.length===0)
  frames.stop()
  assert.ok(!ready && !queue.size)
})

// Feed made-up values, one per mock draw. No adapter or clock is used.
test('the soil GPU query drops warm-ups, resolves each draw and stops at the median', async () => {
  const queue = new Map(), values = []
  let serial = 0, renders = 0, resolves = 0, tick = 0
  const host = {
    requestAnimationFrame(fn) { queue.set(++serial,fn); return serial },
    cancelAnimationFrame(id) { queue.delete(id) }
  }
  const renderer = {
    hasFeature(name) { return name==='timestamp-query' },
    render() { renders++ },
    async resolveTimestampsAsync(type) {
      resolves++
      assert.ok(type==='render' && renders===resolves)
      if (resolves<=6) return 300
      if (resolves===7) return NaN
      if (resolves===8) return 0
      return (40-resolves)/10
    }
  }
  const advance = async ()=>{
    const [id,fn] = queue.entries().next().value
    queue.delete(id)
    await fn(tick+=10)
  }
  const timer = soilTimer(renderer,{},ms=>values.push(ms),host)
  timer.start()
  for (let i=0; queue.size && i<100; i++) await advance()
  assert.ok(values.length===1 && values[0]===1.6 && renders===39 && tick>=760)
  assert.ok(!queue.size)
  renderer.resolveTimestampsAsync = async ()=>undefined
  timer.start()
  for (let i=0; queue.size && i<160; i++) await advance()
  assert.ok(values.length===2 && values[1]===null && !queue.size)
})

test('the soil GPU query discards an interrupted view and handles missing timestamps', async () => {
  let callback, resolve, report = 0
  const host = {
    requestAnimationFrame(fn) { callback = fn; return 1 },
    cancelAnimationFrame() { callback = null }
  }
  const renderer = {
    hasFeature() { return true },
    render() {},
    resolveTimestampsAsync() { return new Promise(done=>{ resolve = done }) }
  }
  const timer = soilTimer(renderer,{},ms=>{ report = ms },host)
  timer.start()
  const first = callback(0)
  callback = null
  timer.cancel()
  timer.start()
  assert.ok(!callback)
  resolve(8)
  await first
  assert.ok(report===0 && typeof callback==='function')
  timer.cancel()
  assert.ok(!callback)
  renderer.hasFeature = ()=>false
  soilTimer(renderer,{},ms=>{ report = ms },host).start()
  assert.ok(report===null && !callback)
})

test('the photograph meter uses encoded output and the study exposes one stop', () => {
  assert.ok(photoExposure===2)
  const pixels = new Uint8ClampedArray([110,70,30,255,90,80,70,255,0,0,0,0])
  const m = photoColour(pixels)
  assert.ok(m.rgb[0]===100 && m.rgb[1]===75 && m.rgb[2]===50)
  assert.ok(m.hue===30 && Math.abs(m.saturation-1/3)<1e-6 && m.hsv===.5)
  assert.ok(m.variance>0 && m.dark===0 && m.clipped===0)
  assert.throws(()=>photoColour(new Uint8ClampedArray(4)),/Empty/)
})

test('beech blades and full spans including the petiole stay within 5–10 cm', () => {
  for (const season of ['summer','autumn']) {
    const site = soilSite('beech',{season,size:[3,3]})
    let low = 0, top = 0, pale = 0, all = 0, exposed = 0, buried = 0
    deposits(site,soilForms(site))(-1,-1,1,1,p=>{
      if (p.kind!=='beech') return
      all++
      const { boundingBox:b,userData,attributes } = p.model.fine
      const whole = (b.max.x-b.min.x)*p.length
      const blade = (attributes.position.getX(userData.sheet-1)-attributes.position.getX(0))*p.length
      assert.ok(blade>=.05 && blade<whole && whole<=.10)
      if (p.layer<2) { low+=p.rgb[0]; buried++ }
      if (p.layer>=3) {
        top+=p.rgb[0]; exposed++
        if (p.rgb[1]>.69*p.rgb[0]) pale++
      }
    },{fines:false})
    assert.ok(all>1000)
    if (season==='summer') {
      assert.ok(top/exposed>1.8*low/buried)
      assert.ok(pale/exposed>.02 && pale/exposed<.08)
    }
  }
})

test('an insect hole passes through both skins of a worn blade', () => {
  const centre = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3()
  const ray = new Ray(centre,new Vector3(0,-1,0)), hit = new Vector3()
  const leaves = soilForms({wood:true}).filter(m=>m.kind==='beech')
  for (const variant of [3,4]) {
    const g = leaves[variant].fine, p = g.attributes.position, ix = g.index.array
    for (const [row,col] of [[11,2],[18,4],[24,2],[26,1]]) {
      const k = row*g.userData.rails.length+col
      centre.set(0,0,0)
      for (const i of [k,k-1,k-5,k-6]) centre.add(a.fromBufferAttribute(p,i))
      centre.multiplyScalar(.25)
      centre.y = 1
      let hits = 0
      for (let i=0; i<ix.length; i+=3) {
        a.fromBufferAttribute(p,ix[i])
        b.fromBufferAttribute(p,ix[i+1])
        c.fromBufferAttribute(p,ix[i+2])
        if (ray.intersectTriangle(a,b,c,false,hit)) hits++
      }
      assert.ok(variant===4 ? hits===0 : hits>=2)
    }
  }
})

test('skeletons are sparse, open down to the ground and settled among cupules', () => {
  for (const season of ['summer','autumn']) {
    const site = soilSite('beech',{season,size:[4,4]})
    const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
    const skeleton = forms.find(f=>f.kind==='skeleton')
    const area = model=>{
      let n = 0
      for (const h of stamps.get(model).heights) if (Number.isFinite(h)) n++
      return n
    }
    const ratio = area(skeleton)/area(forms.find(f=>f.kind==='beech'))
    assert.ok(ratio>.08 && ratio<.4)
    let count = 0, husks = 0
    scan(-2,-2,2,2,p=>{
      if (p.kind==='skeleton') count++
      if (p.kind==='husk') husks++
    },{fines:false})
    assert.ok(count>10 && count<110 && husks>10 && husks<130)
  }
})

test('clover grows in groups of three-leaf heads with 8–18 mm marked leaflets', () => {
  for (const cut of ['long','mown']) {
    const site = soilSite('meadow',{size:[3,3],cut})
    const scan = deposits(site,soilForms(site))
    const heads = []
    let total = 0
    scan(-1,-1,1,1,p=>{
      if (p.kind!=='clover') return
      const {position,uv} = p.model.shape.attributes
      const delta = (a,b)=>Math.hypot((position.getX(a)-position.getX(b))*p.length,
        (position.getY(a)-position.getY(b))*p.length*p.curl,
        (position.getZ(a)-position.getZ(b))*p.breadth)
      let leaves = 0
      for (let k=0; k<position.count; k++) if (uv.getX(k)>.98 && uv.getY(k)===.5) {
        const length = delta(k,k-70), width = delta(k-38,k-32)
        assert.ok(length>=.008 && length<=.018 && width>=.008 && width<=.018)
        assert.ok(width>.60*length && width<length)
        // The rounded shoulders can project a little past the notch.
        for (let i=k-73; i<=k+3; i++) assert.ok(delta(i,k-70)<=.018)
        total+=length
        assert.ok(delta(k-3,k+3)<width*.5)
        leaves++
      }
      assert.ok(leaves===3 && p.rgb[1]>p.rgb[0] && p.rgb[0]>3*p.rgb[2])
      assert.ok(p.rgb[1]<.14)
      heads.push(p)
    })
    const grouped = heads.filter(p=>heads.some(q=>q!==p && (p.cx-q.cx)**2+(p.cz-q.cz)**2<.06**2))
    assert.ok(heads.length>40 && grouped.length>.80*heads.length)
    assert.ok(total/(3*heads.length)<.013)
  }
  const map = coverMap(41), {width,data} = map.image
  for (const z of [-.65,0,.65]) {
    const y = 176+Math.round(z*75)
    const x = 3+Math.round((.649-.19*Math.abs(z))*249)
    assert.ok(data[4*(y*width+x)+2]>130 && data[4*(y*width+x-44)+2]===0)
  }
  map.dispose()
})

test('long grass adds mixed heights and leaning heads only beyond the close camera', () => {
  const bed = soilSite('meadow',{cut:'long',size:[4,4]})
  const forms = soilForms(bed)
  const heads = new Set()
  let short = 0, tall = 0, seeds = 0
  deposits(bed,forms)(-1,-1,1,1,p=>{
    const height = p.length*p.curl*p.model.shape.boundingBox.max.y
    if (p.kind==='tillers') {
      if (height<.14) short++
      if (height>.19) tall++
    }
    if (p.kind==='panicle') {
      heads.add(p.model)
      const pos = p.model.shape.attributes.position
      assert.ok(height>.14 && height<.38 && pos.getX(6)-pos.getX(0)>.2)
      seeds++
    }
  },{grassOnly:true})
  assert.ok(short>60 && tall>60 && heads.size===2 && seeds>30)
  for (const head of heads) {
    // All ten spikelets must join the last stem segment at their base.
    const p = head.shape.attributes.position
    for (let i=8; i<p.count; i+=4) {
      const t = (p.getY(i)-p.getY(4))/(p.getY(6)-p.getY(4))
      const x = p.getX(4)+t*(p.getX(6)-p.getX(4))
      assert.ok(t>=0 && t<=1 && Math.hypot(p.getX(i)-x,p.getZ(i))<1e-6)
    }
  }
  for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
  const study = soilStudy('meadow','long',{size:6})
  const {ground,camera} = study
  for (const shot of ['eye','close','far']) {
    study.pose(shot)
    ground.update(camera)
    let extra = 0
    for (const mesh of ground.group.children) {
      if (!mesh.visible || !/^soil (tillers|panicle) /.test(mesh.name)) continue
      const g = mesh.geometry, axis = g.attributes.soil_axis
      extra+=g.instanceCount
      if (shot==='close') for (let i=0; i<g.instanceCount; i++) {
        const d = Math.hypot(axis.getZ(i)-camera.position.x,axis.getW(i)-camera.position.z,.15)
        assert.ok(d>.8)
      }
    }
    assert.ok(shot==='eye' ? extra>1400 : shot==='far' ? extra===0 : extra<500)
  }
  study.dispose()
})

test('the first two metres of cut turf have interlocking tillers and 2–4 mm blades', () => {
  const bed = soilSite('meadow',{cut:'mown',size:[10,10]})
  const forms = soilForms(bed), scan = deposits(bed,forms)
  let blades = 0, tillers = 0
  scan(-1,-1,1,1,p=>{
    if (p.kind!=='grass') return
    const count = p.model.shape.attributes.position.count/6
    blades+=count
    tillers+=Math.ceil(count/2)
    assert.ok(p.length>=.074 && p.length<=.082 && p.curl>=.91 && p.curl<=1.07)
    assert.ok(p.breadth>=.97*p.length && p.breadth<=1.02*p.length)
  },{fines:false})
  // Check both extrema, even if a given seed never reaches them. The
  // width includes the slant of the cut as well as the transverse fold.
  for (const f of forms) if (f.kind==='grass') for (const g of [f.shape,f.fine]) {
    const a = g.attributes.position, step = g===f.fine ? 3 : 2
    const spans = f.shape.attributes.position.count/6*(g===f.fine ? 5 : 3)
    for (let i=0; i<spans*step; i+=step) {
      const j = i+step-1
      const width = (w,h)=>Math.hypot(a.getX(i)-a.getX(j),
        (a.getY(i)-a.getY(j))*h,(a.getZ(i)-a.getZ(j))*w)
      assert.ok(.074*width(.97,.91)>=.002 && .082*width(1.02,1.07)<=.004)
    }
  }
  assert.ok(blades/4>8500 && tillers/4>4400)
  assert.ok(cutBladeRange[0]>=Math.hypot(2,.8) && cutStandingRange[0]>=cutBladeRange[1])
  const group = new Group(), mat = new MeshBasicMaterial()
  const pieces = soilPieces(group,bed,forms,scan,()=>mat)
  const camera = new PerspectiveCamera(43,16/9,.013,95)
  const x = .15+1.87*Math.sin(-.21), z = -.5+1.87*Math.cos(-.21)
  camera.position.set(x,bed.read(x,z)+1.60,z)
  camera.lookAt(.15,bed.read(.15,-.5)+.004,-.5)
  camera.updateMatrixWorld()
  const view = soilView(group)
  view.update(camera)
  const extent = pieces.update(new Vector3(x,.8,z),view,16000)
  assert.ok(.9*extent>=cutBladeRange[1])
  pieces.dispose()
  mat.dispose()
})

test('long stands mix individual grass forms without painting a tint across a swale',()=>{
  const site = soilSite('meadow',{cut:'long',size:[9,7]})
  const forms = soilForms(site), ratios = new Map(), patches = new Map()
  const heights = new Map(), p = {}
  deposits(site,forms)(-4,-3,4,3,t=>{
    if (t.kind!=='tillers') return
    site.read(t.cx,t.cz,p)
    if (p.trail>0 || t.rgb[0]>t.rgb[1]) return
    const id = t.model.variant, ratio = t.rgb[0]/t.rgb[1]
    if (ratios.has(id)) assert.ok(Math.abs(ratios.get(id)-ratio)<1e-8)
    ratios.set(id,ratio)
    const key = Math.floor(t.cx*3)+','+Math.floor(t.cz*3)
    patches.set(key,(patches.get(key) ?? 0)|(1<<id))
    const entry = heights.get(id) ?? {sum:0,count:0}
    entry.sum+=t.length*t.curl
    entry.count++
    heights.set(id,entry)
  },{grassOnly:true})
  const mixed = [...patches.values()].filter(mask=>mask===7).length
  assert.ok(mixed>.5*patches.size && ratios.size===3)
  assert.ok(Math.max(...ratios.values())-Math.min(...ratios.values())<.09)
  const metres = [...heights.values()].map(({sum,count})=>sum/count)
  assert.ok(Math.max(...metres)-Math.min(...metres)>.035)
  for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
})

test('the meadow survey displaces a single terrain draw with the measured canopy',()=>{
  for (const cut of ['long','mown']) {
    const study = soilStudy('meadow',cut,{size:8})
    try {
      study.pose('far')
      const {ground,camera} = study
      ground.update(camera)
      assert.ok(ground.group.children.filter(m=>m.visible).length===1)
      const g = ground.mesh.geometry, crown = g.attributes.soilCanopy
      const used = new Set(g.index.array.subarray(0,g.drawRange.count))
      let height = 0, slope = 0, steps = 0
      for (const i of used) {
        const h = crown.getX(i)
        assert.ok(h>=0 && h<=(cut==='mown' ? .049 : .221))
        height+=h
        slope+=Math.hypot(crown.getZ(i),crown.getW(i))
        if (Math.abs(h-crown.getY(i))>.001) steps++
      }
      const mean = height/used.size
      assert.ok(cut==='mown' ? mean>.018 && mean<.042 : mean>.074 && mean<.154,mean)
      assert.ok(slope/used.size>.005 && steps>.08*used.size)
      for (const api of ['webgpu','webgl']) {
        const {vertex} = build(ground.mesh,api)
        assert.ok(vertex.includes('soilCanopyParent') && !/NaN|undefined|Infinity/.test(vertex))
      }
      // Either side of the snapped split at the central half-metre edge.
      // Its last midpoint must already carry the slope and mower direction
      // of the two vertices that remain after the split disappears.
      const {position,soilCanopyParent:blend} = g.attributes
      function indexAt(height) {
        ground.update({position:new Vector3(0,ground.at(0,0)+height,0)})
        const points = new Map()
        for (const i of g.index.array.subarray(0,g.drawRange.count))
          points.set(position.getX(i)+','+position.getZ(i),i)
        return points
      }
      const points = indexAt(35.5)
      const a = points.get('0,0'), b = points.get('0.5,0.5'), mid = points.get('0.25,0.25')
      assert.ok(blend.normalized && [a,b,mid].every(Number.isInteger))
      const agrees = (x,l,r)=>Math.abs(x-.5*(l+r))<.00002
      assert.ok(agrees(blend.getX(mid),crown.getZ(a),crown.getZ(b)))
      assert.ok(agrees(blend.getY(mid),crown.getW(a),crown.getW(b)))
      if (cut==='mown') assert.ok(agrees(blend.getW(mid),blend.getZ(a),blend.getZ(b)))
      assert.ok(!indexAt(36).has('0.25,0.25'))
    } finally { study.dispose() }
  }
})

test('short fractional plots keep slopes steeper than one through a canopy split',()=>{
  const site = soilSite('meadow',{size:[.125,.125],cut:'long'})
  const canopy = new Uint8Array(9*9)
  canopy[4*9+5] = 220
  const mesh = soilMesh(site,canopy)
  try {
    mesh.update(new Vector3(0,site.read(0,0)+30,0))
    const {soilCanopyParent:parent} = mesh.geometry.attributes
    let low = 0
    for (const i of mesh.geometry.index.array.subarray(0,mesh.geometry.drawRange.count))
      low = Math.min(low,parent.getX(i))
    assert.ok(Math.abs(low+3.52)<.00001,low)
  } finally { mesh.geometry.dispose() }
})

test('long blades spread the turn over many sections and keep their fibres attached while folding',()=>{
  const forms = soilForms({long:true})
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  for (const {kind,fine,shape} of forms) {
    if (kind!=='grass') continue
    const {position,fold,color,uv} = fine.attributes
    const blades = shape.attributes.position.count/8
    const rows = position.count/(3*blades)
    let worst = 0
    assert.ok(rows>=16)
    for (let i=0; i<blades; i++) {
      const first = i*rows*3
      for (let j=1; j<rows-1; j++) {
        const k = first+3*j+1
        b.fromBufferAttribute(position,k)
        a.fromBufferAttribute(position,k-3).sub(b).negate()
        c.fromBufferAttribute(position,k+3).sub(b)
        worst = Math.max(worst,a.angleTo(c))
        assert.ok(uv.getX(k)>uv.getX(k-3))
      }
      for (let j=0; j<4; j++) for (let side=0; side<2; side++) {
        const k = first+j*(rows-1)+2*side
        const proxy = 8*i+2*j+side
        assert.ok(color.getY(k)===shape.attributes.uv.getX(proxy))
        assert.ok(color.getZ(k)===shape.attributes.uv.getY(proxy))
        assert.ok(a.fromBufferAttribute(fold,k).distanceTo(b.fromBufferAttribute(shape.attributes.position,proxy))<1e-6)
      }
    }
    assert.ok(worst<.23,worst)
  }
  for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
})

test('one distant triangle follows each folded cut edge all the way to the back of the eye view',()=>{
  const forms = soilForms({long:false})
  for (const {kind,shape} of forms) if (kind==='grass') {
    const {position,fold} = shape.attributes
    for (let k=0; k<position.count; k+=6) {
      for (let a=0; a<3; a++) {
        const read = index=>fold.array[3*(k+index)+a]
        assert.ok(read(0)===read(1))
        for (const i of [4,5]) {
          assert.ok(read(i)===position.array[3*(k+i)+a])
          assert.ok(Math.abs((read(0)+read(i))*.5-read(i-2))<1e-6)
        }
      }
    }
  }
  for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
  const study = soilStudy('meadow','mown',{size:12})
  try {
    study.pose('eye')
    study.ground.update(study.camera)
    const counts = Array(8).fill(0), tip = new Vector3()
    let triangles = 0
    for (const mesh of study.ground.group.children) {
      if (!mesh.visible) continue
      const g = mesh.geometry
      triangles+=g.isInstancedBufferGeometry ? g.index.count*g.instanceCount/3 : g.drawRange.count/3
      if (!mesh.name.includes(' tips')) continue
      const {soil_axis:axis,soil_seat:seat,soil_life:life} = g.attributes
      for (let i=0; i<g.instanceCount; i++) {
        tip.set(axis.getZ(i),seat.getW(i)+.03,axis.getW(i)).project(study.camera)
        if (tip.y<.72 || tip.y>1 || Math.abs(tip.x)>=1) continue
        assert.ok(Math.abs(life.getW(i))<=1.001)
        counts[Math.floor((tip.x+1)*4)]++
      }
    }
    assert.ok(triangles<=320000 && counts.every(n=>n>40),triangles+' '+counts.join())
  } finally { study.dispose() }
})

test('cut blades vary in height and drying, and split fibres fold back onto their own edge', () => {
  const forms = soilForms(soilSite('meadow',{cut:'mown',size:[1,1]}))
  for (const {kind,shape,fine} of forms) {
    if (kind!=='grass') continue
    const {position,fold,color,uv} = fine.attributes
    const blades = shape.attributes.position.count/6, regular = blades*15
    const extras = position.count-regular
    assert.ok(extras>blades && extras<2*blades && extras%2===0)
    const dye = new Set(), lengths = new Set()
    let low = Infinity, high = 0
    for (let i=0; i<regular; i+=15) {
      const h = position.getY(i+13)
      low = Math.min(low,h)
      high = Math.max(high,h)
      dye.add(color.getY(i))
      lengths.add(color.getZ(i))
      for (let j=i; j<i+15; j++) {
        assert.ok(color.getY(j)===color.getY(i) && color.getZ(j)===color.getZ(i))
        assert.ok(color.getY(j)===shape.attributes.color.getY(i/15*6))
      }
    }
    assert.ok((high-low)*.074>.013 && dye.size===blades && lengths.size===blades)
    const a = new Vector3(), b = new Vector3(), q = new Vector3()
    for (let j=0; j<extras; j++) {
      const i = regular+j, start = 4*shape.index.count+3*j
      const edge = fine.index.getX(start)+3
      assert.ok(fine.index.getX(start+2)===i && uv.getX(i)===1)
      assert.ok(uv.getX(edge)===1 && uv.getX(edge+1)===1)
      const t = 2*(uv.getY(i)-uv.getY(edge))
      assert.ok(t>0 && t<1)
      const distance = p=>a.fromBufferAttribute(p,edge).lerp(b.fromBufferAttribute(p,edge+1),t)
        .distanceTo(q.fromBufferAttribute(p,i))
      assert.ok(distance(fold)<1e-6 && distance(position)>.001 && distance(position)<.034)
    }
  }
  for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
})

test('low herbs and old thatch fill the open parts of a long meadow', () => {
  for (const seed of [41,7,82,116]) {
    const site = soilSite('meadow',{cut:'long',size:[3,3],seed})
    const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
    const tray = ()=>press(stamps,384,384,-1,-1,192,192,false)
    const blades = tray(), herbs = tray(), all = tray()
    scan(-1.18,-1.18,1.18,1.18,p=>{
      all.stamp(p)
      if (p.kind==='grass') blades.stamp(p)
      if (p.kind==='herb') herbs.stamp(p)
    },{fines:false})
    // Split the print into 6.25 cm squares. Find the gaps using
    // grass alone, then measure how much lower cover remains.
    let gaps = 0, filled = 0, leaves = 0, bare = 0
    for (let j=0; j<384; j+=12) for (let i=0; i<384; i+=12) {
      let grass = 0, herb = 0, cover = 0
      for (let z=j; z<j+12; z++) for (let x=i; x<i+12; x++) {
        const k = 4*(x+384*z)+3
        grass+=blades.color[k]
        herb+=herbs.color[k]
        cover+=all.color[k]
      }
      const area = 12*12*255
      if (grass>=.12*area) continue
      gaps++
      filled+=cover/area
      leaves+=herb/area
      if (cover<.5*area) bare++
    }
    assert.ok(gaps>70 && leaves>.11*gaps && filled>.70*gaps && bare<.08*gaps)
    for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
  }
})

test('the mown underlayer closes the sward but keeps small soil gaps', () => {
  const size = 384
  for (const seed of [41,7,82,116]) {
    const site = soilSite('meadow',{cut:'mown',size:[3,3],seed})
    const forms = soilForms(site), scan = deposits(site,forms), stamps = printForms(forms)
    const tray = ()=>press(stamps,size,size,-1,-1,192,192,false)
    const green = tray(), all = tray()
    scan(-1.18,-1.18,1.18,1.18,p=>{
      all.stamp(p)
      if (p.kind==='grass' || p.kind==='turf' || p.kind==='clover') green.stamp(p)
    },{fines:false})
    let living = 0, bare = 0
    const sample = {}
    for (let j=0; j<size; j++) for (let i=0; i<size; i++) {
      const k = 4*(i+size*j)+3
      site.read((i+.5)/192-1,(j+.5)/192-1,sample)
      living+=green.color[k]/255
      bare+=(1-all.color[k]/255)*(1-sample.moss)
    }
    const area = size*size
    assert.ok(living/area>.83 && bare/area>.02 && bare/area<.105)
    for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
  }
  const mown = createMeadowSoil({size:[1,1]})
  const mats = mown.group.children.filter(m=>m.name.startsWith('soil turf '))
  assert.ok(mats.length>0)
  for (const mesh of mats) {
    // All depth winners must belong to a real blade. A cutout disc
    // can survive alpha testing even if its finest mip looks sparse.
    const {builder} = build(mesh)
    const maps = builder.getBindings().flatMap(g=>g.bindings).filter(b=>b.isSampledTexture)
    assert.ok(!mesh.material.maskNode && maps.every(b=>b.texture.name!=='Cut turf'))
    const {position:p} = mesh.geometry.attributes
    const ix = mesh.geometry.index.array
    assert.ok(p.count>=250 && ix.length%9===0)
    for (let k=0; k<ix.length; k+=9) {
      const first = ix[k]
      for (let i=0; i<9; i++) assert.ok(ix[k+i]>=first && ix[k+i]<first+5)
      const width = Math.hypot(p.getX(first)-p.getX(first+1),p.getZ(first)-p.getZ(first+1))
      assert.ok(width*.124*.86>=.002 && width*.148*1.03<=.0041)
    }
  }
  mown.dispose()
})

test('meadow stands turn dry on shoulders and follow the mower only in short grass', () => {
  for (const cut of ['mown','long']) {
    const site = soilSite('meadow',{cut,size:[16,16]})
    // Compare 5 cm and 1 m within the stand, then follow one metre
    // of the return pass along and across the actual cut direction.
    let near = 0, away = 0, along = 0, across = 0, dry = 0, wet = 0, full = 0, points = 0
    for (let i=-30; i<=30; i++) for (let j=-30; j<=30; j++) {
      const x = i/5, z = j/5
      const p = site.read(x,z,{}), q = site.read(x+.8,z-.6,{})
      near+=Math.abs(site.read(x+.05,z,{}).species-p.species)
      away+=Math.abs(q.species-p.species)
      across+=Math.abs(q.lay-p.lay)
      along+=Math.abs(site.read(x+.6,z+.8,{}).lay-p.lay)
      if (Math.abs(p.lay)>.95) full++
      // Any parallel row sees the same return pass. Moving one full
      // working width reverses the lean, even at the blended boundary.
      assert.ok(Math.abs(p.lay+site.read(x+1.82*.8,z-1.82*.6,{}).lay)<.02)
      if (p.cured>.65) dry++
      if (p.damp>.7) { wet++; assert.ok(p.cured<.04) }
      points++
    }
    assert.ok(near<.2*away && away>.05*points && dry>.05*points && wet>5)
    assert.ok(site.long ? full===0 : full>.65*points && full<.87*points)
    assert.ok(site.long ? across===0 && along===0 : across>.6*points && across>100*along)
    const forms = soilForms(site)
    let facing = 0, blades = 0
    const scan = deposits(site,forms)
    if (!site.long) {
      // In uniform habitat changing the random cell or form must
      // never change the pigment of a patch of lower blades.
      const level = { ...site, read(x,z,out) { return site.read(0,0,out) } }
      const pigments = new Set()
      let mats = 0
      deposits(level,forms)(-1,-1,1,1,p=>{
        if (p.kind!=='turf') return
        pigments.add(p.rgb.join(','))
        mats++
      },{fines:false})
      assert.ok(mats>400 && pigments.size===1)
    }
    scan(-1,-1,1,1,p=>{
      if (p.kind!=='grass') return
      const dot = (.6*p.dx+.8*p.dz)/p.length
      const direction = site.read(p.cx,p.cz,{}).lay
      facing+=direction<0 ? -dot : dot
      blades++
    },{grassOnly:true})
    assert.ok(blades>500 && (site.long ? Math.abs(facing)<.1*blades : facing>.75*blades))
    for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
  }
})

// Read the first two mips of the generated projection. Use the same
// ground-space phase for the neighbourhood and the climate field.
function sampleMap(image,u,v,c,step=1) {
  const {width:w,height:h,data} = image
  const x = u*w/step-.5, z = v*h/step-.5
  const i = Math.floor(x), j = Math.floor(z), a = x-i, b = z-j
  let sum = 0
  for (let l=0; l<step; l++) for (let r=0; r<step; r++) {
    const k = 4*((j*step+l)*w+i*step+r)+c, dx = 4*step, dz = w*dx
    sum+=(1-b)*((1-a)*data[k]+a*data[k+dx])+b*((1-a)*data[k+dz]+a*data[k+dz+dx])
  }
  return sum/(step*step)
}

test('woodland drifts break the exposed root stencil and follow the low ground', () => {
  let summer
  for (const season of ['summer','autumn']) {
    const site = soilSite('beech',{season,size:[20,12]})
    const { cover,contour } = woodlandCover(site)
    let roots = 0, onRoot = 0, moss = 0, sheltered = 0, shared = 0
    let deep = 0, ridge = 0, low = 0, high = 0
    for (let k=0; k<cover.length; k+=4) {
      const green = cover[k]>140, root = site.ground[k]>180
      assert.ok(Number.isFinite(contour[k/4]))
      if (root) { roots++; onRoot+=green }
      if (green) {
        moss++
        if (summer && summer[k]>140) shared++
        if (site.climate[k+1]>139 || site.ground[k+1]>50 ||
            site.ground[k]>50 || site.ground[k+2]>130) sheltered++
      }
      if (cover[k+3]>185) { low++; deep+=cover[k+2] }
      if (cover[k+3]<42) { high++; ridge+=cover[k+2] }
    }
    const area = 4*moss/cover.length
    assert.ok(area>.01 && area<.08 && sheltered>.9*moss)
    assert.ok(roots>100 && onRoot<.4*roots && deep/low>1.8*ridge/high)
    if (summer) assert.ok(shared>.3*moss && shared<.85*moss)
    summer = cover
  }
  // An authored feature must stay in the supplied position at every range.
  const authored = soilSite('beech',{size:[3,3],outcrops:[{kind:'stone',centre:[0,0],radius:.12}]})
  assert.ok(!authored.fall)
})

test('the uncut field has metre-scale stands, damp swales and flattened foot traffic', () => {
  const bed = soilSite('meadow',{cut:'long',size:[26,16]})
  let wet = 0, worn = 0, near = 0, far = 0, n = 0
  const p = {}, q = {}
  for (let j=-54; j<54; j++) for (let i=-96; i<96; i++) {
    const x = i/8, z = j/8
    bed.read(x,z,p)
    wet+=p.swale>.65
    worn+=p.trail>.5
    near+=Math.abs(bed.read(x+1,z,q).variety-p.variety)
    far+=Math.abs(bed.read(x+(x<0 ? 6 : -6),z,q).variety-p.variety)
    n++
  }
  assert.ok(wet/n>.04 && wet/n<.4 && worn/n>.01 && worn/n<.08)
  assert.ok(near/n>.025 && far>2*near)
  const forms = soilForms(bed)
  let path = 0, bank = 0, a = 0, b = 0
  deposits(bed,forms)(-7,-4,7,4,t=>{
    if (t.kind!=='tillers') return
    bed.read(t.cx,t.cz,p)
    if (p.trail>.62) { path+=t.curl; a++ }
    if (p.trail<.05) { bank+=t.curl; b++ }
  },{grassOnly:true})
  assert.ok(a>100 && b>1000 && path/a<.5*bank/b)
  for (const f of forms) { f.shape.dispose(); f.fine?.dispose() }
})

test('survey filtering limits isolated reversals and keeps steps, slopes and coverage', () => {
  const size = 17, data = new Uint8ClampedArray(size*size*4)
  const offset = (x,z)=>4*(x+size*z)
  for (let z=0; z<size; z++) for (let x=0; x<size; x++) {
    const p = offset(x,z), value = (x<8 ? 25 : 89)+z
    data.set([value,value+8,value-9,(17*x+z)%256],p)
  }
  const dark = offset(11,5), bright = offset(4,8)
  data.fill(0,dark,dark+3)
  data.fill(210,bright,bright+3)
  const old = data.slice()
  limitPeaks(data,size,size)
  assert.ok(data[dark]>38 && data[dark]<89 && data[bright]>34 && data[bright]<85)
  for (let k=0; k<data.length; k+=4) {
    assert.ok(data[k+3]===old[k+3])
    if (k===dark || k===bright) continue
    for (let c=0; c<3; c++) assert.ok(data[k+c]===old[k+c])
  }
})

test('filtered surveys preserve centimetre structure and move continuously through a pixel', () => {
  // A diffuse patch in the actual study light. The capture meter
  // includes the additional specular and contact response.
  for (const variant of ['summer','autumn','mown','long']) {
    const wood = variant==='summer' || variant==='autumn'
    const study = soilStudy(wood ? 'beech' : 'meadow',variant,{size:3})
    study.pose('far')
    const {builder,fragment} = build(study.ground.mesh)
    const maps = builder.getBindings().flatMap(g=>g.bindings).filter(b=>b.isSampledTexture)
    const find = name=>maps.find(m=>m.texture.name.startsWith(name))
    const fitted = find('Projected ground'), local = find('Survey neighbourhood')
    const ground = wood ? find('Woodland drifts') : fitted
    const climate = find('Sun, pore').texture.image
    const taps = map=>fragment.match(new RegExp('textureSampleGrad\\(\\s*'+map.name+'\\s*,','g'))?.length
    assert.ok(taps(ground)===1 && taps(fitted)===1 && taps(local)===1)
    // All the way down to the 3 texels/m mip, a bilinear sample at
    // the centre covers exactly four equally sized source texels.
    const {width,height} = ground.texture.image
    assert.ok(width%32===0 && height%32===0)
    const [sky,key] = study.scene.children.filter(c=>c.isLight)
    const sun = key.intensity*key.position.y/key.position.length()
    const {fine,detail,transmission} = surveyFilter({wood,autumn:variant==='autumn',long:variant==='long'})
    const fp = 60*Math.tan(study.camera.fov*Math.PI/360)/1440
    const mip = Math.log2(fine*fp*96)
    assert.ok(mip>0 && mip<1)
    const rgb = new Color(), pixels = new Uint8ClampedArray(32*32*4)
    let change = 0, contrast = 0, jumps = 0, reversal = 0
    function sample(x,z) {
      const u = .5+x/3, v = .5+z/3
      const area = c=>sampleMap(local.texture.image,u,v,c)
      const climateAt = c=>sampleMap(climate,.5+32*x/climate.width,.5+32*z/climate.height,c)/255
      const image = ground.texture.image
      const read = c=>(1-mip)*sampleMap(image,u,v,c)+mip*sampleMap(image,u,v,c,2)
      const tips = transmission && smooth(.15,.64,read(3)/255)
      const channel = c=>{
        const base = read(c)
        if (wood) return base/reflectanceScale
        const tint = transmission ? 1+tips*(transmission[c]-1) : 1
        return Math.max(.45*base,base+(base-area(c))*detail)*area(3)*tint/(128*reflectanceScale)
      }
      const irradiance = (1-climateAt(3))*sky.intensity+climateAt(0)*sun
      const wet = 1-(wood ? .37 : .22)*(1-Math.exp(-3.1*climateAt(1)))
      rgb.setRGB(channel(0),channel(1),channel(2))
        .multiplyScalar(wet*irradiance*photoExposure/Math.PI).convertLinearToSRGB()
      return 255*(.2126*rgb.r+.7152*rgb.g+.0722*rgb.b)
    }
    for (let j=-16,k=0; j<16; j++) for (let i=-16; i<16; i++,k+=4) {
      const x = i*.0591, z = j*.0613
      const y = sample(x,z)
      pixels.set([255*rgb.r,255*rgb.g,255*rgb.b,255],k)
      const tiny = Math.abs(sample(x+fp/32,z)-y)
      change+=tiny*tiny
      contrast+=(sample(x+2*fp,z)-y)**2
      if (tiny>8) jumps++
      // A pan over an isolated texel can reverse direction at its peak.
      // Centre the pixel on that worst phase, then move along both axes.
      const u = (5*i+.5)/96, v = (5*j+.5)/96, centre = sample(u,v)
      for (const [du,dv] of [[fp/4,0],[0,fp/4]]) {
        const a = sample(u-du,v-dv), b = sample(u+du,v+dv)
        reversal = Math.max(reversal,centre-Math.max(a,b),Math.min(a,b)-centre)
      }
    }
    const stats = photoColour(pixels)
    if (variant==='summer') assert.ok(stats.saturation>=.25 && stats.hue>=20 && stats.hue<=35)
    if (!wood) assert.ok(stats.hue>=75 && stats.hue<=95)
    assert.ok(stats.dark===0 && stats.clipped<.01)
    assert.ok(Math.sqrt(contrast/1024)>9 && Math.sqrt(change/1024)<1 && jumps===0)
    assert.ok(reversal<16)
    study.dispose()
  }
})
