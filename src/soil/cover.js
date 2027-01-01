// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Vary width and arch with the long grass habit. Work in units of clump
// diameter. Positive Y grows away from the crown and local X follows wind.
import { Float32BufferAttribute } from 'three'
import { hash4 } from '../hash.js'

const { sin, cos, PI, abs } = Math
const tau = PI*2

// When the midrib is no longer visible, slide each interior point onto
// the diagonal of its parent quad. The two sides then exactly tile the
// two coarse triangles, even with more than one extra station per side.
function foldBlades(fine,coarse,steps,subdivisions,splits) {
  const n = fine.attributes.position.count, coarseLength = (steps+1)*2
  const p = new Float32Array(3*n), shade = new Float32Array(4*n)
  const {position,normal,color} = coarse.attributes
  const rows = subdivisions*steps+1
  for (let k=0; k<n-splits.length; k++) {
    const j = Math.floor(k/3), row = j%rows
    const start = Math.floor(j/rows)*coarseLength
    const station = row/subdivisions
    const a = start+2*Math.floor(station)+Math.floor(k%3/2)
    const b = start+2*Math.ceil(station)+Math.ceil(k%3/2)
    const t = row%subdivisions ? station%1 : .5
    for (let c=0; c<3; c++) {
      p[k*3+c] = (1-t)*position.array[a*3+c]+t*position.array[b*3+c]
      shade[k*4+c] = (1-t)*normal.array[a*3+c]+t*normal.array[b*3+c]
    }
    shade[k*4+3] = (1-t)*color.getX(a)+t*color.getX(b)
    if (subdivisions>2) {
      // The uncut blade uses only red for brightness. Carry the target
      // fibre coordinates in the two free channels of the same buffer.
      const uv = coarse.attributes.uv
      fine.attributes.color.setY(k,(1-t)*uv.getX(a)+t*uv.getX(b))
      fine.attributes.color.setZ(k,(1-t)*uv.getY(a)+t*uv.getY(b))
    }
  }
  let q = n-splits.length
  for (const [a,b,s] of splits) {
    for (let k=0; k<3; k++) p[3*q+k] = p[3*a+k]*(1-s)+p[3*b+k]*s
    for (let k=0; k<4; k++) shade[4*q+k] = shade[4*a+k]*(1-s)+shade[4*b+k]*s
    q++
  }
  fine.setAttribute('fold',new Float32BufferAttribute(p,3))
  fine.setAttribute('foldShade',new Float32BufferAttribute(shade,4))
}

// Split one half of a scissor cut along the fibres. The extra vertices
// belong only to the close mesh. As it folds, each one lands on the
// unbroken edge of the same coarse triangle.
function fray(w,upright,edges) {
  const splits = []
  for (const [index,seed] of edges) {
    const [a,b,c] = w.index.slice(index,index+3)
    const cut = .26+.32*seed
    let previous = b
    for (const [s,rise] of [[cut,-.042-.048*seed],[cut+.21,.021+.039*seed]]) {
      const along = (values,k,d=0)=>values[3*(b-d)+k]*(1-s)+values[3*(c-d)+k]*s
      const end = k=>along(w.pos,k)+rise*(along(w.pos,k)-along(w.pos,k,3))
      const q = w.point(end(0),end(1),end(2),along(w.color,0),1,
        w.uv[2*b+1]*(1-s)+w.uv[2*c+1]*s)
      w.color[3*q+1] = w.color[3*b+1]
      w.color[3*q+2] = w.color[3*b+2]
      upright.push(upright[b])
      w.index.push(a,previous,q)
      splits.push([b,c,s])
      previous = q
    }
    w.index[index+1] = previous
  }
  return splits
}

