// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Replaced the cut turf cards with a lower tier of individual blades.
// Close forms for the two soil beds. X is the long axis in units of
// piece length. Z is scaled independently, Y is fitted to the stack.
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { hash4 } from '../hash.js'
import { form } from '../litter/forms.js'
import { blade, bladeWidth } from './beech.js'
import { lowerBlades } from './turf.js'
import { clover, grass, herb, panicle, roots, seedling, tillers } from './cover.js'

const { sin, cos, PI } = Math
const tau = 2*PI

function writer() {
  const pos = [], color = [], uv = [], index = []
  function point(x,y,z,light=1,u=x+.5,v=z+.5) {
    pos.push(x,y,z)
    color.push(light,light,light)
    uv.push(u,v)
    return pos.length/3-1
  }
  function quad(a,b,c,d) { index.push(a,b,c, a,c,d) }
  function finish() {
    const g = new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(pos,3))
    g.setAttribute('color',new Float32BufferAttribute(color,3))
    g.setAttribute('uv',new Float32BufferAttribute(uv,2))
    g.setIndex(index)
    g.computeVertexNormals()
    return g
  }
  return { point, quad, finish, index, pos, color, uv }
}

// Match the diagonal of the coarse quad, including a half-step across
// the curled margin. The same weights drive position and lighting.
function onSheet(row,rail,add) {
  const i = Math.floor(row/4), j = Math.floor(rail/2)
  const a = i*5+j, u = row/4-i, v = rail/2-j
  add(a,1-Math.max(u,v))
  if (u!==v) add(a+(u>v ? 5 : 1),Math.abs(u-v))
  if (u && v) add(a+6,Math.min(u,v))
}

// Cut a small opening in one patch of the worn blade. Its two inset
// rims share a wall. At the fold distance they contract to a point on
// the parent patch, closing a small hole without alpha testing.
function perforate(w,parent,layer,corners) {
  const centre = [0,0,0]
  for (const id of corners) for (let c=0; c<3; c++) centre[c]+=.25*parent[3*id+c]
  const start = w.pos.length/3
  for (let side=0; side<2; side++) {
    const base = start+8*side
    for (let i=0; i<8; i++) {
      const a = i*tau/8-3*PI/4
      const u = .5+.20*cos(a), v = .5+.39*sin(a)
      const weights = [(1-u)*(1-v),u*(1-v),u*v,(1-u)*v]
      const read = (data,stride,c)=>corners.reduce((sum,id,j)=>
        sum+weights[j]*data[(id+side*layer)*stride+c],0)
      w.point(read(w.pos,3,0),read(w.pos,3,1),read(w.pos,3,2),side ? .46 : .68,
        read(w.uv,2,0),read(w.uv,2,1))
      parent.push(...centre)
    }
    for (let i=0; i<4; i++) {
      const a = corners[i]+side*layer, b = corners[(i+1)%4]+side*layer
      const l = base+2*i, r = base+(2*i+2)%8
      if (side) w.index.push(a,l,l+1, a,l+1,b, b,l+1,r)
      else w.index.push(a,l+1,l, a,b,l+1, b,r,l+1)
    }
  }
  for (let i=0; i<8; i++) {
    const a = start+i, b = start+(i+1)%8
    w.quad(a,b,b+8,a+8)
  }
}

