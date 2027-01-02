// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Measure a single cold load. A missing clock collects work counts only.
// Labels on the navigation timeline and in the console are the same.
export function soilTrace(clock) {
  const ms = {}, work = {}, stages = [], stamps = new Map()
  let finished = false
  function begin(name) {
    if (!clock || finished) return
    stamps.set(name,clock.mark('soil:'+name+':start').startTime)
  }
  function end(name) {
    if (!clock || finished || !stamps.has(name)) return
    const start = stamps.get(name)
    stamps.delete(name)
    const stop = clock.mark('soil:'+name+':end').startTime
    clock.measure('soil:'+name,{start,end:stop})
    ms[name] = (ms[name] ?? 0)+stop-start
    stages.push({name,start,stop})
    return stop
  }
  // Worker and window marks have different time origins. Publish both
  // on the navigation timeline so overlapping tasks remain visible.
  function merge({origin,stages}) {
    if (!clock || finished) return
    const offset = origin-clock.timeOrigin
    for (const {name,start,stop} of stages) {
      const t = Math.max(0,start+offset)
      clock.mark('soil:'+name+':start',{startTime:t})
      clock.mark('soil:'+name+':end',{startTime:t+stop-start})
      clock.measure('soil:'+name,{start:t,duration:stop-start})
      ms[name] = (ms[name] ?? 0)+stop-start
    }
  }
  function count(key,n) {
    if (!finished) work[key] = (work[key] ?? 0)+n
  }
  function finish() {
    finished = true
    stamps.clear()
    return {work,ms:Object.fromEntries(Object.entries(ms).map(([k,v])=>[k,+v.toFixed(2)]))}
  }
  const timeline = ()=>({origin:clock?.timeOrigin,stages})
  return {begin,end,count,finish,merge,timeline,get active(){ return !finished }}
}
