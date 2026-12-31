// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Added the WebGPU and TSL modules used by the comparison page.
// Modified to include the example's plant modules and their licence.
// node tools/site.mjs — a portable copy of the demo and labs, including Three.js.
import {mkdir,readdir,readFile,writeFile,copyFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=file=>readFile(join(root,file),'utf8')
export async function buildSite(output=join(root,'site')) {
  async function write(file,body) {
    const dst=join(output,file)
    await mkdir(dirname(dst),{recursive:true})
    await writeFile(dst,body)
  }
  async function copy(src,dest=src) {
    const dst=join(output,dest)
    await mkdir(dirname(dst),{recursive:true})
    await copyFile(join(root,src),dst)
  }
  async function tree(dir) {
    for(const entry of await readdir(join(root,dir),{withFileTypes:true})){
      const path=join(dir,entry.name)
      if(entry.isDirectory()) await tree(path)
      else if(entry.name.endsWith('.html')) await write(path,html(await read(path)))
      else if(/\.(js|css|webp)$/.test(entry.name)) await copy(path)
    }
  }
  function html(source) {
    return source.replaceAll('node_modules/three/','vendor/three/').replaceAll('node_modules/weedsjs/','vendor/weedsjs/')
  }
  for(const path of ['build/three.module.js','build/three.core.js','build/three.webgpu.js','build/three.tsl.js','LICENSE',
    ...['controls/OrbitControls','geometries/RoundedBoxGeometry','loaders/GLTFLoader',
      'utils/BufferGeometryUtils','utils/SkeletonUtils'].map(name=>'examples/jsm/'+name+'.js')]){
    await copy('node_modules/three/'+path,'vendor/three/'+path)
  }
  for (const file of await readdir(join(root,'node_modules/weedsjs/src')))
    if (file.endsWith('.js')) await copy('node_modules/weedsjs/src/'+file,'vendor/weedsjs/src/'+file)
  for (const file of ['LICENSE','NOTICE']) await copy('node_modules/weedsjs/'+file,'vendor/weedsjs/'+file)
  for(const dir of ['src','textures','examples']) await tree(dir)
  // Changed the site build to include the launch face and its notices.
  for(const name of ['InterTight.ttf','InterTight.ttf.license','OFL.txt']) await copy('examples/launch/type/'+name)
  for(const file of ['LICENSE','NOTICE','LICENSE-MEDIA.md','tools/story.mjs','tools/score.mjs']) await copy(file)
  const launch=html(await read('examples/launch.html'))
  await write('index.html',launch.replace('<head>','<head>\n<base href="./examples/">'))
  await write('.nojekyll','')
  try { await copy('promo/GroundsJS-Launch.mp4') }
  catch(e) {
    if(e.code!=='ENOENT') throw e
    console.log('The trailer is absent. Rebuild after recording to include it.')
  }
  console.log('Built site/')
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) await buildSite()
