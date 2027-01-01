// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Whole-bed metering for the default 36 m beech study. A window on one
// dark hollow must not change the exposure, colour reconstruction or
// bounds. Regenerate with tools/soil-profile.mjs summer far --meter and
// the corresponding autumn command. No shape or texture data is stored.
const reference = {
  summer: {
    mean:[0.2545686029766486,0.12614764194811215,0.0512787727771091],
    meanClimate:[0.18704993177050708,0.39651947063783716,0.12069057842730913,0.058221118129463956],
    gain:[1.211978316672839,1.223597963311233,1.2171902278588447],
    scale:[1.0722607575476042,1.0846314171505018,1.0837386360108137],
    range:[-0.21195118129253387,0.29410263895988464]
  },
  autumn: {
    mean:[0.18238583840787492,0.08944786265390237,0.035803199413981565],
    meanClimate:[0.2863524598185374,0.3786476783085935,0.1068376322139549,0.0888519782909873],
    gain:[1.1212190873790502,1.1253589602297138,1.1592820407167332],
    scale:[1.098408424805179,1.1233584296084211,1.08651582617978],
    range:[-0.21195118129253387,0.29410263895988464]
  }
}

// Whole metres keep the underlying 32 cells/m and every level of the
// survey in phase. The extra margin is for banks, contact and mip taps.
export function studyWindow(kind,variant,{view,aspect=16/9,size=36,seed=41}) {
  if (size!==36 || !view || view==='all') return
  const meter = kind==='beech' && seed===41 ? reference[variant] : undefined
  if (view==='close') return {size:[8,8],view,meter}
  if (view==='eye') {
    const span = aspect>1.85 ? 16 : 12
    return {size:[span,span],view,meter,drifts:aspect>1.85}
  }
  if (view==='far') {
    const width = Math.min(28,60*Math.tan(13*Math.PI/180)*aspect)
    return {size:[2*Math.ceil(width/2+1.5),18],view,meter}
  }
}
