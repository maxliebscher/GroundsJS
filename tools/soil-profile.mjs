// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Use --time on a dedicated machine. Without it this counts work only.
// node --max-old-space-size=2500 tools/soil-profile.mjs long eye --time
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { soilTrace } from '../examples/soil-load.js'

// Pass the actual transferable data over a single module worker, with
// the same time origin conversion and the same dependency graph as online.
function channel(timed) {
  const thread = new Worker(new URL(import.meta.url),{workerData:{timed}})
  const worker = {
    postMessage:data=>thread.postMessage(data),
    terminate:()=>thread.terminate()
  }
  thread.on('message',data=>worker.onmessage({data}))
  thread.on('messageerror',()=>worker.onmessageerror())
  thread.on('error',error=>worker.onerror(error))
  return worker
}

if (!isMainThread) {
  const {serveSoil} = await import('../examples/soil-worker.js')
  const scope = {postMessage:(data,{transfer}={})=>parentPort.postMessage(data,transfer)}
  serveSoil(scope,workerData.timed ? performance : null)
  parentPort.on('message',data=>scope.onmessage({data}))
} else {
  const {loadSoilStudy,soilStudy} = await import('../examples/soil-scene.js')
  const {soilKit} = await import('../src/nodes/soil.js')
  const {prepareSoil} = await import('../src/soil/prepare.js')
  const flags = process.argv.slice(2)
  const [variant,view] = flags.filter(k=>!k.startsWith('--'))
  if (!['summer','autumn','mown','long'].includes(variant) || !['close','eye','far'].includes(view))
    throw new Error('Choose summer|autumn|long|mown and close|eye|far [--time]')
  const kind = variant==='summer' || variant==='autumn' ? 'beech' : 'meadow'
  const timed = flags.includes('--time'), full = flags.includes('--full')
  const trace = soilTrace(timed ? performance : null)
  if (flags.includes('--meter')) {
    if (kind!=='beech') throw new Error('Meter either beech season')
    const options = {season:variant}
    const kit = soilKit(kind,options), {forms,stamps} = kit
    const {site,data} = prepareSoil({kind,options,stamps},undefined,forms)
    const {mean,meanClimate,gain,scale} = data
    let lo=Infinity, hi=-Infinity
    for (const y of site.heights) { lo=Math.min(lo,y); hi=Math.max(hi,y) }
    console.log(variant,JSON.stringify({mean,meanClimate,gain,scale,range:[lo,hi]}))
    kit.dispose()
  } else {
    trace.begin('total')
    const study = full ? soilStudy(kind,variant,{trace}) :
      await loadSoilStudy(kind,variant,{trace,view,createWorker:()=>channel(timed),onFallback:e=>{throw e}})
    try {
      study.pose(view)
      await study.ensure?.()
      study.ground.update(study.camera)
      trace.end('total')
      console.log(JSON.stringify({variant,view,full,...trace.finish()}))
    } finally {
      study.dispose()
    }
  }
}
