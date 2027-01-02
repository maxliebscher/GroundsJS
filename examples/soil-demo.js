// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Report load stages separately from the optional GPU sample run.
// Render on demand. A clean URL makes a photograph reproducible without
// a visible HUD. The two pages share controls and the same camera heights.
import { LinearToneMapping, WebGPURenderer } from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { soilTrace } from './soil-load.js'
import { photoColour, photoExposure, loadSoilStudy, soilFrames, soilTimer } from './soil-scene.js'

const canvas = document.querySelector('canvas'), panel = document.querySelector('nav')
const message = document.querySelector('#message'), wet = document.querySelector('#wet')
const params = new URLSearchParams(location.search)
const kind = document.documentElement.dataset.bed, wood = kind==='beech'
const key = wood ? 'season' : 'cut', views = ['close','eye','far']
const variant = wood ? (params.get(key)==='summer' ? 'summer' : 'autumn') :
  (params.get(key)==='long' ? 'long' : 'mown')
const view = views.includes(params.get('view')) ? params.get('view') : 'close'
const measure = params.get('gpu')==='1'
const seed = params.has('seed') && Number.isSafeInteger(+params.get('seed')) ? +params.get('seed') : 41
wet.value = Math.max(0,Math.min(1,Number(params.get('wet'))||0))
function url() { return location.pathname+(params.size ? '?'+params : '') }
function fail(error) {
  message.hidden = false
  message.textContent = 'Could not draw the ground. '+error.message
  console.error(error)
}

async function start() {
  const trace = soilTrace(performance)
  trace.begin('renderer')
  const renderer = new WebGPURenderer({
    canvas,antialias:false,forceWebGL:params.get('backend')==='webgl',trackTimestamp:measure
  })
  renderer.toneMapping = LinearToneMapping
  renderer.toneMappingExposure = photoExposure
  const init = renderer.init().then(()=>trace.end('renderer'))
  const pending = loadSoilStudy(kind,variant,{
    trace,seed,view,aspect:measure ? 16/9 : innerWidth/innerHeight,
    wetness:+wet.value,drought:params.get('drought')==='1',
    createWorker:()=>new Worker(new URL('./soil-worker.js',import.meta.url),{type:'module'}),
    onFallback:error=>console.warn('Preparing soil on the page',error)
  })
  const [study] = await Promise.all([pending,init])
  if (measure) canvas.style.objectFit = 'contain'
  document.querySelector('#fallback').hidden = !!renderer.backend.isWebGPUBackend
  const {camera} = study
  const controls = new OrbitControls(camera,canvas)
  controls.enablePan = false
  controls.minDistance = .22
  controls.maxDistance = 31
  controls.zoomToCursor = false
  const image = params.get('meter')==='1' ? document.createElement('canvas') : null
  const meter = image?.getContext('2d',{willReadFrequently:true})
  const timer = measure && soilTimer(renderer,study,(ms,error)=>{
    const api = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2'
    const label = [kind,variant,params.get('view'),api,canvas.width+'×'+canvas.height].join(' ')
    canvas.dataset.gpuMs = ms===null ? 'unavailable' : ms.toFixed(3)
    if (ms===null) console.warn(label+' GPU timestamps unavailable',error ?? '')
    else console.info(label+' median GPU '+canvas.dataset.gpuMs+' ms (31 draws)')
  })
  let firstPicture
  const {request:draw,stop} = soilFrames(renderer,study,{
    clear() {
      if (timer) timer.cancel()
      delete canvas.dataset.gpuMs
      delete document.documentElement.dataset.ready
      delete canvas.dataset.ready
      delete canvas.dataset.colour
    },
    drawn(submitted) {
      firstPicture ??= submitted
      // Read only on explicit request. Copy while the swap-chain image
      // is still available, in the same task as the draw.
      if (meter) {
        if (image.width!==canvas.width) image.width = canvas.width
        if (image.height!==canvas.height) image.height = canvas.height
        meter.drawImage(canvas,0,0)
        const pixels = meter.getImageData(0,0,image.width,image.height)
        canvas.dataset.colour = JSON.stringify(photoColour(pixels.data))
      }
      message.hidden = true
      panel.hidden = params.has('clean') && params.get('clean')!=='0'
    },
    ready() {
      if (!canvas.dataset.load) {
        const ready = performance.mark('soil:ready').startTime
        const {ms} = trace.finish()
        ms.firstPicture = +firstPicture.toFixed(2)
        ms.navigation = +ready.toFixed(2)
        canvas.dataset.load = JSON.stringify(ms)
        console.info(kind,variant,params.get('view'),'load (ms)',ms)
      }
      canvas.dataset.ready = variant+'-'+params.get('view')
      document.documentElement.dataset.ready = 'yes'
      if (timer) timer.start()
    },
    fail
  })
  function resize() {
    const w = measure ? 2560 : innerWidth, h = measure ? 1440 : innerHeight
    renderer.setPixelRatio(measure ? 1 : Math.min(2,devicePixelRatio))
    renderer.setSize(w,h,false)
    study.resize(w/h)
    draw()
  }
  function select(name) {
    study.pose(name)
    controls.target.copy(study.target)
    controls.maxPolarAngle = Math.PI*.494
    controls.update()
    for (const el of panel.querySelectorAll('[data-view]'))
      el.setAttribute('aria-pressed',String(name===el.dataset.view))
    params.set('view',name)
    history.replaceState(null,'',url())
    draw()
  }
  function toggle() {
    panel.hidden = !panel.hidden
    if (panel.hidden) params.set('clean','1')
    else params.delete('clean')
    history.replaceState(null,'',url())
  }
  for (const button of panel.querySelectorAll('[data-variant]')) {
    button.setAttribute('aria-pressed',String(button.dataset.variant===variant))
    button.onclick = ()=>{
      if (button.dataset.variant===variant) return
      params.set(key,button.dataset.variant)
      location.assign(url())
    }
  }
  for (const button of panel.querySelectorAll('[data-view]')) button.onclick=()=>select(button.dataset.view)
  document.querySelector('#hide').onclick=toggle
  canvas.ondblclick=toggle
  wet.oninput = ()=>{
    study.setWetness(+wet.value)
    params.set('wet',wet.value)
    history.replaceState(null,'',url())
    draw()
  }
  addEventListener('keydown',e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
    if (e.key.toLowerCase()==='h') toggle()
    if (['1','2','3'].includes(e.key)) select(views[Number(e.key)-1])
  })
  controls.addEventListener('change',draw)
  addEventListener('resize',resize)
  addEventListener('pagehide',event=>{
    if (event.persisted) return
    stop()
    controls.dispose()
    study.dispose()
    renderer.dispose()
  })
  resize()
  select(view)
}
start().catch(fail)
