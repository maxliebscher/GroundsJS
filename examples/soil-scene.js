// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Load just the soil code and mark compilation and first draw separately.
import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3 } from 'three'
import { floor, grainMaps, soilKit } from '../src/nodes/soil.js'
import { surveyStamps } from '../src/soil/print.js'
import { loadGround } from '../src/worker.js'
import { take } from '../src/prepared.js'
import { driftRange } from '../src/soil/pieces.js'
import { studyWindow } from './soil-window.js'

const details = {
  autumn: { x:-1.08, z:1.07, run:.34, lens:34, yaw:.12 },
  summer: { x:-1.024, z:1.432, run:.44, lens:36, yaw:-.90 },
  mown: { x:.38, z:-.50, run:.345, lens:32, yaw:.33 },
  long: { x:.34, z:.11, run:.41, lens:32, yaw:-.22 }
}

function bedOptions(kind,variant,{ seed=41, wetness=0, size=36, drought=false }) {
  const options = { seed, size:[size,size], wetness }
  return kind==='beech' ? { ...options, season:variant } : { ...options, cut:variant, drought }
}

export function soilStudy(kind,variant,settings={}) {
  const ground = floor(kind,bedOptions(kind,variant,settings),settings.trace)
  return compose(kind,variant,ground,settings.trace)
}

export async function loadSoilStudy(kind,variant,settings={}) {
  const {trace,createWorker,onFallback} = settings
  const options = bedOptions(kind,variant,settings)
  trace?.begin('build')
  const kit = soilKit(kind,options,trace)
  const initial = studyWindow(kind,variant,settings)
  const stamps = createWorker && surveyStamps(kit.stamps,options.size)
  let disposed = false
  function build(window) {
    function restore() {
      const recorded = take('soil trace')
      if (recorded) trace?.merge(recorded)
      if (!disposed) return floor(kind,options,trace,{...kit,window})
    }
    const input = {kind,options,stamps,window}
    const pending = createWorker ? loadGround(restore,value=>value,{input,createWorker,onFallback})
      : Promise.resolve().then(restore)
    if (window?.view!=='far') kit.textures ??= grainMaps(kind,options,trace)
    return pending
  }
  let parked
  const study = compose(kind,variant,await build(initial),trace)
  study.window = initial
  study.setWetness = value=>{
    study.ground.setWetness(value)
    options.wetness = value
  }
  study.dispose = ()=>{
    if (disposed) return
    disposed = true
    study.ground.dispose()
    parked?.ground.dispose()
    kit.dispose()
  }
  // An orbit can look past the initial photograph. Expand only when
  // needed and retain the shapes, stencils and fine textures across views.
  function activate(next,window) {
    const previous = {ground:study.ground,window:study.window}
    previous.ground.group.removeFromParent()
    if (parked?.ground===next) parked = undefined
    if (window && (window.view==='far')!==(previous.window.view==='far')) {
      parked?.ground.dispose()
      parked = previous
    } else {
      previous.ground.dispose()
      if (!window) { parked?.ground.dispose(); parked = undefined }
    }
    next.setWetness(options.wetness)
    study.scene.add(next.group)
    study.ground = next
    study.window = window
  }
  const ray = new Vector3()
  let expanding
  study.ensure = ()=>{
    if (disposed || !study.window) return
    if (expanding) return expanding
    const {camera,ground,window} = study
    camera.updateMatrixWorld()
    const {min,max} = ground.mesh.geometry.boundingBox
    let x = 0, z = 0, reach = 0
    for (const u of [-1,1]) for (const v of [-1,1]) {
      ray.set(u,v,.5).unproject(camera).sub(camera.position)
      if (ray.y>=0) { x = Infinity; break }
      ray.multiplyScalar((min.y-.02-camera.position.y)/ray.y)
      reach = Math.max(reach,Math.hypot(ray.x,ray.z,.5*ray.y))
      x = Math.max(x,Math.abs(camera.position.x+ray.x)+.75)
      z = Math.max(z,Math.abs(camera.position.z+ray.z)+.75)
    }
    const needsDrifts = kind==='beech' && reach>driftRange[0]
    const high = camera.position.y-max.y>=28
    const fits = w=>2*x<=w.size[0] && 2*z<=w.size[1] &&
      (w.view==='far' ? high : !needsDrifts || w.drifts)
    if (fits(window)) return
    if (parked && fits(parked.window)) {
      activate(parked.ground,parked.window)
      return
    }
    const next = ['close','eye','far'].map(view=>studyWindow(kind,variant,
      {...settings,view,aspect:camera.aspect})).find(fits)
    expanding = build(next).then(ground=>{
      if (ground) activate(ground,next)
    }).finally(()=>{expanding = undefined})
    return expanding
  }
  return study
}