// A distant cut blade keeps both corners of its cut. Extrapolate the
// centreline just below ground so the visible base still has width.
// Both halves meet at a single root. The middle pair lands on the two
// remaining edges before switching to a single indexed triangle.
function cutTips(g) {
  const { position:p, normal:n, color:c } = g.attributes
  const fold = new Float32Array(p.count*3), shade = new Float32Array(p.count*4)
  for (let i=0; i<p.count; i+=6) for (let j=0; j<6; j++) {
    const k = i+j, s = (j>>1)*.5
    const end = i+4+(j&1)
    for (let a=0; a<3; a++) {
      const centre = buf=>(buf[3*i+a]+buf[3*i+3+a])*.5
      const root = centre(p.array)*1.48-.24*(p.array[3*i+12+a]+p.array[3*i+15+a])
      fold[3*k+a] = root*(1-s)+p.array[3*end+a]*s
      shade[4*k+a] = centre(n.array)*(1-s)+n.array[3*end+a]*s
    }
    shade[4*k+3] = .5*(c.getX(i)+c.getX(i+1))*(1-s)+c.getX(end)*s
  }
  g.setAttribute('fold',new Float32BufferAttribute(fold,3))
  g.setAttribute('foldShade',new Float32BufferAttribute(shade,4))
}

// Place more sections where a blade turns over. Allocate 38% by the
// tangent angle of the main arc and the rest uniformly along its length.
// Invert the monotone mixture only when building a shared close mesh.
function archStation(u,height,reach,curl) {
  if (!u || u===1) return u
  const angle = t=>Math.atan2(height*(1-3*curl*t*t),reach*(.26+1.48*t))
  const start = angle(0), arc = start-angle(1)
  let a = 0, b = 1
  for (let i=0; i<14; i++) {
    const t = (a+b)*.5
    if (.62*t+.38*(start-angle(t))/arc<u) a = t
    else b = t
  }
  return (a+b)*.5
}

// Blades leave several sheaths at a common crown. The outer leaves arch
// out and over. A cut sward keeps an irregular band of blunt, open ends.
export function grass(w,long,variant,coarse) {
  const steps = long ? 3 : 2, subdivisions = long ? 6 : 2
  const n = coarse ? subdivisions*steps : steps, cols = coarse ? 3 : 2
  const count = (long ? 17 : 22)+variant
  const upright = [], edges = []
  for (let j=0; j<count; j++) {
    const [a,b,c,d] = hash4(j,variant,522)
    const [u,v,hue,phase] = hash4(j,variant,748)
    // A mown patch contains pairs of leaves on distinct tillers. Spread
    // the roots through the whole patch so the neighbours interlock.
    const [hx,hz,turn] = hash4(j>>1,variant,1578)
    const x0 = long ? 0 : .58*(hx-.5), z0 = long ? 0 : .58*(hz-.5)
    const angle = long ? j*2.39996+variant*1.1+a*.94 : turn*tau+PI*(j%2)+.84*(a-.5)
    const sx = cos(angle), sz = sin(angle)
    const outer = .08+.92*(j/(count-1))**.81
    // Uncut leaves spread over their neighbours as the tips bow down.
    // Keep this plan area in the survey instead of changing colour by LOD.
    const reach = long ? (.15+.415*outer)*(.85+.17*d) : (.145+.32*outer)*(.84+.17*d)
    const length = long ? .70+.47*b : .355+.264*b
    const radius = long ? .0144*(.65+.65*c) : .0165+.006*c
    const curl = long ? outer**1.5*(.49+.44*v) : .15*outer
    const lean = long ? .052*(variant-1)+.075*(phase-.5) : .052+.104*phase
    for (let i=0; i<=n; i++) {
      const t = long && coarse ? archStation(i/n,length,reach,curl) : i/n
      const travel = reach*(.26*t+.74*t*t)
      const r = (long ? .024+.036*outer : .009+.011*outer)+travel
      const sway = .043*sin(PI*t)*sin(j*3.1)+.032*(u-.5)
      const y = -.035+length*t*(1-curl*t*t)
      const twist = (a-.5)*(long ? 1.3 : .80)+(d-.5)*t*(long ? 2.8 : .76)
      const width = radius*(long ? 1-.97*t**2.6 : 1-.056*t)
      for (let l=0; l<cols; l++) {
        const q = 2*l/(cols-1)-1
        const lip = width*(.33*abs(q)+q*sin(twist)), z = sway+width*q*cos(twist)
        const along = r-lip*(1-.73*t*outer)
        // A scissor cut runs slightly across the blade. A torn fibre
        // changes the end of the rib without narrowing the blade.
        const cut = q*(.004*(a-.5)+.012*(u-.5)*t**5)+
          (1-abs(q))*(.014*(phase-.54)-.015*c**5)*t**8
        const lift = lip*outer*t+(long ? 0 : cut)
        const light = (.66+.57*hue)*(.42+.73*t**.52)*(1+.09*q)
        // A sparse subset stays upright after the low blades disappear.
        // Share the same anchors and indices on both sides of the switch.
        upright.push((j+variant)%(long ? 3 : 2)===0 ? 1 : 0)
        const p = w.point(x0+along*sx-z*sz+lean*t*t,y+lift,z0+along*sz+z*sx,light,t,.5+.5*q)
        if (!long) {
          // Red carries the lighting used by both projections. Pack the
          // drying and break values in the remaining two channels.
          w.color[3*p+1] = v
          w.color[3*p+2] = phase
          // In quad(a,b,c,d) the transverse cut is c to d, in the second triangle.
          if (coarse && i===n && d<.72 && l===(b<.5 ? 2 : 1)) edges.push([w.index.length+3,a])
        }
        if (i && l) w.quad(p-cols-1,p-cols,p,p-1)
      }
    }
  }
  const splits = fray(w,upright,edges)
  const g = w.finish()
  g.setAttribute('soil_upright',new Float32BufferAttribute(upright,1))
  if (coarse) foldBlades(g,coarse,steps,subdivisions,splits)
  else if (!long) cutTips(g)
  return g
}

