// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Use the same individual plants for the survey and the fitted tiles.
// Stable world cells, visited in deposition order. A tray can request a
// border for projecting or supporting pieces without duplicating a draw.
import { hash4 } from '../hash.js'
import { clamp, smooth, swellNoise as noise } from '../surfaces/base.js'
import { step } from '../prepared.js'

const { sin, cos, PI, floor, ceil } = Math
const tau = PI*2

// Linear reflectances. A few papery sun-bleached margins survive a darker
// year's fall. Illumination, contact and wetting are applied separately.
const old = [[.187,.118,.068],[.31,.221,.143],[.225,.158,.095],[.122,.079,.049]]
const umber = [[.106,.045,.016],[.15,.067,.024],[.184,.081,.026],[.126,.049,.021]]
const wintered = [[.31,.121,.043],[.36,.181,.074],[.25,.100,.034],[.395,.208,.089],
  [.286,.136,.049],[.224,.087,.031],[.336,.168,.064],[.375,.192,.082]]
const bleached = [[.333,.254,.166],[.376,.279,.184]]
const copper = [[.33,.102,.027],[.24,.073,.023],[.42,.192,.042],[.294,.129,.054],[.185,.061,.024]]
const faded = [[.223,.116,.044],[.21,.094,.035],[.236,.167,.061],[.225,.153,.079],[.157,.081,.035]]
const straw = [[.175,.124,.058],[.277,.21,.115],[.165,.151,.060],[.129,.083,.039]]
const hay = [[.173,.123,.064],[.112,.083,.046],[.083,.055,.028],[.226,.169,.092],[.108,.104,.047]]
const wood = [[.087,.052,.03],[.122,.084,.049],[.069,.048,.035]]
const soil = [[.070,.044,.026],[.115,.071,.036],[.093,.062,.041],[.16,.112,.075]]
const tips = [[.09,.12,.021],[.129,.151,.032],[.074,.095,.023]]
const green = [[.088,.151,.021]]
const basal = [[.070,.119,.017]]
const uncut = [[.066,.17,.022],[.093,.211,.031],[.043,.121,.015],[.072,.153,.019],[.115,.186,.029]]
// The same three habits control the stem, the seed head and the leaf.
// Moisture and stand history change the odds at a socket, never its tint.
const stands = [
  {height:1.04, width:.91, density:1.05, bloom:.36, leaf:[.078,.160,.024]},
  {height:1.14, width:1.05, density:.84, bloom:.94, leaf:[.094,.171,.026]},
  {height:.84, width:1.06, density:1, bloom:.19, leaf:[.078,.148,.021]}
]

function standAt(p,draw) {
  const flower = (.08+.78*p.variety)*(1-.52*p.swale)
  const fine = .10+.29*p.species+.45*p.swale
  return draw<flower ? 1 : draw<flower+(1-flower)*fine ? 0 : 2
}
const heads = [[.265,.221,.079],[.222,.206,.063],[.309,.272,.124]]
const rosette = [[.067,.139,.014],[.085,.159,.018],[.052,.128,.018],[.086,.126,.024]]
const sprout = [[.076,.204,.028],[.084,.156,.033],[.109,.222,.038]]
const clover = [[.064,.109,.012],[.051,.105,.009],[.078,.133,.019],[.059,.124,.014]]
const cloverRate = 24

// Dense groups at the nodes of a creeping stand, with clear ground
// between colonies. Sample in world space so a runner can cross trays.
function colony(x,z,seed) {
  const bed = noise(4.7*x-2.4*z,5.3*z+2.6*x,seed+167)
  const edge = noise(8.7*x+1.3*z,8.4*z-3.1*x,seed+168)
  return smooth(.645,.86,.76*bed+.24*edge)
}

// The same small openings govern thinning, the lower layer of ochre
// straw and the broad leaves that can grow beneath a break in the grass.
function standNoise(x,z,seed) {
  return noise(3.2*x-1.6*z,4.7*z+.53*x,seed+57)
}