// The smooth blade and the folded proxy use the same stations. The close sheet
// has a separate underside and a cut wall following the rolled edge.
export function beechLeaf(variant, close) {
  const source = [], rgb = [], uv = []
  blade(variant,source,rgb,uv)
  // Keep the full arc where the margin rolls over. The flatter wing
  // needs only two spans on either side of the central rib.
  const rails = close && variant===2 ? [0,1,2,3,4,6,8] :
    close && variant===5 ? [0,2,4,5,6,7,8] : [0,2,4,6,8]
  const w = writer(), parent = [], rows = close ? 36 : 9, cols = rails.length
  const rim = [], holes = [], layer = (rows+1)*cols
  function station(i,j) {
    const k = (close ? i : 4*i)*9+rails[j]
    const p = w.point(source[k*3],source[k*3+1],source[k*3+2],rgb[k*3],uv[k*2],uv[k*2+1])
    if (close) {
      parent.push(0,0,0)
      onSheet(i,rails[j],(id,weight)=>{
        const q = Math.floor(id/5)*36+2*(id%5)
        for (let a=0; a<3; a++) parent[p*3+a]+=weight*source[q*3+a]
      })
    }
    if (!i || !j) return
    if (close && variant===4 && ((i===11 && j===2) || (i===18 && j===4) ||
        (i===24 && j===2) || (i===26 && j===1))) holes.push([p-cols-1,p-cols,p,p-1])
    else w.quad(p-cols-1,p-cols,p,p-1)
  }
  for (let i=0; i<=rows; i++) for (let j=0; j<cols; j++) station(i,j)
  if (close) {
    const top = w.finish(), n = top.attributes.normal
    const depth = .00185
    for (let k=0; k<layer; k++) {
      w.point(w.pos[k*3]-depth*n.getX(k),w.pos[k*3+1]-depth*n.getY(k),w.pos[k*3+2]-depth*n.getZ(k),
        w.color[k*3]*.83, w.uv[k*2],w.uv[k*2+1])
      parent.push(parent[3*k],parent[3*k+1],parent[3*k+2])
    }
    top.dispose()
    const end = w.index.length
    for (let i=0; i<end; i+=3) w.index.push(w.index[i]+layer,w.index[i+2]+layer,w.index[i+1]+layer)
    for (let j=0; j<cols-1; j++) rim.push(j)
    for (let i=0; i<rows; i++) rim.push(i*cols+cols-1)
    for (let j=cols-1; j>0; j--) rim.push(rows*cols+j)
    for (let i=rows; i>0; i--) rim.push(i*cols)
    for (let i=0; i<rim.length; i++) {
      for (const k of [rim[i],rim[i]+layer]) {
        w.point(w.pos[k*3],w.pos[k*3+1],w.pos[k*3+2],k<layer ? .78 : .49,w.uv[k*2],w.uv[k*2+1])
        parent.push(parent[3*k],parent[3*k+1],parent[3*k+2])
      }
      const a = 2*layer+i*2, b = 2*layer+(i+1)%rim.length*2
      w.quad(a,a+1,b+1,b)
    }
    for (const patch of holes) perforate(w,parent,layer,patch)
  }
  // The cut, slightly flared petiole is shared across the handoff.
  const base = w.pos.length/3
  for (let j=0; j<=3; j++) for (let i=0; i<4; i++) {
    const t = j/3, a = tau*i/4, r = .0072+.005*t**5+.0024*(1-t)**4
    const x = -.488-.146*t, y = source[13]+.024*sin(PI*t)+r*cos(a)
    const z = .025*sin(t*PI+variant)*t+r*sin(a)
    w.point(x,y,z,.66+.24*t+.13*cos(a),.018*(1-t),.5+.003*sin(a))
    parent.push(x,y,z)
    if (j) {
      const l = base+4*j+i, q = base+4*j+(i+1)%4
      w.quad(l-4,l,q,q-4)
    }
  }
  w.quad(base,base+1,base+2,base+3)
  w.quad(base+12,base+15,base+14,base+13)
  const g = w.finish()
  if (close) g.setAttribute('fold',new Float32BufferAttribute(parent,3))
  g.userData.sheet = layer
  g.userData.rails = rails
  return g
}

