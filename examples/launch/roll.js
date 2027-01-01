// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {Vector3,Quaternion,Euler} from 'three'
import {profile} from './field.js'
import {ballAt, shots, fps, packBeats, ballLanding, stop, pickupTime, meltDepth} from '../../tools/story.mjs'

const delta=new Vector3(), normal=new Vector3(), axis=new Vector3(), turn=new Quaternion()
function advance(spin,a,b,land) {
  const dh=land.at(b.x,b.z)-land.at(a.x,a.z)
  delta.set(b.x-a.x,dh,b.z-a.z)
  normal.fromArray(land.normal((a.x+b.x)*.5,(a.z+b.z)*.5))
  axis.crossVectors(normal,delta)
  if(axis.lengthSq()>1e-14)
    spin.premultiply(turn.setFromAxisAngle(axis.normalize(),delta.length()/b.r)).normalize()
}

// A cut changes the elevation datum. Sample both ends on the same surface.
export function roll() {
  const attitude=[], spin=new Quaternion()
  for(const shot of shots) {
    const land=profile(shot)
    if(shot.from===0) spin.setFromAxisAngle(axis.set(0,1,0),.82)
    // Fix the seam orientation at these cuts regardless of travel distance.
    if(shot.name==='mud') spin.set(-.386189866,-.159017761,.809583386,-.412486947).normalize()
    if(shot.name==='clay') spin.set(.734206989,-.193791797,-.162139220,-.630155306).normalize()
    for(let i=0;i<shot.frames;i++) {
      const f=shot.from+i, b=ballAt(f)
      // Apply topspin in flight, then roll by distance.
      if(shot.name==='pack'&&i>packBeats.release) {
        if(i<=packBeats.land) {
          axis.set(stop.z-ballLanding.z,0,ballLanding.x-stop.x).normalize()
          spin.premultiply(turn.setFromAxisAngle(axis,5.4/fps)).normalize()
        } else if(i<=packBeats.rest) advance(spin,ballAt(f-1),b,land)
      } else if(shot.name==='pack') {
        const s=pickupTime(i/fps)
        const shake=Math.sin(28*(s-1.82))*Math.sin(Math.PI*Math.min(1,Math.max(0,(s-1.82)/.51)))**2
        spin.setFromEuler(new Euler(.25*Math.sin(3*s)*Math.min(1,Math.max(0,s-1)),.64,.188*shake))
      } else if(i) {
        // Carry the spin across cuts without rolling through the gap.
        advance(spin,ballAt(f-1),b,contactField(land,shot,i/fps))
      }
      attitude.push(spin.clone())
    }
  }
  return attitude
}

// A layered bed adds height after growth, roots and the ice skin are built.
// Integrate from the cut once so a direct seek and a replay have the same seam.
export function rollingField(at) {
  const e=.009
  return {at,normal:(x,z)=>[at(x-e,z)-at(x+e,z),2*e,at(x,z-e)-at(x,z+e)]}
}
// Sample both ends of a roll on the same instant of a subsiding bed.
// A vertical loss of snow alone cannot turn the ball.
export function contactField(land,shot,s) {
  if(shot.name!=='thaw')return land
  const depth=meltDepth(s)
  return {...land,...rollingField((x,z)=>Math.max(.002,land.at(x,z)-depth))}
}
export function followRelief(attitude,shot,land,start=shot.from,until=shot.from+shot.frames-1) {
  const spin=attitude[start].clone()
  for(let f=start+1;f<=until;f++){
    advance(spin,ballAt(f-1),ballAt(f),contactField(land,shot,(f-shot.from)/fps))
    attitude[f].copy(spin)
  }
}
