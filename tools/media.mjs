// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// After capture, derive all README media from the retained frames.
import {spawnSync} from 'node:child_process'
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {cue,packBeats,frames,fps,roadCount,snowBeats,splash,trackHolds} from './story.mjs'

// Use a separate directory for each cut. Resuming by frame count alone can splice different edits.
export const captureDir=process.env.LAUNCH_FRAMES||'output/launch-'+frames+'-sunrise'
const preview=5.25
const cover=snowBeats.hit+7, print=snowBeats.shoe+42, splashStill=splash-cue('rain')+6
const whole=roadCount.from-cue('run')+72, dune=78
export const gallery=[
  ['launch.jpg','snow',cover,'GroundsJS launch film'],
  ['print.webp','snow',print,'A tread in powder snow'],
  ['roots.webp','grove',78,'A boot print on a mossy path'],
  ['wire.webp','clay',90,'Exposed height mesh'],
  ['wet.webp','rain',splashStill,'Rain on setts'],
  ['road.webp','run',whole,'Two lanes across the tarn'],
  ['dune.webp','dune',dune,'A boot print in windblown sand']
]
const root='docs/media/', input=captureDir+'/frame-'
const source=f=>input+String(f).padStart(6,'0')+'.png'
function encode(args){
  const job=spawnSync('ffmpeg',['-hide_banner','-nostdin','-loglevel','error','-y',...args],{stdio:'inherit'})
  if(job.error) throw job.error
  if(job.status!==0) throw Error('Media export failed')
}
export function media() {
  const required=[...gallery.map(([,shot,frame])=>cue(shot)+frame),...Array.from({length:Math.ceil(preview*fps)},(_,i)=>i)]
  for(const frame of required) if(!existsSync(source(frame))) throw Error('Missing '+source(frame))
  mkdirSync(root,{recursive:true})
  for(const [file,shot,frame] of gallery){
    const jpeg=file.endsWith('.jpg')
    encode(['-i',source(cue(shot)+frame),'-frames:v','1','-vf',jpeg?'scale=1600:900':'scale=960:540',
      ...(jpeg?['-q:v','2']:['-c:v','libwebp','-quality','90']),root+file])
  }
  encode(['-framerate',String(fps),'-start_number','0','-i',input+'%06d.png','-t',String(preview),
    '-vf','fps=15,scale=960:540:flags=lanczos','-loop','0','-c:v','libwebp_anim','-quality','76',root+'launch.webp'])
}
// node tools/media.mjs check [snow,wood,...] renders only the selected stills.
export const trackProofs=trackHolds.map(({word,from,to})=>[word.toLowerCase(),'track',(from+to)/2])
export const checks=[
  ['sunrise','snow',12],['snow','snow',cover],['footprint','snow',print],['paws','snow',snowBeats.paw+96],['mud','mud',78],
  ['wood','grove',78],['rain','rain',splashStill],['frozen','thaw',24],['thaw','thaw',120],
  ['melted','thaw',218],['dune','dune',dune],['run','run',192],['whole-road','run',whole],
  ['mesh','clay',90],...trackProofs,
  ['lift','pack',130],['walk','pack',215],['hold','pack',510]
]
const detailChecks=[...checks,['wood-second','grove',192],['ball-rest','pack',7],['pickup','pack',102],
  ['landing','pack',packBeats.land],['settled','pack',packBeats.rest]]
export function contactSheet() {
  const sources=checks.flatMap(([k])=>['-i','output/check/'+k+'.png'])
  const scales=checks.map((_,i)=>'['+i+':v]scale=480:270:flags=lanczos[s'+i+']')
  const labels=checks.map((_,i)=>'[s'+i+']').join('')
  const layout=checks.map((_,i)=>480*(i%4)+'_'+270*Math.floor(i/4)).join('|')
  const stack=labels+'xstack=inputs='+checks.length+':layout='+layout+':fill=black'
  encode([...sources,'-filter_complex',scales.join(';')+';'+stack,'-frames:v','1','output/check/contact.png'])
}
async function stills(names) {
  const {capture}=await import('./capture.mjs')
  const ids=names?.split(',')
  if(ids?.some(id=>!detailChecks.some(([k])=>k===id))) throw Error('Unknown still in '+names)
  mkdirSync('output/check',{recursive:true})
  await capture({width:1920,height:1080},async draw=>{
    for(const [name,shot,offset] of detailChecks){
      if(ids&&!ids.includes(name)) continue
      const frame=cue(shot)+offset
      const file='output/check/'+name+'.png'
      writeFileSync(file,await draw(frame))
      console.log(frame,file)
    }
  })
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==='check') {
    await stills(process.argv[3])
    if(!process.argv[3])contactSheet()
  } else if(process.argv[2]==='contact')contactSheet()
  else media()
}