// A standing layer between the detailed crowns. The lower leaves spend
// one triangle each. Longer flags bend over a shoulder and narrow to a
// point. Spread the sockets across the gaps between neighbouring crowns.
export function tillers(w,variant) {
  const upright = []
  for (let j=0; j<16; j++) {
    const [a,b,c,d] = hash4(j,variant,1838)
    const [u,v,blade,lift] = hash4(j,variant,1839)
    const angle = 2.4*j+1.3*a+variant
    const x = .49*(u-.5), z = .49*(v-.5)
    const fx = cos(angle), fz = sin(angle)
    const r = (.014+.006*c)*(variant===0 ? .87 : variant===1 ? 1.08 : 1)
    const roll = .68*(a-.5)
    const flag = (j+variant)%4===0
    const height = flag ? .82+.21*b : .44+.53*b
    const reach = (.18+.22*d)*(variant===0 ? .82 : variant===2 ? 1.13 : 1)
    const bend = (flag ? .18+.14*lift : .092)*(variant===0 ? .71 : 1)
    const gain = .69+.57*blade
    function point(t,q,run,y,light) {
      const along = reach*run+roll*q*r
      const side = r*q+.052*(v-.5)*t
      const px = x+fx*along-fz*side+bend*t*t, pz = z+fz*along+fx*side
      const scale = .69/Math.max(.69,Math.hypot(px,pz))
      return w.point(px*scale,y,pz*scale,
        gain*light*(1+.11*q),t,.5+.5*q)
    }
    const p = point(0,-1,0,-.021,.46)
    point(0,1,0,-.021,.46)
    if (flag) {
      point(.57,-.73,.32,height*.69,.93)
      point(.57,.73,.32,height*.69,.93)
      point(1,0,1,height,1.15)
      w.quad(p,p+1,p+3,p+2)
      w.index.push(p+2,p+3,p+4)
    } else {
      point(1,0,1,height,1.12)
      w.index.push(p,p+1,p+2)
    }
    // Carry two flags and five lower tips across the oblique handoff.
    const retain = [0,2,5,7,8,11,13].includes((j+variant)%16) ? 1 : 0
    for (let k=p; k<w.pos.length/3; k++) upright.push(retain)
  }
  const g = w.finish()
  g.setAttribute('soil_upright',new Float32BufferAttribute(upright,1))
  return g
}