// A skeleton has a petiole, a midrib and eight paired secondary veins.
// Run sparse cross-links between the ribs. The space between is empty,
// including in the coverage and contact projections.
function skeleton() {
  const w = writer()
  function point(t,r,light) {
    const x = t-.5, z = r+.019*sin(PI*t)*sin(t*5)
    const y = .019+.035*x*x+.23*Math.abs(r)+.016*sin(7*t+6*r)+.012*r*sin(13*t)
    return w.point(x,y,z,light,Math.max(0,t),.5+r)
  }
  function strand(a,b,r,s,shade) {
    const x = b[0]-a[0], z = b[1]-a[1], length = Math.hypot(x,z)
    const dx = z/length, dz = -x/length
    const k = point(a[0]+r*dx,a[1]+r*dz,shade)
    point(a[0]-r*dx,a[1]-r*dz,shade*.82)
    point(b[0]-s*dx,b[1]-s*dz,shade*.91)
    point(b[0]+s*dx,b[1]+s*dz,shade*1.14)
    w.quad(k,k+1,k+2,k+3)
  }
  let base = [-.126,0]
  for (let i=0; i<=12; i++) {
    const t = i/12, end = [t,0]
    strand(base,end,.008-.005*t,.0076-.005*t,1.14)
    base = end
  }
  for (const sign of [-1,1]) {
    let last
    for (let j=0; j<8; j++) {
      const t = (sign<0 ? .061 : .048)+j*.114
      // Find the intersection of this rib with the original outline.
      let a = 0, b = .33
      for (let k=0; k<9; k++) {
        const r = (a+b)/2, u = t+.79*r
        if (u<=1 && r<bladeWidth(u)) a = r
        else b = r
      }
      const rib = f=>[t+.79*a*f,sign*a*f]
      for (let k=0; k<4; k++)
        strand(rib(k/4),rib((k+1)/4),.0042-.0006*k,.0036-.0006*k,1.09)
      if (last) for (let k=0; k<6; k++) {
        const [u,v,d,e] = hash4(k,j,sign+471)
        if (d<.17) continue
        const s = .095+.15*k+.1*u, p = last(s), q = rib(s+.14*(v-.5))
        const joint = [(p[0]+q[0])*.5+.023*(e-.5),(p[1]+q[1])*.5+.016*(v-.5)]
        strand(p,joint,.0013,.0011,.94)
        strand(joint,q,.0011,.0013,1)
        if (e>.57) strand(joint,rib(Math.min(1,s+.16)),.001,.0007,.87)
      }
      // Patches of paper cling to the rim and the foot of a vein.
      if (last && j!==3 && j!==6) {
        strand(last(1),rib(1),.003,.002,.96)
        const [u,v] = hash4(j,sign,803)
        const inner = u>.63, start = inner ? 0 : 1
        const reach = inner ? .13 : -.095
        const k = point(...last(start),.56)
        point(...last(start+reach*(.32+v)),.69)
        point(...rib(start+reach*(.48+u)),.63)
        point(...rib(start),.73)
        w.quad(k,k+1,k+2,k+3)
      }
      last = rib
    }
  }
  return w.finish()
}

