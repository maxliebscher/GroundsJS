// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// node tools/score.mjs [file.wav]
import {fps,frames,impacts,shotAt,cue,ease,snowBeats,splash,trackState,meshProgress,roadFinish} from './story.mjs'

export const sampleRate=48000
const SR=sampleRate, TAU=2*Math.PI
const {exp,sin,cos,min,round,abs,tanh,PI}=Math
const pitch=n=>440*2**((n-69)/12)
const seconds=frames/fps

// Each strike starts with its own seed. An isolated live step sounds just like
// the same step in the mix, independent of the order in which voices are built.
function random(seed) {
  let s=seed|0
  return ()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/2147483648-1)
}
function low(hz) {
  let y=0
  const w=1-exp(-TAU*hz/SR)
  return x=>(y+=w*(x-y))
}
function band(hz,q=.34) {
  let a=0,b=0
  const w=2*sin(PI*hz/SR)
  return x=>{a+=w*b;b+=w*(x-a-q*b);return b}
}
function mixer(duration) {
  const N=round(duration*SR), left=new Float32Array(N),right=new Float32Array(N)
  const sendL=new Float32Array(N),sendR=new Float32Array(N)
  function put(start,duration,level,pan,send,fn) {
    const k=round(start*SR), n=min(N-k,round(duration*SR))
    const l=level*cos((pan+1)*PI/4),r=level*sin((pan+1)*PI/4)
    for(let i=0;i<n;i++) {
      const t=i/SR
      const x=fn(t)*min(1,i/29,(n-i)/273)
      if(k+i<0) continue
      left[k+i]+=x*l
      right[k+i]+=x*r
      sendL[k+i]+=send*x*l
      sendR[k+i]+=send*x*r
    }
  }
  function finish(master=false) {
    let a=0,b=0,dcL=0,dcR=0
    const l1=round(.0521*SR),r1=round(.0723*SR),l2=round(.1037*SR),r2=round(.1389*SR)
    // Guide cues use the film clock.
    const stop=cue('pack')/fps,first=snowBeats.shoe/fps,roll=snowBeats.roll/fps
    for(let i=0;i<N;i++){
      a+=.29*((i>=l1?sendR[i-l1]*.72:0)+(i>=l2?sendL[i-l2]*.49:0)-a)
      b+=.32*((i>=r1?sendL[i-r1]*.72:0)+(i>=r2?sendR[i-r2]*.48:0)-b)
      sendL[i]+=.45*a
      sendR[i]+=.46*b
      const t=i/SR, hush=1-ease(roll+.32,roll+.51,t)+ease(first-.11,first,t)
      const gate=master?hush*(1-ease(stop-.55,stop-.28,t)+ease(stop+.14,stop+.42,t)):1
      dcL+=.0018*(left[i]+a-dcL)
      dcR+=.0018*(right[i]+b-dcR)
      left[i]=.952*tanh((left[i]+a-dcL)*1.51)*gate
      right[i]=.952*tanh((right[i]+b-dcR)*1.51)*gate
    }
    return {left,right}
  }
  return {put,finish}
}

