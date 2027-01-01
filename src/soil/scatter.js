// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Keep triangle fitting on the page. Placement also runs in the worker.
import { clamp } from '../surfaces/base.js'
import { bearing } from '../litter/bearing.js'
import { pressedBed } from './contact.js'
export { deposits } from './deposits.js'

// The pose is a shear rather than a rotation about a floating centre. The
// transformed XZ footprint therefore agrees exactly with its pigment stamp.
export function placeTile(site,scan,tx,tz,close=true,contact,grassOnly=false) {
  const x = tx*.5, z = tz*.5, halo = close ? (site.wood ? (site.autumn ? .30 : .24) : .16) : 0
  const fit = site.autumn && close && bearing(site.read)
  const mat = site.wood && !site.autumn && close && pressedBed(site.read,x,z)
  const pieces = []
  contact?.start(tx,tz)
  scan(x-halo,z-halo,x+.5+halo,z+.5+halo,item=>{
    const { cx,cz,length,breadth,dx,dz,curl,kind } = item
    const inside = cx>=x && cx<x+.5 && cz>=z && cz<z+.5
    if ((kind==='moss' || kind==='cushion') && (!inside || contact?.covered(cx,cz))) return
    const onLitter = kind==='beech' || kind==='twig' || kind==='husk' || kind==='skeleton'
    if (fit && onLitter) {
      // The fit uses both sides of every overlapping triangle. One common
      // elastic state avoids a second stack and any sliding on wetting.
      if (kind==='twig') item.kind = 'wood'
      item.pose = fit(item.model.support ?? item.model.shape,item).dry
      item.kind = kind
    }
    const margin = .8*Math.max(length,breadth)
    if (!inside && !(mat && kind==='beech') &&
        (!contact || cx<x-margin || cx>x+.5+margin || cz<z-margin || cz>z+.5+margin)) return
    const across = breadth/length
    const l = site.read(cx-.42*dx,cz-.42*dz), r = site.read(cx+.42*dx,cz+.42*dz)
    const pitch = (r-l)/.84
    const roll = (site.read(cx-.27*dz*across,cz+.27*dx*across)-
      site.read(cx+.27*dz*across,cz-.27*dx*across))/.54
    let seat = item.y-length*(kind==='moss' || kind==='cushion' ? 0 : kind==='cast' ? .031 : .063)
    const middle = kind==='tillers' || kind==='panicle'
    if (middle || kind==='grass' || kind==='root' || kind==='herb' || kind==='clover' || kind==='seedling' || kind==='turf') {
      seat = item.y
    } else if (kind==='thatch') {
      // Lower fragments can disappear into a crumb or a hummock. Do not
      // lift all four sheaths onto the highest point of a single one.
      seat = item.y+clamp(.5*(l+r)-item.y,-.0006,.0014)
    } else if (kind==='stalk') {
      // A dead stem rests on the highest point of its bent centreline.
      seat = Math.max(item.y-.035*length,(l+r)*.5)
      const p = (item.model.fine ?? item.model.shape).attributes.position
      for (let i=0; i<p.count; i++) {
        const u = p.getX(i), v = p.getZ(i), h = site.read(cx+dx*u-dz*v*across,cz+dz*u+dx*v*across)
        seat = Math.max(seat,h-pitch*u-roll*v-length*curl*p.getY(i))
      }
    } else if (onLitter) {
      // The middle distance keeps a pitched shell and the order of the
      // strata. Only nearby tiles need the full overlap solver.
      seat = Math.max(item.y,(l+r)*.5)+(kind==='beech' ? item.layer*.0021 : site.autumn ? .002 : .009)
    }
    item.support = [pitch,length*curl,roll,seat]
    if (mat && onLitter) item.pose = mat(item)
    item.pose ??= item.support
    // The standing proxy is folded away in the close contact field.
    if (!middle) contact?.add(item)
    if (inside) pieces.push(item)
  },{fines:close,grassOnly})
  contact?.finish(tx,tz)
  return pieces
}