// A bent culm with alternating spikelets. One head stays tight, the
// other opens into a small branching panicle. Each tip has a silhouette
// from above as well as across the stand.
export function panicle(w,open) {
  const lean = open ? .36 : .23
  const centre = t=>lean*t*t
  for (let i=0; i<=3; i++) {
    const t = i/3, radius = .0032-.0017*t
    const k = w.point(centre(t),t-.014,-radius,.31+.64*t,t,0)
    w.point(centre(t),t-.014,radius,.31+.64*t,t,1)
    if (i) w.quad(k-2,k-1,k+1,k)
  }
  // The upper third of the culm is a straight span on the mesh. Seat
  // each spikelet on that span, including on the steeper open head.
  const shoulder = centre(2/3)
  const stem = t=>shoulder+(3*t-2)*(lean-shoulder)
  for (let i=0; i<10; i++) {
    const [a,b,c] = hash4(i,+open,447)
    const t = .776+.021*i, angle = 2.4*i+a
    const reach = (open ? .087 : .031)*(1.12-.061*i)*(.66+.56*b)
    const width = .004+.003*c, height = .032+.037*a
    const dx = cos(angle), dz = sin(angle)
    const point = (s,q,light)=>w.point(stem(t+s*height)+s*reach*dx-width*q*dz,
      t+s*height-.014,s*reach*dz+width*q*dx,light,s,.5+.5*q)
    const p = point(0,0,.68)
    point(.62,-1,.87)
    point(.62,1,1.13)
    point(1,0,1.21)
    w.quad(p,p+1,p+3,p+2)
  }
  return w.finish()
}

// A tapered stem or exposed root. One transverse axis stays perpendicular
// to the direction of growth and the second follows the changing pitch.
function cord(w,path,angle,radius,tip,count,light) {
  const x = cos(angle), z = sin(angle), first = w.pos.length/3
  for (let j=0; j<=count; j++) {
    const t = j/count, p = path(t), next = path(t+.001)
    const run = (next[0]-p[0])*x+(next[2]-p[2])*z, rise = next[1]-p[1]
    const len = Math.hypot(run,rise) || 1, r = radius+(tip-radius)*t
    for (let k=0; k<3; k++) {
      const a = k*tau/3, u = r*cos(a), v = r*sin(a)/len
      const m = w.point(p[0]-u*z+v*rise*x,p[1]-v*run,p[2]+u*x+v*rise*z,light*(.67+.33*t),0,.5)
      const n = first+j*3+(k+1)%3
      if (j) w.quad(m-3,m,n,n-3)
    }
  }
}

export function roots(w,variant) {
  for (let i=0; i<3; i++) {
    const a = tau*i/3+.51*sin(i+variant), x = cos(a), z = sin(a)
    const span = .33+.21*sin(i*7+variant)**2
    const path = t=>{
      const s = .041*sin(t*10+i)*sin(PI*t), r = span*t
      const lift = .018+.031*sin(PI*t)-.059*t*t+.016*sin(t*17+variant)
      return [r*x-z*s,lift,r*z+x*s]
    }
    cord(w,path,a,.016,.004,6,1)
    const p = path(.34+i*.09), b = a+.91*(i===1 ? -1 : 1)
    cord(w,t=>[p[0]+t*.16*cos(b),p[1]-.06*t,p[2]+t*.16*sin(b)],b,.006,.002,2,1.12)
  }
  return w.finish()
}

