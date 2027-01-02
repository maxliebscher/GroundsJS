// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Frames and audio cues are zero-based. All distances are in metres.
export const fps=60, radius=.0335
// id selects the material program. It is independent of shot order.
const edit=[
  ['snow',420,'snow',.041,0],
  ['mud',180,'ironMud',.039,1],
  ['grove',240,'forestFloor',.011,4],
  ['rain',210,'cobbles',.002,7],
  ['thaw',240,'slush',.029,15],
  ['dune',180,'duneTrail',.043,10],
  ['run',1170,'forestFloor',.024,14],
  ['clay',180,'crackedClay',.011,6],
  ['track',450,'cartTrack',.039,9],
  ['pack',600,'snow',.038,12]
]
let cursor=0
export const shots=edit.map(([name,frames,surface,depth,id],order)=>{
  const shot={name,id,order,from:cursor,frames,surface,depth}
  cursor+=frames
  return shot
})
export const frames=cursor,seconds=frames/fps
export const cue=name=>shots.find(s=>s.name===name).from
export const shotAt=frame=>shots.find(s=>frame<s.from+s.frames)??shots.at(-1)
export const clamp=x=>Math.max(0,Math.min(1,x))
export function ease(a,b,x) {
  const t=clamp((x-a)/(b-a))
  return t*t*(3-2*t)
}
export const mix=(a,b,t)=>a+(b-a)*t

export const snowBeats={release:16,hit:36,roll:48,shoe:180,paw:264}
export const snowDescent=s=>ease(snowBeats.roll,snowBeats.shoe,s*fps)
export const splash=cue('rain')+90
export const thawProgress=s=>ease(.5,3.5,s)
export const meltDepth=s=>.047*thawProgress(s)
export const meshProgress=s=>ease(.5,1.05,s)-ease(1.95,2.5,s)
export const trackHolds=[
  {word:'Dry',from:0,to:130},
  {word:'Wet',from:160,to:290},
  {word:'Worn',from:320,to:450}
]
export function trackState(s) {
  const [dry,wet,worn]=trackHolds
  const f=s*fps
  return {
    rain:clamp((f-dry.to)/(wet.from-dry.to)),
    wheel:clamp((f-wet.to)/(worn.from-wet.to))
  }
}

// The complete causeway is always there. Only the ten central pairs get
// close passes. Their neighbours are scenery, with no fictitious footfalls.
const course=[
  ['slush','forestTrack'],['cartTrack','roadSlabs'],['bed','asphalt'],
  ['honeycombRock','aggregate'],['ploughed','polygonSlabs'],
  ['rammedEarth','terrazzo'],['roadAsphalt','duneTrail'],['windCrust','ironMud'],
  ['slateScree','clayRills'],['saltPan','churnedLoam'],
  ['treadPlate','forestFloor'],['parquet','snow'],['romanMosaic','lavaRafts'],
  ['lawn','encaustic'],['cobbles','sand'],['planks','volcanic'],
  ['crackedClay','pebbles'],['puddleIce','zebraCrossing'],['clinker','sown'],
  ['largeTerrazzo','tramJunction'],['wildCobbles','rainPits'],
  ['ruttedIce','tilth'],['desert','ballast'],['brokenAsphalt','washedSilt'],
  ['floorboards','ashStripes'],['dryingPool','pavers'],['oldConcrete','curledMud'],
  ['hotEarth','wadiGravel'],['gravel','slabs']
]
export const pitch=.768, laneWidth=.624, roadLength=course.length*pitch
const first=10, count=10, period=72
export const stations=course.map(([shoe,paw],i)=>{
  const near=i>=first&&i<first+count
  const frame=near?cue('run')+(i-first+.5)*period:null
  return {i,shoe,paw,x:i*pitch,frame,frames:near?period:0}
})
export const closeBeds=stations.filter(s=>s.frame!==null)
export const roadFinish=cue('run')+count*period
export const roadCount={word:stations.length*2+' grounds',from:cue('clay')-150,to:cue('clay')}
export const runPull=frame=>.994*ease(roadFinish,roadCount.from-18,frame)
  +.006*ease(roadCount.from-60,roadCount.to,frame)