// Four split valves curl away from a shared cup. The dark outer bristles
// lean towards each tip. Open gaps reveal the smooth pale inner surface.
export function cupule(variant) {
  const w = writer()
  function wall(part,t,v,inside=0) {
    const a = part*PI/2 + v*(.76-.69*t**2.5) + .11*t*sin(part+variant)
    const open = .31+.095*sin(part*4+variant)+.039*variant
    const r = .079+open*t+.065*sin(t*PI)-.023*inside
    const y = .018+.22*t+.10*sin(t*PI)+.086*t*t*cos(part*5+variant)
      +.046*v*v*t+.023*inside
    return [r*cos(a),y,r*sin(a)]
  }
  for (let k=0; k<4; k++) {
    const base = w.pos.length/3
    for (let side=0; side<2; side++) for (let j=0; j<=5; j++) for (let i=0; i<=4; i++) {
      const t = j/5, v = i*.5-1
      const p = w.point(...wall(k,t,v,side),side ? 1.18+.41*t : .56+.59*t,t,.5+.5*v)
      if (j && i) {
        if (side) w.quad(p-6,p-5,p,p-1)
        else w.quad(p-6,p-1,p,p-5)
      }
    }
    for (let j=0; j<5; j++) {
      const p = base+j*5
      w.quad(p,p+30,p+35,p+5)
      w.quad(p+4,p+9,p+39,p+34)
    }
    for (let i=0; i<4; i++) {
      const p = base+i
      w.quad(p+25,p+55,p+56,p+26)
      w.quad(p,p+1,p+31,p+30)
    }
    for (let i=0; i<22; i++) {
      const [a,b,c,d] = hash4(k,i,variant+723)
      const t = .1+.81*a, v = 1.79*b-.895
      const [x,y,z] = wall(k,t,v)
      const s = .17+.34*c
      const p = w.point(...wall(k,t-.046,v-.063),.37)
      w.point(...wall(k,t+.04,v-.047),.66)
      w.point(...wall(k,t,v+.09),.78)
      w.point(x*(1+s),y+.08*(t-.46)+.026*d,z*(1+s),1.44)
      w.index.push(p,p+1,p+3, p+1,p+2,p+3, p+2,p,p+3)
    }
  }
  for (let i=0; i<12; i++) {
    const a = tau*i/12, b = tau*(i+1)/12
    w.index.push(w.point(0,.044,0,.39),w.point(.11*cos(b),.036,.11*sin(b),.56),
      w.point(.11*cos(a),.036,.11*sin(a),.56))
  }
  return w.finish()
}

// Bits of last year's lamina still attached to a stiff segment of vein.
// One torn margin can all but disappear while its neighbour stays broad.
function scrap(variant) {
  const w = writer()
  for (let j=0; j<=6; j++) {
    const [a,b,c,d] = hash4(j,variant,571)
    const t = j/6, base = .046*sin(5*t+variant)
    for (let i=-1; i<=1; i++) {
      const z = i*(i===-1 ? .022+.23*a*a : .017+.18*b)
      const p = w.point(t-.5+z*(c-.48),.06+.056*sin(PI*t)+.18*z+.032*d+Math.abs(z)*b,
        base+z,i ? .64+.39*c : 1.21)
      if (j && i>-1) w.quad(p-4,p-3,p,p-1)
    }
  }
  return w.finish()
}

// Irregular, touching extrusions in a loose helical cast. Pellet support
// overlaps the preceding turn. The base sinks slightly into the loam.
export function wormCast(variant) {
  const w = writer()
  for (let j=0; j<22; j++) {
    const [a,b,c,d] = hash4(variant,j,810)
    const t = j/21, phase = t*(11.7+variant*1.6)
    const r = .37*(1-.79*t)+.07*(b-.5)
    const x = r*cos(phase), y = .027+.32*t+.074*(c-.5), z = r*sin(phase)
    const size = .101+.063*a-.032*t, gain = .78+.46*d
    const base = w.pos.length/3
    w.point(x,y-size*.82,z,.51)
    for (let k=0; k<2; k++) for (let i=0; i<6; i++) {
      const q = tau*i/6+k*.39, width = size*(.94+.14*sin(5*q+phase))
      const run = width*.27*sin(phase-q)
      w.point(x+cos(q)*width-run*sin(phase),y+(k-.5)*size,z+sin(q)*width+run*cos(phase),gain*(.77+.34*k))
    }
    w.point(x,y+size*.81,z,gain*1.19)
    for (let i=0; i<6; i++) {
      const l = base+1+i, q = base+1+(i+1)%6
      w.index.push(base,l,q,base+13,q+6,l+6)
      w.quad(l,l+6,q+6,q)
    }
  }
  return w.finish()
}

