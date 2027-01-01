// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Replaced the round, alpha-tested underlayer with individual bent leaves.
// Each pair shares a rooting point. The tips cross the next pair and the
// next instance. Soil, contact and the distant print see the same ribbons.
import { hash4 } from '../hash.js'

export function lowerBlades(w,variant) {
  for (let i=0; i<42; i++) {
    const [a,b,c,d] = hash4(i,variant,191)
    const x = .51*((i%7+a)/7-.5), z = .51*((Math.floor(i/7)+b)/6-.5)
    for (let j=0; j<2; j++) {
      const [u,v,r,tone] = hash4(i,j,436+variant)
      const yaw = (c*2+j+.57*(u-.5))*Math.PI
      const dx = Math.cos(yaw), dz = Math.sin(yaw)
      const run = .205+.142*v, width = .0103+.003*r, rise = .049+.083*d
      const light = .72+.56*tone, bow = .063*(u-.5)
      function point(t,q,lift,gain) {
        const side = width*q+4*t*(1-t)*bow
        return w.point(x+run*t*dx-side*dz,lift+.28*width*q,z+run*t*dz+side*dx,
          light*gain*(1+.11*q),t,.5+.5*q)
      }
      const k = point(0,-1,-.01,.54)
      point(0,1,-.01,.54)
      point(.68,-1,rise,1.05)
      point(.68,1,rise,1.05)
      point(1,0,rise*(.58+.57*r),1.18)
      w.quad(k,k+1,k+3,k+2)
      w.index.push(k+2,k+3,k+4)
    }
  }
  return w.finish()
}