// A straight camera rail follows the chord of the middle bend. Ease the
// centre of that bend toward the chord, keeping both outer headlands.
export const railZ=x=>.166*x-2.166
export const roadPhase=x=>x-roadLength*Math.floor(x/roadLength)
export const fairing=p=>ease(4.5,7.23,p)*(1-ease(15.3,18.3,p))
export function roadZ(x) {
  const p=roadPhase(x),a=p*2*Math.PI/roadLength
  return mix(.836*Math.sin(2*a)+.44*Math.sin(a+1),railZ(p),.47*fairing(p))
}
const roadYaw=x=>Math.atan((roadZ(x+.01)-roadZ(x-.01))/.02)
export const wrap=x=>x-roadLength*Math.floor((x+pitch/2)/roadLength)
export function groundAt(x,z) {
  const bed=stations[Math.round(wrap(x)/pitch)]??stations[0]
  return z<roadZ(x)?bed.shoe:bed.paw
}
// The rail advances 0.64 m/s along x. Only the ball brakes.
export const railX=f=>pitch*(first-.5+(Math.min(f,roadFinish)-cue('run'))/period)
// A lane of clear sight behind the taller moss and volcanic lip. Start
// braking on the last pair so the ball comes to rest before the next joint.
const ballLane=x=>roadZ(x)-.287
export function runX(f) {
  const brake=Math.max(0,Math.min(f,roadFinish)-roadFinish+period)
  return railX(f)+.272-.5*pitch*(brake/period)**2
}

// Contact coordinates are in metres, independent of the lens and lettering.
export const packX=12.759479940839793, packZ=.910609504132232
// A longer approach leaves the throw and the snow bed in their original
// coordinates. Keep the 24-frame free flight under normal gravity.
export const approach=30
export const packBeats={rise:210,release:342,land:366,overhead:382,rest:384,fade:395,clear:419}
export const pickupTime=s=>s-approach/fps
function pickup(time) {
  const s=pickupTime(time)
  const lift=ease(.97,1.72,s)
  const shake=Math.sin((s-1.82)*28)*Math.sin(Math.PI*clamp((s-1.82)/.51))**2
  const trot=Math.max(0,s-2.45)
  const run=1.41*(trot-.24*(1-Math.exp(-trot/.24)))
  const sway=Math.sin(trot*8.6)*ease(0,.29,trot)
  return {
    x:packX+.032*shake+.016*sway+run*.27,
    z:packZ-.044*lift-.963*run+.009*shake,
    lift:.354*lift+.014*shake+.019*Math.sin(trot*17.2)*ease(0,.31,trot),r:radius
  }
}

// The pair rounds a bend and walks on past the landing. The ball parts
// company with them, but the cadence of both sets of steps stays intact.
const bend=packBeats.rise/fps, start=pickup(bend)
const entry=-1.297, exit=.121, pace=1.41, turn=exit-entry
function route(s) {
  const t=s-bend, yaw=entry+turn*clamp(t), tail=pace*Math.max(0,t-1)
  return {
    x:start.x+pace/turn*(Math.sin(yaw)-Math.sin(entry))+tail*Math.cos(exit),
    z:start.z+pace/turn*(Math.cos(entry)-Math.cos(yaw))+tail*Math.sin(exit),
    yaw
  }
}
function carried(s) {
  if(s<=bend)return pickup(s)
  const path=route(s),trot=pickupTime(s)-2.45
  const sway=.016*(Math.sin(trot*8.6)-Math.sin((pickupTime(bend)-2.45)*8.6))
  return {x:path.x-sway*Math.sin(path.yaw),z:path.z+sway*Math.cos(path.yaw),
    lift:.354+.019*Math.sin(trot*17.2),r:radius}
}