// A hollow cut end and a swollen joint catch the light even edge on.
// Longer dead culms kink at the node and lie across the shorter fibres.
export function culm(long,variant,close=true) {
  const w = writer(), n = (long ? 4 : 2)*(close ? 2 : 1), sides = close ? 6 : 3
  const r = long ? .009 : .028, kink = (variant-1)*.26+.09
  const centre = t => [t-.5, r+.056*sin(PI*t)+.017*sin(7*t+variant),
    .047*sin(4*t+variant)+kink*Math.max(0,t-.53)]
  for (let j=0; j<=n; j++) for (let i=0; i<sides; i++) {
    const t = j/n, a = tau*i/sides, [x,y,z] = centre(t)
    const node = j===Math.ceil(n/2)
    const d = r*(node ? 1.32 : 1-.22*t)
    const p = w.point(x+(j===n ? r*.66*sin(3*a+variant):0),y+d*cos(a),z+d*sin(a),
      (node ? .76 : 1)+.14*cos(a),t,i/sides)
    const q = j*sides+(i+1)%sides
    if (j) w.quad(p-sides,q-sides,q,p)
  }
  // The simplified culm is still a closed prism seen from the side.
  // Alternate rings and rails converge onto the retained stations.
  const parent = []
  if (close) for (let j=0; j<=n; j++) for (let i=0; i<sides; i++) {
    const l = i-i%2, h = (i+i%2)%sides
    const a = (j-j%2)*sides, b = (j+j%2)*sides
    for (let c=0; c<3; c++) parent.push(.25*(
      w.pos[3*(a+l)+c]+w.pos[3*(a+h)+c]+w.pos[3*(b+l)+c]+w.pos[3*(b+h)+c]))
  }
  for (const j of [0,n]) {
    if (!close) {
      const start = j*sides
      w.index.push(start,start+(j ? 1 : 2),start+(j ? 2 : 1))
      continue
    }
    const base = w.pos.length/3, [x,y,z] = centre(j/n)
    const rim = [w.pos[3*j*sides],y,z]
    for (let i=0; i<sides; i++) {
      const a = tau*i/sides
      w.point(x,y+.53*r*cos(a),z+.53*r*sin(a),1.33)
      parent.push(...rim)
    }
    const end = w.point(x+(j ? -1 : 1)*2*r,y,z,.18)
    parent.push(...rim)
    for (let i=0; i<sides; i++) {
      const k = (i+1)%sides
      const l = j ? i : k, h = j ? k : i
      w.quad(j*sides+l,j*sides+h,base+h,base+l)
      w.index.push(base+l,base+h,end)
    }
  }
  const g = w.finish()
  if (close) g.setAttribute('fold',new Float32BufferAttribute(parent,3))
  return g
}

// Loose fans of dead sheaths. Flatten the blades at different angles and
// leave an open seam in the folds. A few papery tips turn back upwards.
function thatch(long,variant) {
  const w = writer(), n = long ? 6 : 4
  for (let k=0; k<4; k++) {
    const [a,b,c,d] = hash4(k,variant,5711)
    const span = k ? .47+.46*a : 1, angle = k ? (b-.5)*3.3 : 0
    const radius = (long ? .016 : .027)*(.67+.78*d)
    const sx = cos(angle), sz = sin(angle)
    const turn = (variant+k)%3, sign = (k+variant)%2 ? 1 : -1
    for (let j=0; j<=n; j++) {
      const t = j/n, tip = t**5, fold = Math.max(0,t-.65)
      const bend = sin(t*PI)*(.026+.096*c)*sign
      const twist = .41*sin(t*(5+turn)+2*variant)+sign*fold*(.75+1.79*turn)
      const taper = turn===1 ? 1-.34*t : 1-.91*t**(turn ? 2 : 5)
      const width = radius*taper*(.72+.28*sin(t*PI))
      for (let i=-1; i<=1; i++) {
        const d = width*i*(i===sign && j===n-1 ? .57 : 1)
        const x = span*(t-.5-.08*turn*fold-.018*i*tip)+(k ? .14*(c-.5) : 0)
        const y = .011+.008*k+.017*sin(PI*t)+.079*turn*fold+d*sin(twist)-Math.abs(d)*.39
        const z = bend+d*cos(twist)+fold*sign*.12+(k ? .28*(a-.5) : 0)
        const light = (i ? .84 : 1.32)*(.88+.21*t)*(.69+.57*b)
        const p = w.point(x*sx-z*sz,y,x*sz+z*sx,light,t,.5+.5*i)
        if (j && i>-1) w.quad(p-4,p-3,p,p-1)
      }
    }
  }
  return w.finish()
}