function step(put,e,start,kind) {
  const paw=e.kind==='paw', ball=e.kind==='ball', pack=kind==='pack'
  const rnd=random(e.frame*1531+389), pan=pack?-.21:paw?.22+.12*e.side:-.17+.083*e.side
  const gain=e.force*(paw?.31:ball?1.19:.76)*(pack?.46:1)
  const rate=(paw?1.55:ball?.82:1)*(1+.065*rnd())
  const grit=band(2130*rate,.55),lowEnd=low(449*rate),click=band(5310,.89)
  const noise=()=>{const x=rnd();return .72*grit(x)+.34*click(x)+1.4*lowEnd(x)}
  const press=(delay,duration,level,voice,room=.11)=>put(start+delay,duration/rate,gain*level,pan,room,t=>voice(t*rate))
  if(ball) {
    press(0,.185,.366,t=>sin(TAU*(133*t+.45*(1-exp(-t*82))))*exp(-t*31),.029)
  }
  if(e.kind==='bounce') {
    // A pinprick of rubber, deliberately dry.
    put(start,.205,.354,-.29,0,t=>(
      .91*sin(TAU*(207*t+.83*(1-exp(-t*127))))*exp(-t*28)+
      .35*sin(TAU*897*t)*exp(-t*56)+.61*rnd()*exp(-t*347)))
    return
  }
  const hard=['tiles','rain','clay','gravel'].includes(kind)
  const fundamental=hard?92:ball?43:67
  press(0,.29,hard?.48:ball?.92:.62,t=>(
    sin(TAU*(fundamental*t+(ball?.44:.75)*(1-exp(-t*63))))*exp(-t*(ball?8:21))+
    .35*lowEnd(rnd())*exp(-t*32)))
  if(kind==='snow'||kind==='play'||pack) {
    const crush=band(849,.61), texture=low(87), crunch=low(2527)
    press(.004,.39,ball?.412:.58,t=>{
      const n=rnd(), pulse=.63+.33*sin(96*t+4*sin(37*t))+abs(texture(n))*4
      return (crush(n)*.74+crunch(n)*.86+click(n)*.161)*pulse*(1-exp(-t*72))*exp(-t*10.8)
    },.055)
    const shear=band(2393,.74)
    press(.024,.293,ball?.086:.145,t=>shear(rnd())*sin(PI*t/.293)**2*(.64+.57*sin(176*t)))
    for(let i=0;i<(ball?76:31);i++) {
      const p=rnd(), f=1150+990*rnd()
      press(.009+.114*(p+1)**2*.54,.027,.043,t=>(.41*rnd()+sin(TAU*f*t))*exp(-188*t),.027)
    }
  } else if(kind==='mud'||kind==='track') {
    const wet=kind==='mud'?1:trackState((e.frame-cue('track'))/fps).rain
    press(.006,.28,.69,t=>noise()*exp(-t*13.4))
    press(.049,.198,.24*wet,t=>sin(TAU*(94*t+482*t*t))*sin(PI*t/.198)*exp(-t*8))
    for(let i=0;i<8;i++){
      const f=322+206*rnd()
      press(.069+.078*rnd(),.084,.116*wet,t=>sin(TAU*f*t*(1.+3.*t))*exp(-t*61))
    }
  } else if(kind==='dune'||kind==='sand') {
    const hiss=band(6230,.72), drift=low(5600)
    press(.005,.32,.346,t=>(hiss(rnd())*.63+drift(rnd()))*
      (1-exp(-t*95))*exp(-t*10.1))
  } else if(kind==='grove'||kind==='moss'||kind==='leaves'){
    const leaf=kind==='leaves', tree=band(733,.86)
    press(0,.33,.41,t=>(tree(rnd())+.48*noise())*exp(-t*13))
    for(let i=0;i<(leaf?23:6);i++){
      const crackle=band(3210+1560*rnd(),.63)
      press(.004+.18*((1+rnd())*.5)**1.85,.074,leaf?.142:.087,t=>crackle(rnd())*exp(-t*67))
    }
  } else {
    const tile=kind==='tiles', stone=kind==='gravel'
    const note=(tile?948:1463)*(1+.12*rnd())
    press(0,.117,.52,t=>(noise()+.29*sin(TAU*note*t))*exp(-t*45),.23)
    press(.007,.21,.23,t=>sin(TAU*note*.554*t)*exp(-t*(tile?22:47)),.25)
    if(kind==='rain') {
      const bandpass=band(1337,.58), power=e.frame===splash?2.16:1
      press(.013,.39,.43*power,t=>(bandpass(rnd())+.81*noise())*(1-exp(-t*60))*exp(-t*9.39),.28)
      for(let i=0;i<21;i++) {
        const f=640+443*rnd()
        press(.049+.051*rnd()+.103*(i/21)**2,.049,.061*power,t=>sin(TAU*f*t*(1+6.*t))*exp(-t*84),.27)
      }
    } else if(stone||kind==='clay'){
      for(let i=0;i<(stone?12:4);i++){
        const f=1810+1106*rnd()
        press(.039+.04*rnd(),.053,.168,t=>(sin(TAU*f*t)+.64*rnd())*exp(-t*118),.19)
      }
    }
  }
}
function air(put) {
  const rnd=random(319), rush=low(261), sub=low(81), hiss=band(3910,.94)
  const clouds=cue('rain')/fps, clearing=cue('thaw')/fps, track=cue('track')/fps
  put(0,cue('pack')/fps,.142,0,.16,t=>{
    const f=rnd(), wind=.59+.22*sin(t*2.7)+.12*sin(t*8.3)
    const state=trackState(t-track)
    const rain=ease(clouds-.28,clouds+.24,t)-ease(clearing-.18,clearing+.27,t)
      +state.rain*(1-state.wheel)
    return (rush(f)+.53*sub(f))*wind+hiss(f)*rain*.213
  })
  for(const name of ['grove','thaw','dune','run','clay','track']){
    const s=cue(name)/fps
    const gust=band(569,.82)
    put(s-.34,.656,.134,-.14,.28,t=>gust(rnd())*sin(PI*t/.656)**3)
  }
}
function pulse(put) {
  const rnd=random(773)
  // The runner supplies the metre. The low voice drops out under the wire surface.
  const beats=impacts.filter(e=>e.kind==='shoe'&&e.frame>=cue('mud')&&e.frame<cue('pack'))
  for(const [i,{frame:f}] of beats.entries()){
    const t=f/fps
    const rise=ease(cue('mud'),cue('run'),f),finish=ease(cue('run'),roadFinish,f)
    const hollow=meshProgress((f-cue('clay'))/fps)
    const level=(.22+.46*rise+.29*finish)*(1-.83*hollow)
    if(i%2===0||finish>.71) {
      put(t,.393,level*(i%2?.32:.626),0,.068,x=>tanh(
        1.62*sin(TAU*(48*x+2.7*(1-exp(-x*39))))*exp(-x*12.7))+.13*rnd()*exp(-x*216))
    }
    if(i%4===2) {
      const brush=band(1690,.47)
      put(t,.23,.35*level,.11,.31,x=>(brush(rnd())+.58*sin(TAU*181*x))*exp(-x*21.2))
    }
    const root=[33,33,36,31,33,38,36,31][Math.floor(i/6)%8]
    if(i%3===0 || (rise>.64&&i%3===2)){
      const freq=pitch(root+((i%3===2)?12:0))
      put(t,.48,.318*level,0,.12,x=>{
        const ph=TAU*freq*x
        return (.92*sin(ph)+.51*sin(ph*2)+.18*sin(ph*3.01))*exp(-x*6.58)*(1-exp(-x*56))
      })
    }
    if(rise>.32){
      const hat=band(7380,.85)
      put(t+1/6,.115,.118*level,rnd()*.38,.126,x=>hat(rnd())*exp(-x*49))
    }
    if(i%3===1&&f>=cue('grove')){
      const freq=pitch(root+[31,36,38,27,34,31,36,43][Math.floor(i/3)%8])
      put(t+1/6,.76,.101*(1+.58*hollow),.44*rnd(),.62,x=>
        (sin(TAU*freq*x)+.47*sin(TAU*freq*x*2.013)*exp(-x*14))*exp(-x*7.3))
    }
  }
}