function compose(kind,variant,ground,trace) {
  const wood = kind==='beech', scene = new Scene()
  const camera = new PerspectiveCamera(38,16/9,.013,95)
  const target = new Vector3()
  scene.background = new Color(0x353535)
  // Daylight white in linear sRGB. Meter a diffuse grey card on level
  // ground under the average opening. Project the key onto that plane.
  const key = wood ? .76 : .41
  const opening = wood ? (variant==='summer' ? .16 : .25) : 1
  const sky = new HemisphereLight(0xffffff,0x999999,Math.PI*(1-opening*key))
  const sun = new DirectionalLight(0xffffff)
  sun.position.set(-.83,wood ? .84 : .71,-.53)
  sun.intensity = Math.PI*key*sun.position.length()/sun.position.y
  scene.add(ground.group,sky,sun)
  const shots = {
    close: { height:.30, ...details[variant ?? (wood ? 'autumn' : 'mown')] },
    eye: { height:1.60, x:.15, z:-.5, run:1.87, lens:43, yaw:-.21 },
    far: { height:30, x:0, z:0, run:0, lens:26, yaw:0 }
  }
  let shot = shots.close
  function resize(aspect) {
    camera.aspect = aspect
    // Keep the 30 m view inside the bed, including on an ultrawide display.
    const max = shot===shots.far ? 50 : 92
    camera.fov = Math.min(shot.lens,360/Math.PI*Math.atan(Math.tan(max*Math.PI/360)/aspect))
    camera.updateProjectionMatrix()
  }
  function pose(name) {
    shot = shots[name] ?? shots.close
    const { run,height,yaw,x,z } = shot
    const cx = x+run*Math.sin(yaw), cz = z+run*Math.cos(yaw)
    const {ground} = study
    target.set(x,(ground.at(x,z)??0)+(wood ? .012 : .004),z)
    camera.position.set(cx,(ground.at(cx,cz)??0)+height,cz)
    // Avoid the parallel up-vector singularity in a true nadir shot.
    if (run===0) camera.up.set(0,0,-1)
    camera.lookAt(target)
    camera.up.set(0,1,0)
    resize(camera.aspect)
    camera.updateMatrixWorld()
  }
  const study = {scene,camera,target,ground,pose,resize,trace,dispose:()=>ground.dispose()}
  pose('close')
  return study
}

// A preset can reveal meshes missed by an earlier compile. Coalesce
// input while compilation is in flight. Publish only the latest camera
// after its rendered frame has had a chance to reach the compositor.
export function soilFrames(renderer,study,signals,host=globalThis) {
  const { scene, camera, trace } = study
  const compiled = new WeakSet()
  let next = -Infinity, pending = 0, paint = 0
  let busy = false, dirty = false, stopped = false

  function request() {
    if (stopped) return
    signals.clear()
    if (paint) host.cancelAnimationFrame(paint)
    paint = 0
    dirty = true
    if (!pending && !busy) pending = host.requestAnimationFrame(frame)
  }

  async function frame(now) {
    if (stopped) return
    if (now<next) {
      pending = host.requestAnimationFrame(frame)
      return
    }
    next = now+1000/60-.25
    pending = 0
    busy = true
    dirty = false
    try {
      const pendingBed = study.ensure?.()
      if (pendingBed) await pendingBed
      if (dirty || stopped) return
      const {ground} = study
      ground.update(camera)
      const fresh = ground.group.children.filter(m=>m.visible && !compiled.has(m.geometry ?? m))
      if (fresh.length) {
        trace?.begin('compile')
        await renderer.compileAsync(scene,camera)
        trace?.end('compile')
        for (const mesh of fresh) compiled.add(mesh.geometry ?? mesh)
      }
      if (dirty || stopped) return
      trace?.begin('first draw')
      renderer.render(scene,camera)
      const submitted = trace?.end('first draw')
      signals.drawn(submitted)
      paint = host.requestAnimationFrame(()=>{
        paint = 0
        if (!dirty && !stopped) signals.ready()
      })
    } catch (error) {
      if (!stopped) signals.fail(error)
    } finally {
      busy = false
      if (dirty && !stopped) request()
    }
  }

  function stop() {
    stopped = true
    if (pending) host.cancelAnimationFrame(pending)
    if (paint) host.cancelAnimationFrame(paint)
    signals.clear()
  }
  return { request, stop }
}

