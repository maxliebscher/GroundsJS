// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {soundtrack} from './sound.js'
import {loadTextures} from '../../src/textures.js'
import {redrawOnRestore} from '../frames.js'
import {stage} from './stage.js'
import {drive} from './drive.js'
import {loadType,titles} from './titles.js'
import {fps,frames,sample,shotAt} from '../../tools/story.mjs'

const $=id=>document.getElementById(id)
const params=new URLSearchParams(location.search), clean=params.has('clean')
const film=window.film, main=document.querySelector('main')
// Changed startup to gate every frame, including direct seeks, on Inter Tight.
const [textures]=await Promise.all([loadTextures(),loadType()]).catch(error=>{
  film.failure=error.message
  $('problem').textContent=film.failure
  $('problem').hidden=false
  throw error
})
const view=stage($('view'),textures), title=titles($('type'))
view.renderer.debug.onShaderError=(gl,program,v,f)=>{
  film.failure=[gl.getShaderInfoLog(v),gl.getShaderInfoLog(f),gl.getProgramInfoLog(program)].join(' ')
  throw Error(film.failure)
}
document.body.classList.toggle('clean',clean)
$('controls').hidden=clean
let queued=null
let running=!clean&&!params.has('t')&&!matchMedia('(prefers-reduced-motion: reduce)').matches
let position=Math.min(frames-1,Math.max(0,Math.round((Number(params.get('t'))||0)*fps)))
let live=null, last=0, raf=0, drawn=-1, state, timer
const sound=soundtrack(()=>({running,position,live}),updateButtons)
// Queue a single pair at a time. Direct frame requests stay synchronous and
// build exactly the geometry in view, independent of this playback prefetch.
let preparing=false, complete=false
function prepareCourse() {
  if(preparing||complete||!running||document.hidden) return
  preparing=true
  const build=async()=>{
    try {
      if(!running||document.hidden) return
      complete=!(await view.prepareCourse())
    } catch(error) {
      film.failure=error.message
      complete=true
    } finally { preparing=false }
    if(!complete) setTimeout(prepareCourse,78)
  }
  if(window.requestIdleCallback) requestIdleCallback(build,{timeout:255})
  else setTimeout(build,100)
}
function paint(q) {
  state=q
  view.draw(q)
  title(q)
  if(running&&queued!==q.shot) {
    queued=q.shot
    prepareCourse()
    const prepare=()=>{
      if(!running||document.hidden||state?.shot!==q.shot) {queued=null; return}
      view.prepareNext(q.shot)
    }
    if(window.requestIdleCallback) requestIdleCallback(prepare,{timeout:550})
    else setTimeout(prepare,130)
  }
}
function at(frame) {
  const shot=shotAt(frame)
  return sample(shot.name,frame-shot.from)
}
function resize() {
  const ratio=Math.min(devicePixelRatio,1920/Math.max(1,main.clientWidth,main.clientHeight))
  const w=Math.max(1,Math.round(main.clientWidth*ratio)),h=Math.max(1,Math.round(main.clientHeight*ratio))
  view.resize(w,h)
  $('type').width=w
  $('type').height=h
  if(state) paint(state)
}
function updateButtons() {
  $('play').hidden=!!live
  $('play').textContent=running?'Pause':'Play'
  $('drive').hidden=!!live
  $('hint').hidden=!live
  $('sound').textContent=sound.label()
  $('sound').setAttribute('aria-pressed',String(sound.active()))
}
function wake() {
  if(!raf&&!document.hidden) raf=requestAnimationFrame(step)
}
function step(now) {
  raf=0
  if(document.hidden||(!live&&!running)) return
  if(last&&now-last<1000/fps-.6) return wake()
  const dt=last?(now-last)/1000:0
  last=now
  if(live) {
    const q=live.update(Math.min(dt,.052))
    paint(q)
    sound.contacts(q,drawn)
    drawn=q.frame
    if(q.active) wake()
    else last=0
  } else {
    position=sound.frame()??position+dt*fps
    if(position>=frames) return takeControl()
    const frame=Math.floor(position)
    if(frame!==drawn){
      const q=at(frame)
      paint(q)
      drawn=frame
    }
    wake()
  }
}
function setMode(mode) {
  live=mode
  main.setAttribute('aria-label',live?'Drive the ball':document.title)
  state=null
  document.body.classList.toggle('driving',!!live)
  resize()
}
function takeControl() {
  setMode(drive(view.trackHeight))
  running=false
  last=0
  drawn=-1
  sound.sync()
  updateButtons()
  document.body.classList.remove('quiet')
  wake()
}
function reveal() {
  document.body.classList.remove('quiet')
  clearTimeout(timer)
  timer=setTimeout(()=>document.body.classList.toggle('quiet',running),2100)
}
$('drive').onclick=takeControl
$('play').onclick=()=>{
  running=!running
  last=0
  sound.sync()
  updateButtons()
  reveal()
  wake()
}
$('replay').onclick=()=>{
  if(live) setMode(null)
  running=true
  position=last=0
  drawn=-1
  sound.sync()
  updateButtons()
  reveal()
  wake()
}
$('sound').onclick=()=>{sound.toggle();reveal()}
let origin
main.onpointerdown=e=>{
  reveal()
  if(!live) return
  main.setPointerCapture(e.pointerId)
  origin=e
}
window.addEventListener('pointermove',e=>{
  if(!live) return reveal()
  if(!origin) return
  const scale=Math.min(92,main.clientWidth*.17)
  live.pointer.x=(e.clientX-origin.clientX)/scale
  live.pointer.z=(e.clientY-origin.clientY)/scale
  wake()
})
main.onlostpointercapture=()=>{
  origin=null
  if(live) live.pointer.x=live.pointer.z=0
}
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey) return
  if(live&&['w','a','s','d'].includes(e.key.toLowerCase())) {
    live.keys.add(e.key.toLowerCase())
    wake()
  } else if(!live&&e.code==='Space'&&e.target===document.body) {
    e.preventDefault()
    $('play').click()
  }
})
window.addEventListener('keyup',e=>live?.keys.delete(e.key.toLowerCase()))
window.addEventListener('blur',()=>{
  live?.keys.clear()
  origin=null
  if(live) live.pointer.x=live.pointer.z=0
})
document.addEventListener('visibilitychange',()=>{
  last=0
  sound.sync()
  if(!document.hidden) wake()
})
window.addEventListener('resize',resize)
redrawOnRestore(view.renderer,()=>{view.restore();if(state) paint(state)})
film.draw=(name,frame,count)=>{
  running=false
  if(live) setMode(null)
  const q=sample(name,frame,count)
  drawn=position=q.frame
  sound.sync()
  paint(q)
  updateButtons()
}
if(params.has('drive')&&!clean) {
  takeControl()
  paint(live.update(0))
} else {
  resize()
  paint(at(position))
  updateButtons()
  if(running) {reveal();wake()}
}
film.ready=true