// A short leaning stem anchors the alternating scales. The last few
// millimetres are visible from the side at the edge of a bank.
function shoot() {
  const w = writer(), phase = .6
  const x = .12*cos(phase), z = .12*sin(phase)
  for (const t of [0,.9]) for (let i=0; i<3; i++) {
    const r = .033-.017*t, a = tau*i/3
    const k = w.point(t*x+r*cos(a),.56*t-.09,t*z+r*sin(a),.45+.36*t)
    const j = (i+1)%3
    if (t) w.quad(i,k,j+3,j)
  }
  w.index.push(0,1,2, 3,5,4)
  for (let j=2; j<10; j++) {
    const t = j/10, a = phase+j*2.39
    const radius = .17+.14*sin(PI*t), height = .18+.13*t
    const u = t*x, v = t*z, h = .56*t-.09, dx = cos(a), dz = sin(a)
    const p = w.point(u,h,v,.31+.45*t)
    for (let side=-1; side<=1; side++) {
      const along = .41*radius, across = .083*side
      w.point(u+along*dx-across*dz,h+height*(side ? .48 : .76),
        v+along*dz+across*dx,(side ? .56 : 1.18)+.51*t)
    }
    w.point(u+radius*dx,h+height,v+radius*dz,1.20+.49*t)
    w.index.push(p,p+1,p+2, p,p+2,p+3, p+1,p+4,p+2, p+2,p+4,p+3)
  }
  return w.finish()
}

// A low cushion under twelve tufts. The small folded leaves share
// their base in each tuft. The outer rosettes reach past the rim so a
// grazing view breaks up into tips without a second layer of geometry.
function cushion() {
  const w = writer(), n = 11
  for (let j=0; j<2; j++) for (let i=0; i<n; i++) {
    const a = i*tau/n, r = (.43-.21*j)*(.95+.14*cos(3*a)+.11*sin(5*a))
    const y = (j ? .057 : -.064)+.024*sin(3*a+.76*j)
    const p = w.point(.03*j+r*cos(a),y,r*sin(a),.70+.32*j+.14*sin(5*a))
    if (j) {
      const q = n+(i+1)%n
      w.quad(p-n,p,q,q-n)
    }
  }
  const cap = w.point(.02,.085,-.026,1.08)
  for (let i=0; i<n; i++) w.index.push(cap,n+(i+1)%n,n+i)
  for (let i=0; i<=n; i++) {
    const phase = i*2.39996, r = .34*Math.sqrt(i/n)
    const x = r*cos(phase), z = r*sin(phase), y = .063-.48*r*r
    for (let j=0; j<(i ? 4 : 7); j++) {
      const [a,b,c,d] = hash4(i,j,109)
      const angle = phase+j*2.4+.88*a, dx = cos(angle), dz = sin(angle)
      const reach = .112+.09*b, h = .11+.079*c+.054*(1-2*r)
      const w2 = .031+.026*d
      const k = w.point(x,y,z,.47)
      for (const sign of [-1,1]) {
        const u = .39*reach, v = sign*w2
        w.point(x+u*dx-v*dz,y+h*(.23+.045*sign),z+u*dz+v*dx,.68+.27*b+.11*sign)
      }
      w.point(x+reach*dx,y+h,z+reach*dz,1.25+.51*c)
      w.index.push(k,k+1,k+3, k,k+3,k+2)
    }
  }
  return w.finish()
}

