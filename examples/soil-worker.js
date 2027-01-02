// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Module workers have no document import map. Keep this graph renderer-free.
import { serveGround } from '../src/worker.js'
import { step } from '../src/prepared.js'
import { prepareSoil } from '../src/soil/prepare.js'
import { soilTrace } from './soil-load.js'

export function serveSoil(scope,clock) {
  serveGround(input=>{
    const trace = soilTrace(clock)
    prepareSoil(input,trace)
    step('soil trace',trace.timeline)
    return {dispose(){}}
  },input=>input,scope)
}

if (typeof self!=='undefined' && typeof document==='undefined') serveSoil(self,performance)
