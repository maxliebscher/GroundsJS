// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// The same preparation steps serve the synchronous factories and the
// module worker. The worker records the data, the page restores the views.
import { step } from '../prepared.js'
import { readSite, soilSamples } from './site.js'
import { deposits } from './deposits.js'
import { surveyData, surveyGrid } from './survey.js'
import { woodlandDrifts } from './woodland.js'

export function prepareSoil({kind,options,stamps,window},trace,forms=stamps.keys()) {
  const stage = (name,make)=>step('soil '+name,()=>{
    trace?.begin(name)
    const result = make()
    trace?.end(name)
    return result
  })
  const site = readSite(stage('site',()=>soilSamples(kind,options,window)))
  const scan = deposits(site,forms)
  const data = stage('survey',()=>surveyData(site,stamps,scan))
  if (site.fall && (!window || window.view==='far' || window.drifts)) {
    const {bytes,scale} = stage('drifts',()=>woodlandDrifts(site,stamps,scan,data.mean))
    data.drifts = bytes
    data.scale = scale
  }
  trace?.count('site samples',site.w*site.h)
  if (trace) {
    const {width,height} = surveyGrid(site)
    trace.count(!data.far && window?.meter ? 'coverage pixels' : 'survey pixels',width*height)
  }
  if (data.drifts) trace?.count('drift pixels',data.drifts.length/4)
  return {site,scan,data}
}
