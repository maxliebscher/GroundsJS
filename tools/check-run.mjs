// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// node tools/check-run.mjs [frames-directory | full-film.mp4 | run-only.mp4 --clip]
// The source frames remain untouched. Every measurement is saved in output/run-light.json.
import {spawnSync} from 'node:child_process'
import {existsSync,statSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fps,shots,closeBeds} from './story.mjs'
import {captureDir} from './media.mjs'

const run=shots.find(s=>s.name==='run')
const width=160,height=90,bytes=3*width*height
const transfer=Float64Array.from({length:256},(_,i)=>{
  const v=i/255
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
})
// Linear relative luminance, measured across the frame and four quadrants.
// A local reversal can otherwise cancel one on the opposite side.
export function luminance(rgb) {
  const regions=[0,0,0,0]
  for(let i=0;i<rgb.length;i+=3) {
    const p=i/3, index=(p%width>=width/2?1:0)+(p>=width*height/2?2:0)
    regions[index]+=.2126*transfer[rgb[i]]+.7152*transfer[rgb[i+1]]+.0722*transfer[rgb[i+2]]
  }
  const quadrants=regions.map(v=>4*v/(width*height))
  return {mean:quadrants.reduce((a,b)=>a+b)/4,quadrants}
}

// Count a change of direction only after a measurable excursion. The deadband
// suppresses rounding noise. Keep raw values for inspection at other thresholds.
export function reversals(values,threshold=.025) {
  let extreme=values[0],at=0,sign=0
  const turns=[]
  for(let i=1;i<values.length;i++){
    const d=values[i]-extreme
    if(sign&&d*sign>=0){extreme=values[i];at=i;continue}
    if(Math.abs(d)<threshold)continue
    if(sign)turns.push(at)
    sign=Math.sign(d)
    extreme=values[i];at=i
  }
  let peak=0,start=null
  for(let l=0,r=0;r<turns.length;r++){
    while(turns[r]-turns[l]>=fps)l++
    if(r-l+1>peak){peak=r-l+1;start=turns[l]}
  }
  return {peak,start,turns}
}
export function analyse(samples) {
  if(samples.length!==run.frames)throw Error('Expected '+run.frames+' run frames, found '+samples.length)
  const curves=[samples.map(v=>v.mean),...[0,1,2,3].map(q=>samples.map(v=>v.quadrants[q]))]
  const regions=curves.map(v=>reversals(v))
  const focus=closeBeds.map(({frame,frames,shoe,paw})=>{
    const start=frame-run.from-frames/2
    const span=curves[0].slice(start,start+frames)
    return {frame,shoe,paw,frames,mean:span.reduce((s,v)=>s+v,0)/span.length}
  })
  const relative=(a,b)=>Math.abs(a-b)/Math.max(.00001,a)
  const jumps=[]
  for(let i=1;i<focus.length;i++){
    const ratio=relative(focus[i-1].mean,focus[i].mean)
    focus[i].change=ratio
    if(ratio>=.2)jumps.push(focus[i])
  }
  const changes=curves[0].slice(1).map((v,i)=>relative(curves[0][i],v))
  const worst=Math.max(...changes)
  const summary={frames:samples.length,peakTurns:regions.map(v=>v.peak),worstFrame:run.from+1+changes.indexOf(worst),
    largestFrameChange:worst,pairJumps:jumps.length,
    pass:regions.every(v=>v.peak<=3)&&!jumps.length&&worst<.2}
  return {summary,threshold:.025,regions,focus,jumps,samples}
}

function main(input=captureDir,mode) {
  if(!existsSync(input))throw Error('No recorded run at '+input)
  const directory=statSync(input).isDirectory()
  const source=directory?['-framerate',String(fps),'-start_number',String(run.from),'-i',join(input,'frame-%06d.png')]:
    ['-i',input]
  const trim=!directory&&mode!=='--clip'?'trim=start_frame='+run.from+':end_frame='+(run.from+run.frames)+',':''
  const result=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin',...source,
    '-an','-vf',trim+'scale='+width+':'+height+':flags=area,format=rgb24',
    '-frames:v',String(run.frames),'-fps_mode','passthrough','-f','rawvideo','-'],
    {maxBuffer:bytes*(run.frames+1)})
  if(result.error)throw result.error
  if(result.status!==0)throw Error(result.stderr.toString())
  const samples=[]
  for(let p=0;p+bytes<=result.stdout.length;p+=bytes)
    samples.push({frame:run.from+samples.length,...luminance(result.stdout.subarray(p,p+bytes))})
  const report=analyse(samples)
  mkdirSync('output',{recursive:true})
  writeFileSync('output/run-light.json',JSON.stringify(report,null,2))
  console.log(report.summary)
  console.log('Reversals per sliding second, full frame then quadrants')
  for(const r of report.regions)console.log(r.peak,'in window starting at',r.start===null?'—':run.from+r.start)
  if(report.jumps.length)console.table(report.jumps)
  if(!report.summary.pass)process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) main(...process.argv.slice(2))