// Collapse lighting with position. Sample the coarse rails in the same
// order as the folded positions. On the back of a leaf the middle sheet
// uses the negated front normal. The cut walls vanish at the switch.
function foldSurface(fine,shape) {
  const count = fine.attributes.position.count, sheet = fine.userData.sheet
  const data = new Float32Array(count*4)
  const rings = shape.attributes.position.count/3
  function add(i,g,k,weight,sign=1) {
    const {normal,color} = g.attributes
    for (let c=0; c<3; c++) data[4*i+c]+=normal.array[3*k+c]*weight*sign
    data[4*i+3]+=color.getX(k)*weight
  }
  for (let i=0; i<count; i++) {
    if (sheet && i<sheet*2) {
      const {rails} = fine.userData, row = Math.floor((i%sheet)/rails.length)
      onSheet(row,rails[i%rails.length],(k,w)=>add(i,shape,k,w,i<sheet ? 1 : -1))
    } else if (!sheet && i<6*(rings*2-1)) {
      const row = Math.floor(i/6), col = i%6
      const l = Math.floor(col/2), r = Math.ceil(col/2)%3
      for (const j of [Math.floor(row/2),Math.ceil(row/2)]) {
        add(i,shape,j*3+l,.25)
        add(i,shape,j*3+r,.25)
      }
    } else add(i,fine,i,1)
  }
  fine.setAttribute('foldShade',new Float32BufferAttribute(data,4))
}

export function soilForms(site) {
  const forms = []
  function add(kind,count,build) {
    for (let i=0; i<count; i++) {
      const { shape, fine } = build(i)
      if (fine?.attributes.fold && !fine.attributes.foldShade) foldSurface(fine,shape)
      for (const g of [shape,fine]) if (g) {
        g.computeBoundingBox()
        g.computeBoundingSphere()
        g.name = kind+' '+i+(g===fine ? ' close' : '')
      }
      forms.push({ kind, variant:i, shape, fine })
    }
  }
  if (site.wood) {
    add('beech',6,i=>({ shape:beechLeaf(i,false), fine:beechLeaf(i,true) }))
    add('twig',3,i=>({ shape:form('wood',1,i), fine:form('wood',0,i) }))
    add('husk',2,i=>({ shape:cupule(i) }))
    add('skeleton',1,()=>({shape:skeleton()}))
    // Use the intact underside only for fitting. Thin veins can otherwise
    // pass between samples of the compressed summer mat.
    forms.at(-1).support = forms.find(f=>f.kind==='beech' && f.variant===3).shape
    add('scrap',2,i=>({ shape:scrap(i) }))
    if (site.autumn===false) add('seedling',1,()=>({shape:seedling(writer())}))
  } else {
    add('grass',3,i=>{
      const shape = grass(writer(),site.long,i)
      return { shape, fine:grass(writer(),site.long,i,shape) }
    })
    add('stalk',3,i=>({ shape:culm(site.long,i,false), fine:culm(site.long,i) }))
    add('thatch',3,i=>({ shape:thatch(site.long,i) }))
    add('cast',2,i=>({ shape:wormCast(i) }))
    if (site.long) {
      add('herb',2,i=>({ shape:herb(writer(),i) }))
      add('tillers',3,i=>({ shape:tillers(writer(),i) }))
      add('panicle',2,i=>({ shape:panicle(writer(),i) }))
    } else add('turf',2,i=>({ shape:lowerBlades(writer(),i) }))
    add('clover',3,i=>({ shape:clover(writer(),i) }))
    add('root',2,i=>({ shape:roots(writer(),i) }))
  }
  add('crumb',2,i=>({ shape:form('stone',2,i) }))
  add('moss',1,()=>({ shape:shoot() }))
  add('cushion',1,()=>({ shape:cushion() }))
  return forms
}