// Metre coordinates on a level field. +x points right and +z down the page.
const release=carried(packBeats.release/fps)
export const poster={
  x:release.x-.36,z:release.z+.234,width:1.84,
  wordWidth:1.60, left:-.832, baseline:.186
}
export const stop={x:poster.x+poster.left+poster.wordWidth+.056,z:poster.z+poster.baseline-radius}
export function carry(s) {
  const f=s*fps,{release:drop,land,rest}=packBeats
  if(f<=drop)return carried(s)
  if(f>=rest)return {...stop,lift:0,r:radius}
  const t=clamp((f-drop)/(land-drop)),roll=clamp((f-land)/(rest-land))
  // One short lob under gravity. Powder arrests most of the horizontal
  // speed on impact, then the last two centimetres roll to a stop.
  const travel=.966*t+.034*(1-(1-roll)**3)
  const lift=(1-t)*(release.lift+4.905*((land-drop)/fps)**2*t)
  return {x:mix(release.x,stop.x,travel),z:mix(release.z,stop.z,travel),lift,r:radius}
}
export const ballLanding=carry(packBeats.land/fps)
export function settleDepth(s) {
  const t=s*fps-packBeats.land
  return .009*ease(0,4,t)-.0025*ease(4,packBeats.rest-packBeats.land,t)
}

// Short local rolls keep the action on the chosen part of each landscape.
// The ball follows the surface continuously except for the drop and throw.
export function ballAt(frame) {
  const shot=shotAt(frame),f=frame-shot.from,s=f/fps,u=f/(shot.frames-1)
  const roll=(x,z=-.087)=>({x,z,r:radius,lift:0})
  switch(shot.name){
    case 'snow': {
      const {release,hit,roll:land}=snowBeats
      // Preserve horizontal momentum through the flight and one rebound.
      const t=Math.max(s,land/fps),drag=Math.exp(-2.2*t)
      const x=-.198+.178*t+.13*(1-drag)+(s-t)*(.178+.286*drag)
      const fall=(hit-release)**2-Math.max(0,f-release)**2
      const lift=4.905*(f<hit?fall:Math.max(0,(f-hit)*(land-f)))/(fps*fps)
      return {x,z:-.087,lift,r:radius}
    }
    case 'mud': return roll(7.645+.294*s)
    case 'grove': return roll(15.1+.34*s,-.025)
    case 'rain': return roll(18.14+.389*s)
    case 'thaw': return roll(20.64+.217*s)
    case 'dune': return roll(23.67+.421*s)
    case 'run': {
      const x=runX(frame)
      return roll(x,ballLane(x))
    }
    case 'clay': return roll(-.86+1.79*u,.039+.036*Math.sin(u*6))
    case 'track': return roll(-.066+.292*u,-.095+.022*Math.cos(8*u))
    case 'pack': return carry(s)
  }
}