// Three broad, folded leaflets meet the top of a single curved petiole.
// The shallow notch ends the central vein. The pale chevron crosses it.
export function clover(w,variant) {
  const lift = .54+.043*variant
  const stalk = t=>[.084*t*t,lift*t-.032,.043*sin(PI*t)]
  cord(w,stalk,0,.007,.0045,5,.91)
  const [x,y,z] = stalk(1)
  for (let i=0; i<3; i++) {
    const a = i*tau/3+.14*sin(i*3+variant)
    const span = .329+.009*cos(i*4+variant), angle = .021+.049*sin(i*7+variant)
    for (let j=0; j<=10; j++) for (let k=-3; k<=3; k++) {
      // Cosine stations put more vertices at both round shoulders.
      // Pinch only the last few percent of the centre into the notch.
      const phi = PI*.938*j/10, t = .5-.5*cos(phi), q = k/3
      const along = span*t-t**12*(.004*q*q+.012*(1-abs(q))**3)
      const across = q*(.003+.15*sin(phi)**.91*(.63+.52*t))
      const rise = angle*t+.024*sin(PI*t)+.19*abs(across)
        +.012*q*sin(t*4+variant+i)*sin(phi)
      const light = (.79+.31*t)*(1+.10*(1-Math.min(1,abs(t-.64+.19*abs(q))*7)))
      const p = w.point(x+along*cos(a)-across*sin(a),y+rise,z+along*sin(a)+across*cos(a),light,t,.5+.5*q)
      if (j && k>-3) w.quad(p-8,p-7,p,p-1)
    }
  }
  return w.finish()
}

// A flat rosette takes the light between tall crowns. Each blade has
// a narrow petiole, a pair of sloping wings and a raised midrib. Turn the
// inner leaves up so they remain visible over the old grass beneath.
export function herb(w,variant) {
  for (let i=0; i<6; i++) {
    const [a,b,c,d] = hash4(i,variant,7811)
    const angle = 2.4*i+.47*a, x = cos(angle), z = sin(angle)
    const reach = .55-.031*i+.09*b, height = .09+.034*i+.08*d
    for (let j=0; j<=4; j++) {
      const t = j/4, arch = sin(PI*t), run = reach*t
      const width = .003+(.043+.046*c)*arch**1.15*(.32+1.24*t)
      const curve = (.096*a-.048)*arch
      for (let k=-1; k<=1; k++) {
        const s = width*k, side = s+curve
        const rise = -.025+height*t+.125*arch-.23*abs(s)+s*(b-.5)*t
        const light = (.66+.52*t+.19*arch)*(k ? .85+.11*d : 1.08)
        const p = w.point(run*x-side*z,rise,run*z+side*x,light,t,.5+.5*k)
        if (j && k>-1) w.quad(p-4,p-3,p,p-1)
      }
    }
  }
  return w.finish()
}

// A lone germinant in the old litter. The lower pair of broad seed
// leaves stands at right angles to the first two narrow true leaves.
export function seedling(w) {
  const stalk = t=>[.06*t*t,t*.95-.04,.042*sin(PI*t)]
  cord(w,stalk,0,.012,.008,6,.86)
  for (let i=0; i<4; i++) {
    const cotyledon = i<2, a = (i%2)*PI+(cotyledon ? 0 : PI*.47)
    const [x,y,z] = stalk(cotyledon ? .68 : 1)
    for (let j=0; j<=12; j++) for (let k=-3; k<=3; k++) {
      const t = j/12, q = k/3, arch = sin(PI*t)
      const r = (cotyledon ? .32 : .41)*t+(cotyledon ? .032*abs(q)*t**4 : 0)
      const d = q*(.004+(cotyledon ? .186*sin(PI*.87*t)**.58 : .121*arch**.7))
      const h = (cotyledon ? -.077 : .12)*t+.059*arch+abs(d)*.31+.024*q*arch*sin(i+5*t)
      const p = w.point(x+r*cos(a)-d*sin(a),y+h,z+r*sin(a)+d*cos(a),
        (cotyledon ? .79 : 1.13)*(.86+.27*t),t,.5+.5*q)
      if (j && k>-3) w.quad(p-8,p-7,p,p-1)
    }
  }
  return w.finish()
}