// A sparse field of stem positions. Use the same clearance test when
// drawing individual pieces, projecting a page or visiting a tray border.
function openings(site,scan) {
  const rate = site.wood ? 1 : cloverRate
  const col = x=>floor(x*rate)-floor(site.x0*rate)
  const row = z=>floor(z*rate)-floor(site.z0*rate)
  const w = col(site.x1)+1, h = row(site.z1)+1
  const { cells,centres } = step('soil openings',()=>{
    const cells = new Uint32Array(w*h), centres = [0]
    scan(site.x0,site.z0,site.x1,site.z1,p=>{
      cells[col(p.cx)+w*row(p.cz)] = centres.length
      centres.push(p.cx,p.cz,site.wood ? .079 : .10*p.length+.002)
    },{crowns:true})
    return {cells,centres:new Float64Array(centres)}
  })
  const reach = site.wood ? .079 : .008
  return (x,z,angle,length,width)=>{
    const l = Math.max(0,col(x-reach)), r = Math.min(w-1,col(x+reach))
    const b = Math.min(h-1,row(z+reach))
    for (let j=Math.max(0,row(z-reach)); j<=b; j++) for (let i=l; i<=r; i++) {
      const k = cells[j*w+i]
      if (!k) continue
      const radius = centres[k+2]
      const u = x-centres[k], v = z-centres[k+1]
      if (u*u+v*v>radius*radius) continue
      if (!site.wood) return true
      const along = Math.abs(u*cos(angle)+v*sin(angle))
      const across = Math.abs(v*cos(angle)-u*sin(angle))
      if (along<.53*length+.003 && across<.33*length*width+.004) return true
    }
    return false
  }
}