// Transport lives in the ball's local frame. Pick-up is quick, loss is
// gradual, measured in metres so stopping cannot clean a stationary ball.
const transfer={
  snow:[.88,0,0,.13],windCrust:[.59,0,0,.21],slush:[.61,.12,0,.84],
  ironMud:[0,.89,0,.79],churnedLoam:[0,.72,0,.69],cartTrack:[0,.42,0,.39],
  forestFloor:[0,.19,0,.26],forestTrack:[0,.25,0,.33],rainPits:[0,.13,0,.88],
  cobbles:[0,.04,0,.86],puddleIce:[.23,0,0,.76],ruttedIce:[.15,0,0,.67],
  duneTrail:[0,0,.81,.04],sand:[0,0,.85,0],desert:[0,0,.6,.04],
  crackedClay:[0,.04,.22,.06],washedSilt:[0,.18,.36,.78],dryingPool:[0,.18,.08,.54]
}
export function collect(layer,surface,travel) {
  const film=transfer[surface]
  for(let i=0;i<4;i++) {
    const target=film?.[i]??0
    const rate=target>layer[i]?5.6:[1.67,.66,1.28,.72][i]
    layer[i]+=(target-layer[i])*(1-Math.exp(-rate*travel))
  }
  return layer
}
const runLayer=[], groove=[]
let lastX=runX(cue('run'))
for(let f=cue('run'),layer=[0,.074,.76,.14];f<cue('clay');f++){
  const {x,z}=ballAt(f)
  if(f>cue('run')){
    const prior=ballAt(f-1)
    collect(layer,groundAt(x,z),Math.hypot(x-prior.x,z-prior.z))
  }
  runLayer.push(layer.slice())
  while(lastX<x){
    groove.push({x:lastX,z:ballLane(lastX),kind:'roll',side:1,yaw:roadYaw(lastX),size:.55,frame:f-5,force:.16})
    lastX+=.012
  }
}
function coating(shot,f,s) {
  switch(shot.name){
    case 'snow': return [ease(snowBeats.hit/fps,1.3,s),0,0,.13]
    case 'mud': return [1-ease(0,1.45,s),.85*ease(.05,1.72,s),0,.13+.62*ease(0,1.54,s)]
    case 'grove': return [0,.85-.69*ease(0,3.8,s),0,.75-.48*ease(0,3.65,s)]
    case 'rain': return [0,.16*(1-ease(0,2.4,s)),0,.27+.61*ease(0,1.7,s)]
    case 'thaw': return [.56*ease(0,.82,s)*(1.-thawProgress(s)),.18*thawProgress(s),0,.87]
    case 'dune': return [0,.18-.106*ease(0,2.5,s),.76*ease(.16,2.16,s),.87-.73*ease(0,2.35,s)]
    case 'run': return runLayer[f-cue('run')].slice()
    case 'clay': return collect(runLayer.at(-1).slice(),'crackedClay',s*.598)
    case 'track': {
      const {rain,wheel}=trackState(s)
      return [0,.057+.61*rain,.23*(1-rain),.82*rain-.16*wheel]
    }
    case 'pack': return [.57-.39*ease(.97,2.23,pickupTime(s)),.119,.09,.147]
  }
}

// Keep the same spray and grain patterns when these shots move in the edit.
// Their random seeds are independent of the frame numbers exported for sound.
const scatterSeed={mud:360,grove:540,rain:780,thaw:990,dune:1230,clay:2490,track:2670}
const events = []
function mark(frame,kind,x,z,side=1,yaw=0,force=1,size=1,limb='front') {
  const shot=shotAt(frame),ground=shot.name==='run'?groundAt(x,z):shot.surface
  const name=side===1?'right':'left'
  const foot=kind==='paw'?limb+'-'+name:kind==='shoe'?name:kind
  const seed=(scatterSeed[shot.name]??shot.from)+(frame-shot.from)
  events.push({frame,ground,foot,force,kind,x,z,side,yaw,size,seed})
}
// Each print is positioned at its own contact time. The heels land behind
// the ball, with the second diagonal pair of paws on the other side.
const {hit,roll,shoe,paw}=snowBeats
for(const f of [hit,roll])mark(f,'ball',ballAt(f).x,ballAt(f).z,1,0,f===hit?.72:.29,f===hit?.71:.46)
let foot=1, fore=-1
function step(name,f,gap,force=.89,lane=name==='track'?-.081:.067) {
  const frame=cue(name)+f,x=ballAt(frame).x-gap
  mark(frame,'shoe',x,lane+foot*.065,foot,.047*foot,force)
  foot=-foot
}
function pair(name,f,gap,delay=18) {
  const frame=cue(name)+f,x=ballAt(frame).x-gap
  const lane=name==='track'?.018:.214
  mark(frame,'paw',x,lane+fore*.051,fore,.025*fore,.81)
  mark(frame+delay,'paw',x-.154,lane-fore*.051,-fore,-.025*fore,.65,.91,'hind')
  fore=-fore
}
step('snow',shoe,.162,.76)
pair('snow',paw,.102)
pair('snow',paw+66,.093)
step('mud',60,.312,1)
pair('mud',114,.236)
step('grove',54,.34)
pair('grove',114,.198)
step('grove',168,.284,.96)
step('rain',splash-cue('rain'),.333,1.09)
pair('rain',144,.214)
step('thaw',108,.341,.78)
pair('thaw',168,.226)
step('dune',60,.322)
pair('dune',108,-.038)