// Opt-in only. Resolve after every draw. Three reports the sum of render
// passes for the latest frame in a resolve, not a series of frame times.
// Warm-ups also drain the timestamp from the on-demand capture itself.
export function soilTimer(renderer,study,publish,host=globalThis) {
  const available = renderer.hasFeature('timestamp-query')
  let run = null, pending = 0, busy = false, next = -Infinity

  function cancel() {
    run = null
    if (pending) host.cancelAnimationFrame(pending)
    pending = 0
  }

  function schedule() {
    if (run && !pending && !busy) pending = host.requestAnimationFrame(frame)
  }

  function start() {
    cancel()
    if (!available) return publish(null)
    run = { warm:6, attempts:0, samples:[] }
    schedule()
  }

  async function frame(now) {
    pending = 0
    const current = run
    if (!current) return
    if (now<next) return schedule()
    next = now+1000/60-.25
    busy = true
    try {
      renderer.render(study.scene,study.camera)
      const ms = await renderer.resolveTimestampsAsync('render')
      if (current!==run) return
      if (current.warm>0) {
        current.warm--
        return
      }
      const { samples } = current
      if (Number.isFinite(ms) && ms>0) samples.push(ms)
      current.attempts++
      if (samples.length===31) {
        run = null
        samples.sort((a,b)=>a-b)
        publish(samples[15])
      } else if (current.attempts>=62) {
        run = null
        publish(null)
      }
    } catch (error) {
      if (current===run) {
        run = null
        publish(null,error)
      }
    } finally {
      busy = false
      schedule()
    }
  }

  return {start,cancel}
}

// A fixed photographic exposure keeps the four materials comparable.
// Three applies the linear tone mapper before its single sRGB conversion.
export const photoExposure = 2

// Measure the mean of the delivered 8-bit picture, including shadow,
// specular light, clipping and output transfer. Hue is in degrees. The
// two saturation conventions differ considerably on dark photographs.
export function photoColour(rgba) {
  let r = 0, g = 0, b = 0, n = 0, square = 0, dark = 0, clipped = 0
  for (let k=0; k<rgba.length; k+=4) {
    if (!rgba[k+3]) continue
    const a = rgba[k], c = rgba[k+1], d = rgba[k+2]
    r+=a; g+=c; b+=d; n++
    const y = .2126*a+.7152*c+.0722*d
    square+=y*y
    if (y<23) dark++
    if (Math.max(a,c,d)===255) clipped++
  }
  if (!n) throw new Error('Empty soil photograph')
  r/=n; g/=n; b/=n
  const hi = Math.max(r,g,b), lo = Math.min(r,g,b), chroma = hi-lo
  const h = !chroma ? 0 : r===hi ? (g-b)/chroma : g===hi ? 2+(b-r)/chroma : 4+(r-g)/chroma
  const mean = .2126*r+.7152*g+.0722*b
  return { rgb:[r,g,b],hue:(h*60+360)%360,
    saturation:chroma ? chroma/(255-Math.abs(hi+lo-255)) : 0,
    hsv:hi ? chroma/hi : 0, mean, variance:Math.max(0,square/n-mean*mean),
    dark:dark/n, clipped:clipped/n }
}