// Keep the same seed stream for a summer on the same soil. An autumn
// shower changes the number and colour of fresh leaves, never their sites.
export function deposits(site,forms) {
  const { seed,wood:forest,autumn,long } = site
  const types = {}
  for (const f of forms) (types[f.kind] ??= []).push(f)
  const point = {}, one = [], two = [], three = []
  function scan(left,top,right,bottom,emit,{ fines=true, shoots=fines, grassOnly=false, crowns=false, drape }={}) {
    function cells(kind,rate,band,layer=band) {
      const row = types[kind], salt = seed+band*97+3946
      const minI = floor(Math.max(site.x0,left)*rate), maxI = ceil(Math.min(site.x1,right)*rate)
      const minJ = floor(Math.max(site.z0,top)*rate), maxJ = ceil(Math.min(site.z1,bottom)*rate)
      for (let j=minJ; j<maxJ; j++) for (let i=minI; i<maxI; i++) {
        const [u,v,keep,b] = hash4(i,j,salt,one)
        const x = (i+u)/rate, z = (j+v)/rate
        if (x<left || x>=right || z<top || z>=bottom || !site.inside(x,z)) continue
        const patch = kind==='clover' ? colony(x,z,seed) : 1
        if (keep>patch) continue
        site.read(x,z,point)
        if (drape) drape(x,z,point)
        const { drift,moss,damp,rock,root,hollow,tone } = point
        const space = 1-Math.max(root,rock)
        const [a,c,d,e] = hash4(i,j,salt+1,two)
        let angle = a*tau, length, width = 1, curl = 1, age = 0, pigment, gain = 1
        let variant = floor(c*row.length), habit
        if (kind==='beech') {
          const fresh = band===3
          const amount = fresh ? .12+1.09*drift : band===1 ? .07+.83*drift : .16+.83*drift
          const retention = autumn ? amount*(1-.82*moss)*(.23+.77*space) :
            (.84+.24*drift)*(1-.88*moss*moss)*(.14+.86*space)
          if (keep>retention) continue
          // A single worn form occurs on a small fraction of old leaves.
          if (!fresh) variant = 3+floor(c*3)
          else if (c<.82) variant = floor(c*3/.82)
          if (variant===4 && (fresh || b>.19)) variant = d>.5 ? 3 : 5
          age = fresh ? .09+.31*d : .55+.41*d
          // 52–86 mm blades. The flared stalk brings the full span
          // to 60–99 mm. Keep the same centres and rotation stream.
          length = fresh ? .057+.031*e**.36 : .0535+.0345*Math.sqrt(e)
          width = (.77+.43*d)*(fresh ? 1.075 : 1)
          curl = (autumn ? (fresh ? .61+.58*b : .23+.49*b) : .115+.042*layer+.145*b)*(1-.29*damp)
          angle += (noise(x*.91,z*.77,seed+631)-.5)*2.1
          // Keep the autumn scatter fixed. A few old blades settle
          // together in the lee of the same low bank through summer.
          if (drape && b<.87*point.trap)
            angle = point.contour+(c>.5 ? PI : 0)+(a-.5)*1.31
          else if (!autumn && b<.67*point.trap)
            angle = (c>.5 ? PI : 0)+(a-.5)*1.8+1.6*noise(.72*x,.78*z,seed+523)
          if (!autumn && occupied(x,z,angle,length,width)) continue
          pigment = autumn ? (fresh ? copper : old) :
            layer<2 ? umber : layer>=3 && c>.948 ? bleached : wintered
          gain = autumn ? (fresh ? 1.08 : .92)*(.78+.46*b) :
            (.82+.051*layer)*(.84+.32*b)*(.78+.41*tone)
          gain*=autumn ? .96+.17*point.trap : .93+.34*point.trap
        } else if (kind==='scrap') {
          if (keep>space*(1-moss)*(.21+.55*drift+.18*hollow)) continue
          length = .006+.034*e*e
          width = .34+.94*d
          curl = .44+.49*b
          pigment = b>.63 ? faded : old
          gain = .57+.65*d
        } else if (kind==='twig') {
          if (keep>.27+.56*drift) continue
          length = .067+.192*e*e
          width = .54+.41*d
          curl = .44+.36*b
          pigment = wood
        } else if (kind==='husk') {
          if (keep>(.22+.58*drift)*space*(1-.8*moss)) continue
          length = .025+.018*e
          width = .79+.39*b
          curl = .88+.44*d
          pigment = wood
          gain = 1.38
        } else if (kind==='skeleton') {
          if (keep>space*(1-moss)*(.33+.34*damp)) continue
          length = .056+.029*e
          width = .77+.28*d
          curl = .46+.37*b
          age = .82
          if (!autumn && occupied(x,z,angle,length,width)) continue
          pigment = bleached
          gain = .94
        } else if (kind==='seedling') {
          if (keep>.23*space*(1-moss)) continue
          length = .052+.021*e
          pigment = sprout
        } else if (kind==='clover') {
          if (keep>space*(1-.56*moss)*patch) continue
          // Keep the petiole among the grass tips even on a small head.
          // Each folded leaflet spans about 31% of the rosette diameter.
          length = .0305+.0175*e*e
          curl = ((long ? .059 : .048)+.021*b)/length
          width = 1+.08*d
          pigment = clover
        } else if (kind==='herb') {
          const gap = Math.max(.85*moss,1-smooth(.17,.55,standNoise(x,z,seed)))
          if (keep>space*(1-.27*moss)*(.085+.93*gap) || occupied(x,z)) continue
          length = .081+.038*e
          width = .87+.34*d
          curl = .78+.48*b
          gain = .88+.29*tone
          pigment = rosette
        } else if (kind==='turf') {
          // Thin the lower mat at the moss fringe. Keep the taller
          // blades interlocking across the edge of a colony.
          const stand = (1-.31*smooth(.018,.45,moss))*(.98+.15*drift+.11*tone)
          if (keep>space*stand*(site.drought ? .41 : 1)) continue
          length = .124+.024*e
          width = .86+.17*d
          curl = .78+.48*b
          pigment = basal
          gain = .85+.14*tone
        } else if (kind==='tillers' || kind==='panicle') {
          // A separate set of sockets crosses the spaces left by the
          // detailed crowns. Taller seed heads lean with their neighbours.
          const head = kind==='panicle'
          const form = standAt(point,c)
          habit = stands[form]
          const cover = head ? habit.bloom*(1-point.trail) :
            habit.density*(.96+.11*drift)*(1-.22*point.trail)
          if (keep>space*cover*(1-.38*moss)) continue
          variant = head ? +(form===1) : form
          length = head ? .211+.072*e : .133+.065*e
          width = (.91+.14*d)*habit.width
          curl = (head ? .91+.20*b : .82+.34*b)*habit.height*(1-.77*point.trail)
          angle = .62+1.85*(point.species-.5)+(a-.5)*(head ? 2.4 : 3.8)
          angle+=.61*(form-1)-.32*point.swale
          pigment = head ? heads : null
          gain = (.82+.21*tone)*(.85+.36*d)
        } else if (kind==='grass') {
          const density = standNoise(x,z,seed)
          const stand = long ? (1-.82*moss)*(.08+.27*drift+.88*smooth(.23,.66,density)) :
            (1-.28*moss)*(.85+.16*drift+.18*smooth(.25,.68,density))*
              Math.max(site.drought ? 0 : .72,smooth(.04,.18,density))
          if (keep>space*stand || occupied(x,z)) continue
          length = long ? .126+.076*e : .074+.008*e
          width = long ? .77+.37*d : .97+.05*d
          curl = long ? .73+.28*b : .91+.16*b
          if (long) curl*=1-.76*point.trail
          pigment = long ? uncut : green
          gain = long ? (.68+.67*tone)*(.85+.26*b) : .90+.18*tone
          if (!long) angle = .9273+(point.lay<0 ? PI : 0)+1.64*(a-.5)+.22*(point.species-.5)
        } else if (kind==='stalk' || kind==='thatch') {
          const flat = kind==='thatch'
          const mat = flat ? .72+.56*noise(7.7*x-2*z,9.3*z,seed+667) : .72
          const gap = flat && long ? Math.max(.77*moss,1-smooth(.19,.57,standNoise(x,z,seed))) : 0
          const density = flat ? .52+.64*drift+.4*gap : .11+.99*drift
          if (keep>density*mat*(1-(.53-.28*gap)*moss)*space) continue
          length = flat ? (long ? .079+.109*e : .043+.066*e) : long ? .058+.119*e : .013+.046*e
          width = .56+.59*b
          if (flat) width*=.95+.49*e+.32*gap
          curl = .38+.74*d
          angle = (c>.5 ? PI : 0)+(a-.5)*(long ? (flat ? 1.72 : 2.85) : 4.14) +
            2.2*noise(.51*x,.82*z,seed+624)+.35*sin(2*z+x)
          pigment = flat && b>.42*gap ? hay : straw
          gain = (.72+.59*d)*(flat ? .69+.55*tone : .80+.41*tone)*(.86+.31*point.cured+.15*gap)
        } else if (kind==='cast') {
          if (keep>clamp(.055+.53*damp+.13*hollow)*(1-.89*moss)*space) continue
          length = (.021+.038*e)/3
          width = .68+.47*b
          curl = .67+.39*d
          pigment = soil
          gain = 1.03
        } else if (kind==='cushion') {
          if (keep>smooth(.04,.44,moss)*(.65-.31*moss)) continue
          length = .013+.023*e
          width = .51+.48*b
          curl = .63+.38*d
          pigment = tips
          gain = .72+.97*tone
        } else if (kind==='moss') {
          if (keep>smooth(.019,.37,moss)*(.21+.32*tone+.36*moss)) continue
          length = .005+.011*e
          width = .62+.52*d
          curl = .59+.60*b
          pigment = tips
          gain = .89+.76*tone
        } else {
          if (keep>space*(1-.85*moss)*(.36+.51*tone)*(forest ? .56 : 1)) continue
          length = .0028+.0155*e**3
          width = .68+.73*b
          curl = .36+.65*d
          gain = (forest ? .76 : 1.22)*(.71+.79*b)
          pigment = soil
        }
        // Do not hang a free tip over the outside edge of a finite bed.
        const margin = length*(kind==='twig' || kind==='grass' || kind==='tillers' ? .74 : .68)
        if (x-site.x0<margin || site.x1-x<margin || z-site.z0<margin || site.z1-z<margin) continue
        const [hue,phase] = hash4(i,j,salt+2,three)
        const rgb = pigment ? pigment[floor(hue*pigment.length)] : habit.leaf
        let red = rgb[0], leafGreen = rgb[1], blue = rgb[2]
        if (kind==='grass' || kind==='turf' || kind==='tillers') {
          const { species,cured,lay } = point
          // The lower leaves and the cut blades share a stand colour.
          // Only the light on an individual bent blade varies at this scale.
          gain*=1+.055*lay
          if (!long) {
            red*=.91+.19*species+.30*cured
            leafGreen*=1.01-.014*species+.11*cured
            blue*=.90+.10*cured
          } else {
            // A few whole sheaths ripen to straw. Neighbouring sockets
            // often remain green on the same dry shoulder.
            if (kind==='tillers' && hue<.012+.072*cured) {
              red = .184
              leafGreen = .156
              blue = .053
            }
            // Flattened stems show their faded backs along the tread.
            red*=1+1.64*point.trail
            leafGreen*=1-.21*point.trail
            blue*=1+.94*point.trail
          }
        }
        if (kind==='grass' && fines && hue<(long ? .46 : .24)) {
          const len = .046+.04*b
          emit({ model:types.root[+(d>.5)], kind:'root', band:15, layer:0,
            cx:x,cz:z,dx:len*cos(angle),dz:len*sin(angle),length:len,breadth:len,
            curl:1,flat:1,age,phase,y:point.y,rgb:[.17*gain,.098*gain,.046*gain] })
        }
        emit({ model:row[variant], kind, band, layer, cx:x, cz:z, dx:length*cos(angle), dz:length*sin(angle),
          length, breadth:length*width, curl, flat:curl, age, phase, y:point.y,
          lay:kind==='grass' && !long ? point.lay : undefined,
          rgb:[red*gain,leafGreen*gain,blue*gain] })
      }
    }
    const crownsOnBed = ()=>forest ? cells('seedling',1,65) : cells('clover',cloverRate,16)
    if (crowns) return crownsOnBed()
    function grass() {
      cells('grass',long ? 19 : 23,14)
      if (long) {
        cells('tillers',17,20)
        cells('panicle',6,21)
      }
    }
    const base = ()=>{ if (!long) cells('turf',14,17) }
    if (grassOnly) return grass()
    if (forest) {
      if (fines) cells('scrap',20,10)
      cells('beech',14,0)
      cells('beech',12,1)
      // The summer bed retains last autumn's pressed leaves. Distinct
      // addresses give independent offsets within each of the five strata.
      if (!autumn) {
        cells('beech',21,11,2)
        cells('beech',21,12,3)
        cells('beech',20,13,4)
      }
      cells('twig',4,2)
      if (autumn) cells('beech',19,3)
      cells('husk',3,4)
      cells('skeleton',3,56)
      if (!autumn) crownsOnBed()
    } else {
      cells('thatch',long ? 31 : 30,9)
      cells('stalk',long ? 22 : 26,5)
      cells('cast',2,6)
      base()
      if (long) cells('herb',11,19)
      crownsOnBed()
      grass()
    }
    if (fines) cells('crumb',35,7)
    if (shoots) {
      // In a closed sward only a few sockets reach the sky. Probe
      // closer together there, then cull buried shoots in placeTile.
      const closed = !forest && !long
      cells('cushion',closed ? 39 : 28,18)
      cells('moss',closed ? 91 : 59,8)
    }
  }
  const occupied = !autumn && openings(site,scan)
  return scan
}
