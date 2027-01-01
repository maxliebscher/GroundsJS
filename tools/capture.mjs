// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {chromium} from 'playwright'
import {localFile} from './serve.mjs'
import {fps,shotAt} from './story.mjs'

const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.webp':'image/webp','.ttf':'font/ttf'}

// GPU selects an ANGLE backend (d3d11, gl, metal, vulkan, swiftshader) or a
// WebGL power preference (high-performance, low-power). Leave unset for auto.
export async function capture({width,height},use) {
  const gpu=process.env.GPU||'auto'
  if(!['auto','d3d11','gl','metal','vulkan','swiftshader','high-performance','low-power'].includes(gpu))
    throw Error('Unsupported GPU setting: '+gpu)
  const server=createServer(async(req,res)=>{
    try{
      const path=localFile(req.url)
      if(!path||!mime[extname(path)]) throw Error()
      const bytes=await readFile(path)
      res.writeHead(200,{'Content-Type':mime[extname(path)]}).end(bytes)
    } catch { res.writeHead(404).end() }
  })
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
  let browser
  try {
    const args=['--enable-webgl','--ignore-gpu-blocklist']
    if(gpu==='swiftshader') args.push('--enable-unsafe-swiftshader')
    if(!['auto','high-performance','low-power'].includes(gpu)) args.push('--use-angle='+gpu)
    browser=await chromium.launch({args,channel:process.env.CHROME_CHANNEL||'chromium'})
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1})
    let error
    page.on('pageerror',e=>{error=e})
    page.on('console',m=>{if(m.type()==='error') error=Error(m.text().slice(0,1200))})
    const root='http://127.0.0.1:'+server.address().port
    await page.goto(root+'/examples/launch.html?clean&t=0&gpu='+gpu)
    await page.waitForFunction(()=>window.film?.ready||window.film?.failure,null,{timeout:90000})
    const failure=await page.evaluate(()=>window.film.failure)
    if(failure||error) throw error||Error(failure)
    const draw=async frame=>{
      const shot=shotAt(frame)
      const failure=await page.evaluate(([name,local,count])=>{
        window.film.draw(name,local,count)
        const lost=[...document.querySelectorAll('canvas')].some(c=>c.getContext('webgl2')?.isContextLost())
        return window.film.failure||(lost?'WebGL context lost at '+name+' '+local:null)
      },[shot.name,frame-shot.from,shot.frames])
      if(failure||error) throw error||Error(failure)
      const bytes=await page.screenshot({type:'png',animations:'disabled',timeout:90000})
      if(error) throw error
      return bytes
    }
    await use(draw)
  } finally {
    await browser?.close()
    server.close()
  }
}
export const stillAt=(draw,t)=>draw(Math.round(t*fps))
