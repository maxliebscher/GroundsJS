// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// node tools/trailer.mjs [all]         resume missing frames and join
// node tools/trailer.mjs sheet [a,b]   960 × 540 stills at the reading beats
// node tools/trailer.mjs shots a,b     replace every frame of the selected shots
// node tools/trailer.mjs marks         export zero-based contact frames for the mix
// node tools/trailer.mjs join          combine retained frames and MIX, or the guide track
import {spawnSync} from 'node:child_process'
import {existsSync,mkdirSync,renameSync,statSync,writeFileSync,openSync,readSync,closeSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fps,seconds,frames,shots,impacts,shotAt} from './story.mjs'
import {synthesize,wave,sampleRate} from './score.mjs'
import {captureDir,checks} from './media.mjs'

const work=captureDir, proof='output/sheet'
const filename=i=>work+'/frame-'+String(i).padStart(6,'0')+'.png'
function encode(args) {
  const run=spawnSync('ffmpeg',['-hide_banner','-nostdin','-loglevel','error','-y',...args],{stdio:'inherit'})
  if(run.error) throw run.error
  if(run.status!==0) throw Error('Encoding failed')
}
function intact(file){
  if(!existsSync(file)||statSync(file).size<64) return false
  const fd=openSync(file,'r'), header=Buffer.alloc(24), end=Buffer.alloc(8)
  try {
    readSync(fd,header,0,24,0)
    readSync(fd,end,0,8,statSync(file).size-8)
    return header.readUInt32BE(0)===0x89504e47&&header.readUInt32BE(16)===1920&&
      header.readUInt32BE(20)===1080&&end.toString('hex')==='49454e44ae426082'
  } finally {closeSync(fd)}
}
export function encodeMovie(pattern,wav,out,length=seconds) {
  encode(['-framerate',String(fps),'-start_number','0','-i',pattern,'-i',wav,
    '-map','0:v:0','-map','1:a:0','-t',String(length),
    '-metadata','title=GroundsJS launch film',
    '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
    '-c:v','libx264','-preset','slow','-profile:v','high','-level:v','4.2',
    '-crf','17','-maxrate','7300k','-bufsize','7300k','-g',String(fps*2),
    '-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',out])
}
export function marksCSV(){
  const lines=impacts.map(({frame,ground,foot,force})=>
    [frame,ground,foot,Number(force.toFixed(5)),shotAt(frame).name].join(','))
  return ['frame,ground,foot,force,shot',...lines,''].join('\n')
}
// The full cue sheet includes the exact audio sample for each impact.
export function cueSheetCSV(){
  const rows=impacts.map(({frame,ground,foot,force,kind})=>{
    const timecode=[Math.floor(frame/(60*fps)),Math.floor(frame/fps)%60,frame%fps]
      .map(n=>String(n).padStart(2,'0')).join(':')
    return [frame,timecode,frame*sampleRate/fps,(frame/fps).toFixed(6),shotAt(frame).name,
      ground,foot,Number(force.toFixed(5)),kind].join(',')
  })
  return ['frame,mm:ss:ff,sample48000,seconds,shot,ground,foot,force,action',...rows,''].join('\n')
}
function join(){
  for(let i=0;i<frames;i++) if(!intact(filename(i)))
    throw Error('Missing or incomplete '+filename(i)+'. Run all to resume.')
  mkdirSync('promo',{recursive:true})
  const wav=process.env.MIX||work+'/score.wav', movie='promo/GroundsJS-Launch.mp4'
  if(!process.env.MIX)writeFileSync(wav,wave(synthesize()))
  else if(!existsSync(wav))throw Error('Missing final mix '+wav)
  encodeMovie(work+'/frame-%06d.png',wav,movie)
  if(statSync(movie).size*8/seconds>=8e6) throw Error('Movie exceeds the bitrate budget')
  console.log(resolve(movie))
}
export async function trailer(mode='all',names) {
  if(mode==='marks'){
    mkdirSync('output/check',{recursive:true})
    for(const [name,body] of [['footfalls',marksCSV()],['launch-cues',cueSheetCSV()]]){
      const path='output/check/'+name+'.csv'
      writeFileSync(path,body)
      console.log(resolve(path))
    }
    return
  }
  if(!['all','sheet','shots','join'].includes(mode)) throw Error('Choose all, sheet, shots, marks or join')
  if(mode==='join') return join()
  if(mode==='shots'&&!names) throw Error('Choose shots: '+shots.map(s=>s.name).join(','))
  const sheet=mode==='sheet', selected=names?.split(',')
  if(selected&&mode==='all') throw Error('Select individual shots with shots a,b')
  if(selected?.some(n=>!shots.some(s=>s.name===n))) throw Error('Unknown shot. Options: '+shots.map(s=>s.name))
  const list=shots.filter(s=>!selected||selected.includes(s.name))
  mkdirSync(sheet?proof:work,{recursive:true})
  const {capture}=await import('./capture.mjs')
  const size=sheet?{width:960,height:540}:{width:1920,height:1080}
  const files=[]
  await capture(size,async draw=>{
    for(const s of list) {
      if(sheet){
        const stills=checks.filter(([,name])=>name===s.name)
        for(const [key,,offset] of stills) {
          const file=proof+'/'+(key==='wet'?'track':key)+'.png'
          writeFileSync(file,await draw(s.from+offset))
          files.push(file)
        }
      } else {
        for(let i=s.from;i<s.from+s.frames;i++){
          const file=filename(i)
          if(mode==='all'&&intact(file)) continue
          writeFileSync(file+'.part',await draw(i))
          renameSync(file+'.part',file)
        }
      }
      console.log(s.name)
    }
  })
  if(sheet&&files.length>1) {
    const columns=files.length<4?files.length:4
    const resize=files.map((_,i)=>'['+i+':v]scale=480:270[v'+i+']').join(';')
    const inputs=files.map((_,i)=>'[v'+i+']').join('')
    const layout=files.map((_,i)=>480*(i%columns)+'_'+270*Math.floor(i/columns)).join('|')
    encode([...files.flatMap(f=>['-i',f]),'-filter_complex',resize+';'+inputs+
      'xstack=inputs='+files.length+':layout='+layout+':fill=black','-frames:v','1',proof+'/sheet.jpg'])
  }
  if(mode==='all') join()
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  await trailer(...process.argv.slice(2))