export function synthesize() {
  const {put,finish}=mixer(seconds)
  air(put)
  pulse(put)
  for(const e of impacts) step(put,e,e.frame/fps,shotAt(e.frame).name)
  return finish(true)
}
export function liveStep(e) {
  const {put,finish}=mixer(.48)
  step(put,{...e,frame:round(e.frame)},0,'play')
  return finish()
}
export function wave({left,right}) {
  const data=new Uint8Array(44+4*left.length), v=new DataView(data.buffer)
  const word=(i,s)=>data.set(new TextEncoder().encode(s),i)
  const u32=(i,x)=>v.setUint32(i,x,true), u16=(i,x)=>v.setUint16(i,x,true)
  word(0,'RIFF');u32(4,data.length-8);word(8,'WAVEfmt ');u32(16,16)
  u16(20,1);u16(22,2);u32(24,SR);u32(28,SR*4);u16(32,4);u16(34,16)
  word(36,'data');u32(40,data.length-44)
  for(let i=0;i<left.length;i++) {
    v.setInt16(44+4*i,round(32767*left[i]),true)
    v.setInt16(46+4*i,round(32767*right[i]),true)
  }
  return data
}
if(typeof process!=='undefined'&&process.argv?.[1]){
  const {pathToFileURL}=await import('node:url')
  if(import.meta.url===pathToFileURL(process.argv[1]).href){
    const {writeFileSync}=await import('node:fs')
    writeFileSync(process.argv[2]??'GroundsJS.wav',wave(synthesize()))
  }
}