for(const {x,frame} of closeBeds) {
  const front=x+.087,hind=x-.152
  mark(frame,'shoe',x,roadZ(x)-.281+foot*.078,foot,roadYaw(x)+foot*.049,.84)
  mark(frame,'paw',front,roadZ(front)+.245+fore*.051,fore,roadYaw(front),.72)
  mark(frame+12,'paw',hind,roadZ(hind)+.257-fore*.051,-fore,roadYaw(hind),.61,.94,'hind')
  foot=-foot
  fore=-fore
}
step('clay',72,.306)
pair('clay',96,.206)
step('track',78,.361)
pair('track',210,.203)
step('track',354,.226)
const end = cue('pack')
// One last approach, a pause, then the dog leaves with the ball.
for(const [f,kind,dx,dz,side] of [
  [30,'shoe',-.36,.33,-1],[41,'paw',-.076,.24,-1],[51,'paw',.051,.20,1],
  [60,'shoe',-.232,.071,1],[67,'paw',-.056,.084,-1],[74,'paw',.059,.082,1]
]) mark(end+f,kind,packX+dx,packZ+dz,side,-1.34+.066*side,kind==='paw'?.84:.77)
function crossingSnow(f,side,kind) {
  const s=f/fps
  if(f<packBeats.rise) {
    const p=pickup(s)
    if(kind==='shoe')mark(end+f,'shoe',p.x-.528+.091*side,p.z+.078,side,-1.297+.05*side,.81)
    if(kind==='front')mark(end+f,'paw',p.x+.058*side,p.z+.176,side,-1.297,.81)
    if(kind==='hind')mark(end+f,'paw',p.x+.061*side-.096,p.z+.55,side,-1.29,.62,.91,'hind')
    return
  }
  const boot=kind==='shoe',hind=kind==='hind',p=route(s)
  const offset=boot?mix(-.528,-.121,ease(3,4.12,pickupTime(s)))+.025*side:.041*side
  const along=boot?-.193-.229*Math.max(0,pickupTime(s)-4.4):hind?-.509:-.164
  const x=p.x+along*Math.cos(p.yaw)-offset*Math.sin(p.yaw)
  const z=p.z+along*Math.sin(p.yaw)+offset*Math.cos(p.yaw)
  mark(end+f,boot?'shoe':'paw',x,z,side,p.yaw+(boot?.045*side:0),hind?.62:.81,hind?.91:1,kind)
}
for(let i=0,f=148+approach;f<packBeats.clear;i++,f+=22){
  const side=i%2?-1:1
  crossingSnow(f,side,'front')
  crossingSnow(f+7,-side,'hind')
}
for(let i=0,f=150+approach;f<packBeats.clear;i++,f+=29) crossingSnow(f,i%2?1:-1,'shoe')
mark(end+packBeats.land,'ball',ballLanding.x,ballLanding.z,1,0,.32,.49)
export const impacts = events.sort((a,b)=>a.frame-b.frame)
export function visibleMarks(frame) {
  const from=shotAt(frame).from
  return impacts.filter(e=>e.frame>=from&&e.frame<=frame)
}
export function sample(name,frame,count) {
  const shot = shots.find(s=>s.name===name)
  if(!shot) throw new RangeError('Unknown shot '+name)
  const local = Math.min(shot.frames-1,Math.max(0,Math.floor(frame*shot.frames/(count ?? shot.frames))))
  const f = shot.from+local
  const ball=ballAt(f)
  const rolling=name==='run'?groove.filter(e=>e.x<=ball.x&&e.x>ball.x-2.67):undefined
  return {shot,frame:f,t:f/fps,s:local/fps,u:local/shot.frames,ball,rolling,
    coating:coating(shot,f,local/fps),marks:visibleMarks(f)}
}
