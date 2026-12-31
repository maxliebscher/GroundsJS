// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Reduced shadow and multisampling cost at low quality.
import { fragments } from './earth-fragments.js'
import { pillows, sulphur } from './earth-vents.js'
import { puddle, level as waterline } from './earth-puddle.js'
import { floodClay, retention } from './earth-clay.js'
import { shadeHollows } from './earth-light.js'
import { surgeRelief, scoriaCover } from '../src/surfaces/earth-volcanic.js'
import { stripping } from '../src/surfaces/earth-clay.js'
import { bankFall, washRelief } from '../src/surfaces/earth-reg.js'
import { shoots, furrow, fieldSurface, spoil, fieldHeight, stubble } from './earth-spoil.js'
import { atmosphere, ranges, approach, drift } from './earth-horizon.js'
import {
  windRib,
  wadiBar,
  screeLoad,
  bloom,
  saltWash,
  vents,
  ventDistance,
  ditch,
  basin,
  bankAge,
  roadCut,
  tornLip,
  runoff,
  condensate,
  chimney,
  shear,
  swale,
  alveoli,
  distributary,
  floodplain,
  bar,
  raftHeight
} from '../src/surfaces/earth-beds.js'
import { smooth, swellNoise as noise } from '../src/surfaces/base.js'
import * as T from 'three'
import { redrawOnRestore } from './frames.js'
import { createGrounds, createSurfaces, getSurface } from '../src/index.js'
import { earth, bankSkin } from '../src/surfaces/earth.js'

const form = document.forms[0]
for (const name of [...earth.map(s => s.name), 'crackedClay', 'ploughed', 'tilth', 'volcanic', 'desert', 'sand']) {
  form.ground.add(new Option(getSurface(name).title, name))
}
const params = new URLSearchParams(location.search)
for (const input of form.elements) {
  if ([...input.options].some(o => o.value === params.get(input.name))) input.value = params.get(input.name)
}
form.onchange = () => form.requestSubmit()
const name = form.ground.value
const scene = new T.Scene()
scene.background = new T.Color(0xdcdedc)
scene.fog = new T.FogExp2(scene.background, .0064)
const renderer = new T.WebGLRenderer({ antialias: form.quality.value !== 'low' })
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
document.body.append(renderer.domElement)
const sun = new T.DirectionalLight(0xffebce, 4)
sun.position.set(-7, 2.4, -3)
sun.castShadow = true
sun.shadow.mapSize.setScalar(form.quality.value === 'low' ? 1024 : 2048)
const cliffs = ['windCrust', 'wadiGravel', 'clayRills', 'hotEarth'].includes(name)
const overview = name === 'desert' && form.view.value === 'far'
if (overview) sun.position.set(-7, 2.3, -5).setLength(34)
if (cliffs) sun.position.set(-2.6, 2.4, -7).setLength(38)
atmosphere(scene, sun)
const extent = cliffs ? 28 : { near: 2, eye: 6, far: 22 } [form.view.value]
Object.assign(sun.shadow.camera, {
  left: -extent,
  right: extent,
  bottom: -extent,
  top: extent,
  near: .1,
  far: cliffs || overview ? 76
    : 25
})
sun.shadow.normalBias = cliffs || overview ? .007 : name === 'crackedClay' ? .005 : .0008
sun.shadow.bias = -.00007
scene.add(sun, new T.HemisphereLight(0xe4eeff, 0xb39578, 1.35))

function scarp(x, z) {
  // Opposite faces retreat independently along weaker beds.
  const side = x < 0 ? 1 : 2
  const toe = 2.4 + 5.2 * noise(side, z * .15, 960) + 1.53 * Math.sin(z * .39 + side)
  const run = Math.abs(x) - toe + .83 * (noise(x * .76, z * .56, 961) - .5)
  const bench = smooth(.75, 1.58, run) + smooth(2.05, 2.81, run)
  const cap = 1.7 + 4.6 * noise(x * .13, z * .17, 962)
  const talus = smooth(-1.6, 2.1, run)
  // Undercut weak beds before the resistant cap breaks away.
  const relief = cap * (.26 * talus + .23 * bench + .28 * smooth(.32, 4, run))
    + talus * (.42 * noise(x * 1.35, z * 1.12, 963) + .17 * noise(x * 4.2, z * 4.1, 964))
  if (name !== 'windCrust') return relief
  const joint = relief * 2.34 + .29 * noise(.67 * x, .71 * z, 1266) - .21 * z
  const lip = joint - Math.floor(joint)
  const abrasion = talus * smooth(.24, .69, noise(x * .74, z * 1.28, 1267))
  return relief + .34 * abrasion * (smooth(.45, .72, lip) - lip)
}

// Joint sets intersect the channel. The soft beds retreat between
// resistant shelves and leave staggered facets in the canyon wall.
function canyon(x, z) {
  const wall = scarp(x + 1.14 * (noise(.69 * x, .95 * z, 1229) - .5) + 4.3 * smooth(5, 16, -z), z) * 1.32
  const joint = z + .37 * x + .47 * noise(x * .74, z * .68, 1225)
  const split = Math.abs(Math.sin(joint * 2.43 + 2.8 * noise(.23 * x, .27 * z, 1226)))
  const level = wall + .19 * noise(x * .51, z * .66, 1227)
  const layer = level * 2.65
  const shelf = smooth(.26, .64, layer - Math.floor(layer)) - (layer - Math.floor(layer))
  return wall + smooth(.14, 1.6, wall) * (.38 * shelf - .48 * (1 - smooth(0, .54, split))
    + .47 * noise(2.4 * x, 2.8 * z, 1228))
}

function badlands(x, z) {
  const bed = smooth(-1, 11, -z) * (2.1 + 2.67 * noise(x * .33, z * .11, 944)) + .31 * noise(x * .8, z * .58, 1020)
  const ledges = .16 * smooth(.64, .88, bed) + .29 * smooth(1.48, 1.76, bed) + .19 * smooth(2.15, 2.38, bed)
  const incision = runoff(x, z, .084)
  const shelf = bed * 2.82 + .74 * Math.sin(3.2 * bed) + .89 * noise(x * 1.41, z * 1.77, 1238)
  const rim = shelf - Math.floor(shelf)
  // A transverse shrinkage fracture opens behind each undermined lip.
  const parting = bed * 3.13 + .48 * noise(x * 1.21, z * .68, 1791) + .21 * x
  const gap = Math.abs(parting - Math.round(parting))
  const failure = (1 - smooth(.015, .18, gap)) * smooth(.22, .61, noise(x, z, 1792))
  return bed + ledges - .153 * failure * (1 - incision) - .58 * smooth(-1, 3, -z) * incision
    + .123 * (smooth(.34, .68, rim) - rim) * (1 - incision)
    + .087 * noise(x * 4.1, z * 3.2, 1239)
}
// Retreating lake margins. Only the floor below the last high water
// receives enough suspended clay to peel after drying.
function remnant(x, z) {
  if (Math.abs(x) > 4 || Math.abs(z + 1.65) > 3) return 0
  const channel = z + 1.65 - .36 * Math.sin(x * 2.2) + .21 * x
  const shore = Math.hypot(.49 * x, channel) + .65 * noise(x * 1.23, z * 1.6, 1214)
    + .28 * noise(4 * x, 5 * z, 1215)
  return 1 - smooth(.79, 1.65, shore)
}

function playa(x, z) {
  const reach = Math.hypot(x + 2.4 * Math.sin(z * .37), z * .68)
  const rim = reach + 2.71 * noise(.27 * x, .29 * z, 1115) + .36 * noise(x, z, 1116)
  const beach = smooth(6, 12, rim)
  const fan = smooth(9, 17, rim) * (1.43 * noise(x * .33, z * .23, 1117) + .41)
  // Runoff fingers retreat up the apron and interrupt the high-water shelf.
  const finger = x + 1.24 * Math.sin(z * .42) + .47 * noise(x * .68, z * .61, 1143)
  const cut = smooth(.44, .85, noise(finger * 1.42, z * .14, 1144))
  const ledge = smooth(.38, .68, noise(x * .68, z * .38, 1145))
  return fan * (.24 * ledge - .47 * cut) + beach * (.28 + .24 * noise(x * .64, z * .51, 1118))
    + fan + .14 * smooth(9.4, 9.91, rim) + beach * .13 * noise(x * 2.7, z * 2.1, 1119)
}
function cushion(x, z) {
  if (Math.abs(x) > 6 || z > 4 || z < -10) return 0
  const damp = condensate(x, z) + .61 * condensate(x + .52, z - .32)
    + .53 * condensate(x - .38, z + .24)
  if (damp < .02) return 0
  return smooth(.29, .73, ventDistance(x, z)) * smooth(.06, .67, damp)
    * smooth(.43, .83, noise(x * 3, z * 4, 1418))
}

const profiles = {
  sand: (x, z) => {
    // Crescent horns advance ahead of the thicker central lobe.
    const lobe = Math.cos(.48 * x + .21 * z) + .47 * Math.sin(.83 * x - .26 * z)
    const run = z + .34 * x + 1.43 * lobe + .64 * noise(.61 * x, .34 * z, 1260)
    const phase = run / 8.6
    const d = phase - Math.floor(phase)
    const flank = d / .74, slip = (1 - d) / .26
    const crest = Math.min(flank, slip) - .08 * (1 - Math.min(1, Math.abs(flank - slip) / .32)) ** 2
    return .29 * drift(x, z) + (.51 + .64 * noise(.17 * x, .23 * z, 1261)) * crest ** 1.42
  },
  crackedClay: (x, z) => {
    const floor = -.056 * stripping(x, z) + .21 * noise(.27 * x, .32 * z, 1155)
    const rise = smooth(3, 17, -z) * 1.33 * noise(.18 * x, .11 * z, 1156)
    if (!rise) return floor
    // Small feeders converge with the trunk toward the foot of the slope.
    const run = x + .64 * Math.sin(z * .49 + x * .33) + .27 * noise(x, z, 1420)
    const trunk = Math.abs(noise(run * .84, z * .089, 1421) - .5)
    const feeder = Math.abs(noise(run * 2.7 + z * .41, z * .4, 1422) - .5)
    const cut = .38 * Math.exp(-64 * trunk * trunk) + .14 * Math.exp(-96 * feeder * feeder)
    const wall = noise(.74 * x + .21 * z, .61 * z, 1751)
    const bank = rise * (1 - cut * (.31 + .74 * wall)) + .29 * smooth(.14, .44, rise) * (wall - .5)
    const bed = bank + .13 * noise(x * .87, z * .68, 1750)
    const layer = (bed * 4.7) % 1
    const shelf = .14 * (smooth(.34, .57, layer) - layer)
    return floor + bank + smooth(.09, .28, rise) * (shelf + .078 * noise(4 * x, 4 * z, 1423))
  },
  desert: (x, z) => .908 * washRelief(x, z) + .18 * drift(x, z) + .12 * noise(x * .58, z * .27, 1151)
    + .043 * noise(x * 1.9, z * 1.47, 1152),
  ploughed: furrow,
  tilth: (x, z) => .13 * noise(x * .66, z * .51, 1153) + .12 * noise(3 * x, 2 * z, 1154),
  curledMud: (x, z) => playa(x, z) - .053 * remnant(x, z),
  volcanic: (x, z) => .047 * cushion(x, z) + chimney(x, z) + surgeRelief(x, z) + .48 * noise(.22 * x, .13 * z, 1101)
    + .13 * noise(.85 * x, .67 * z, 1102)
    + smooth(4, 18, -z) * (1.1 + 1.94 * noise(.15 * x, .16 * z, 1103)),
  windCrust: (x, z) => scarp(x, z) + .28 * windRib(x, z) + smooth(8, 18, -z) * (.42 + 2.7 * noise(x * .23, z * .17, 993)),
  dryingPool: (x, z) => {
    const dry = bankAge(x, z)
    return .55 * shear(x, z) + dry * (.024 + .093 * noise(.51 * x, .44 * z, 1030))
      + .045 * dry * noise(4 * x, 4 * z, 1031)
  },
  ashStripes: (x, z) => .068 * bar(x, z) + .21 * noise(.32 * x, .3 * z, 1001)
    + smooth(4, 17, -z) * (.42 + 1.12 * noise(.19 * x, .21 * z, 1002)),
  saltPan: (x, z) => {
    const wash = saltWash(x, z)
    return .03 * bloom(x, z, wash) - .036 * wash + .067 * noise(.51 * x, .67 * z, 997)
      + .11 * smooth(.39, .89, noise(.27 * x, .22 * z, 998))
  },
  ironMud: (x, z) => .17 * smooth(.28, .99, basin(x, z)) * (.32 + .89 * noise(x * 1.3, z * 1.7, 995)),
  washedSilt: floodplain,
  honeycombRock: (x, z) => .55 * smooth(.13, .87, noise(.32 * x, .53 * z, 988))
    + .13 * noise(1.11 * x, 1.43 * z, 989) - .098 * alveoli(x, z),
  rainPits: (x, z) => .29 * noise(.43 * x, .36 * z, 985) - .092 * swale(x, z)
    + .059 * swale(x + .37, z) * noise(x * 4, z * 3, 1251),
  duneTrail: (x, z) => .93 * noise(x * .16, z * .22, 983) + .25 * noise(x * .29, z * .34, 984),
  lavaRafts: (x, z) => raftHeight(x, z) + smooth(6, 18, -z) * 1.21 * noise(.23 * x, .14 * z, 1231),
  slateScree: (x, z) => .36 * noise(x * .65, z * .84, 969) + .74 * noise(x * .32, z * .3, 972)
    + .31 * screeLoad(x, z) + smooth(6, 12, -z + 3 * noise(x * .31, z * .26, 979))
      * (1.1 + 1.9 * noise(x * .45, z * .16, 980) + .22 * Math.sin(4 * z + 1.6 * x)),
  churnedLoam: (x, z) => roadCut(x, z) + smooth(6, 18, -z) * (.26 + .56 * noise(.23 * x, .19 * z, 1224)),
  clayRills: badlands,
  wadiGravel: (x, z) => canyon(x, z) + .14 * wadiBar(x, z)
    + smooth(8, 19, -z) * (.71 + 2.86 * noise(x * .28, z * .19, 990))
    + .22 * noise(x * 1.72, z * .93, 991),
  hotEarth: (x, z) => {
    const rim = Math.abs(x + 1.6 * Math.sin(.31 * z)) + 2.7 * noise(x * .31, z * .17, 1011)
    const apron = smooth(3.9, 12, rim)
    return apron * (2.1 + 2.4 * noise(x * .23, z * .32, 945)) + chimney(x, z) - .071 * condensate(x, z)
      - apron * .57 * runoff(z, -Math.abs(x), .17)
      + .39 * noise(.51 * x, .31 * z, 1013) + .11 * noise(2.5 * x, 2.4 * z, 1014)
      + smooth(8, 19, -z) * (1.3 + 2.7 * noise(x * .24, z * .22, 1015))
  },
}

// Fixed plume samples for comparing the same view at different quality levels.
function steam(x, z, size, strength = 1) {
  const base = ground.at(x, z) - .045
  const pos = []
  const drift = .79 + 1.8 * noise(x, z, 1123)
  const pressure = .32 + .59 * size + .27 * noise(x, z, 1124)
  const mixing = .51 + .49 * noise(z, x, 1143)
  const opacity = []
  for (let i = 0; i < 140; i++) {
    const t = i / 140
    // Mixing opens the jet into a sequence of widening billows.
    const roll = Math.sin(t * 21 + x) + .54 * Math.sin(t * 34 + z)
    const radius = size * (.061 + t * (.86 + .25 * roll))
    // Slow jets condense at the lip and are swept away early.
    const pulse = noise(t * (6 + pressure * 3), z + x, 1144)
    opacity.push(strength * mixing * (.16 + .57 * size ** 3 + 1.43 * pulse * pulse) * Math.exp(-t / pressure))
    pos.push(x + t * t * drift / pressure + radius * (noise(i, x, 946) - .5 + .26 * Math.sin(t * 14 + z)),
      base + (2.12 * pressure * t + .081 * t * roll) * size, z + radius * (noise(i, z, 947) - .5))
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('vapour', new T.Float32BufferAttribute(opacity, 1))
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float vapour;
      varying float density;
      void main(){
        float t=float(gl_VertexID)/140.;
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp((68.+445.*t)/max(.2,-p.z),1.,480.);
        density=(.24*vapour)*(1.-t)*(1.-.53*sin(t*26.+${(x+5).toFixed(2)}));
      }`,
    fragmentShader: `
      varying float density;
      void main(){
        float r=distance(gl_PointCoord,vec2(.5));
        gl_FragColor=vec4(.94,.95,.97,density*(1.-smoothstep(.0,.5,r)));
      }`
  })
  scene.add(new T.Points(geo, mat))
}
const wetness = {
  volcanic: cushion,
  hotEarth: (x, z) => .62 * condensate(x, z),
  curledMud: remnant,
  washedSilt: (x, z) => .58 * (1 - smooth(-.015, .076, floodplain(x, z))),
  rainPits: (x, z) => .76 * swale(x, z),
  dryingPool: (x, z) => 1 - bankAge(x, z),
  churnedLoam: (x, z) => Math.max(ditch(x, z), .41 * noise(x * 1.7, z * .63, 1223)),
  ironMud: (x, z) => (1 - smooth(.28, .54, basin(x, z))) * (1 - smooth(.09, .24, terrain(x, z))),
}
const flooded = name === 'ironMud' || name === 'churnedLoam'
const mud = getSurface('curledMud')
const lake = {
  ...mud,
  // The bank sheds smaller chips as the unsupported edges collapse.
  clods: {
    cell: .057, radius: [.004, .064], height: .33, share: .87, broken: true,
    angular: true, sink: -.09, palette: [0x89654c, 0x68412a, 0xb48c65],
    accept: (x, z) => {
      const damp = remnant(x, z)
      return damp > .26 && damp < .79 + .18 * noise(x * 4, z * 4, 1237)
    }
  },
  glsl: mud.glsl.replace('s.pores=.93;', `
    s.pores=.93;
    if(gI.g>.01){
      vec3 slip=gTex(p*1.41,1.41);
      float wet=smoothstep(.04,.94,gI.g+.26*(slip.g-.5));
      // Capillary rise leaves a dark, broken band above the waterline.
      float rise=gWp.y-(${waterline})+.013*(slip.r-.5);
      float saturated=1.-smoothstep(.004,.036,rise);
      float rim=saturated*smoothstep(-.012,.003,rise)*smoothstep(.04,.31,gI.g);
      vec3 slurry=gTex(mat2(.82,.57,-.57,.82)*p*3.8+.24*slip.gb,3.8);
      float clump=smoothstep(.41,.72,slurry.b+.31*(slip.g-.5));
      s.slope=mix(s.slope,(slurry.gr-.5)*(.14+.69*clump),wet);
      s.rough=mix(.93,.18+.21*clump,saturated);
      s.colour=mix(s.colour,vec3(.076,.039,.014)*(.57+.71*slip.r+.29*clump),wet);
      s.colour*=1.-.62*rim;
      s.ao*=1.-.39*rim*(1.-clump);
    }
    if(skin==0. && gWp.y>.04){
      vec2 slope=p+gWp.y*vec2(.31,.67);
      vec3 scree=gTex(mat2(.8,.6,-.6,.8)*slope*.21+.21*patchy.gb,.21);
      vec3 talus=gTex(slope*.86+scree.rg*.37,.86);
      float tide=gWp.y+.09*(talus.r-.5);
      float chalk=1.-smoothstep(.0,.064,abs(tide-.29));
      float layer=smoothstep(.35,.68,scree.b+.26*sin(tide*26.+scree.r*5.))-.5;
      ivec3 seam=ivec3(floor(gWp*24.));
      float flint=hash4(seam.xz+seam.y*ivec2(11,31),1146u).x;
      vec3 bank=vec3(.39,.246,.14)*(.53+.81*talus.g+.36*layer+.62*chalk+.42*(flint-.5));
      s.colour=mix(s.colour,bank,smoothstep(.04,.31,tide));
      s.slope+=(talus.rb-.5)*.51+(scree.gb-.5)*.47;
    }
  `),
  dress: (...args) => mud.dress(...args, (x, z) => (1 - smooth(.12, .43, playa(x, z)))
    * (1 - smooth(.17, .81, remnant(x, z)))),
}
// The water mesh resamples the road. Place its fragments on that mesh
// rather than scattering twice against the unsampled track height.
const road = { ...getSurface('churnedLoam'), clods: undefined }
const terrain = ['desert', 'tilth', 'crackedClay', 'sand', 'rainPits', 'saltPan', 'ploughed',
  'dryingPool', 'ironMud', 'washedSilt', 'honeycombRock', 'duneTrail', 'lavaRafts'].includes(name)
  ? approach(name, profiles[name]) : profiles[name]
const studies = { curledMud: lake, churnedLoam: road }
if (name === 'tilth' || name === 'ploughed') studies[name] = fieldSurface(getSurface(name))
if (name === 'sand') {
  const bed = getSurface(name)
  studies.sand = { ...bed, glsl: bed.glsl.slice(0, bed.glsl.lastIndexOf('}')) + `
    // Saltating grains sort into the troughs. Use the actual sand relief.
    float trough=-sandDepth(p)/.007;
    float face=abs(normalize(cross(dFdx(gWp),dFdy(gWp))).y);
    float cover=(1.-smoothstep(.012,.053,gFp))*(1.-.73*calm)*smoothstep(.79,.98,face);
    s.ao*=1.-.43*cover*trough;
    s.slope.y+=cover*(sandDepth(p)-sandDepth(p+vec2(0.,.003)))/.004;
    s.colour*=vec3(1.09,.94,.77)*(1.-.24*cover*trough);
  }` }
}
if (name === 'ironMud') {
  const bed = getSurface(name)
  studies.ironMud = { ...bed, glsl: bed.glsl.slice(0, bed.glsl.lastIndexOf('}')) + `
    // Suspended iron settles below a former high-water mark. Higher
    // shelves retain pale, porous sediment and a broken oxide tide line.
    float level=gWp.y+.029*(grit.b-.5)+.047*(stain.r-.5);
    float dryBank=smoothstep(.061,.192,level);
    float tide=exp(-1160.*(level-.084)*(level-.084));
    vec3 scree=gTex(p*.63+gWp.y*.32,.63);
    vec3 chalk=vec3(.39,.284,.19)*(.56+.58*scree.r+.26*grit.b);
    s.colour=mix(s.colour,gState.x<0.?s.colour:chalk,dryBank);
    s.colour*=1.-tide*vec3(.17,.43,.62);
    s.rough=mix(s.rough,.94,dryBank);
    s.slope=mix(s.slope,(scree.rg-.5)*.49,dryBank);
    s.wets*=1.-dryBank;
  }` }
}
if (name === 'dryingPool') {
  const bed = getSurface(name)
  studies.dryingPool = { ...bed, glsl: bed.glsl.slice(0, bed.glsl.lastIndexOf('}')) + `
    float highBank=smoothstep(.15,.31,gWp.y+.06*(silt.r-.5));
    vec3 scree=gTex(mat2(.82,.57,-.57,.82)*p*.42+.21*silt.gb,.42);
    float strata=sin(31.*gWp.y+.61*p.x+3.1*scree.b);
    scree=.53*scree+.37*silt+.11*strata;
    s.colour=mix(s.colour,vec3(.39,.21,.122)*(.69+.49*scree.g+.31*silt.r),highBank);
    s.ao=mix(s.ao,1.,highBank);
    s.lit=mix(s.lit,1.,highBank);
    s.slope=mix(s.slope,.49*(scree.rg-.5),highBank);
    s.depth*=1.-highBank;
  }` }
}
if (name === 'crackedClay') studies.crackedClay = floodClay(getSurface(name), terrain)
if (name === 'volcanic') {
  const bed = getSurface(name)
  const distances = vents.map(([x, z, size]) => `
    offset=p-vec2(${x},${z});
    offset.x+=.52*offset.y;
    vent=min(vent,length(offset*vec2(1.,.872))/${size});`).join('')
  // Concentrate sub-five-centimetre meshes within the fixed views.
  const dress = scoriaCover((x, z) => 1 - smooth(6, 14, Math.sqrt(x*x + z*z)))
  studies.volcanic = { ...bed, dress, bakeLimit: 512, glsl: bed.glsl.slice(0, bed.glsl.lastIndexOf('}')) + `
    float vent=99.;
    vec2 offset;
    ${distances}
    float heat=vent*(.57+.64*lag.g+.21*glass.b);
    float throat=1.-smoothstep(.056,.19,heat);
    float sulphur=(1.-smoothstep(.21,.57,heat))*smoothstep(.31,.67,glass.r+.33*(lag.b-.5));
    s.colour=mix(s.colour,vec3(.69,.49,.079)*(.37+.96*glass.b),sulphur);
    s.ao*=1.-.94*throat;
    s.lit*=1.-.91*throat;
    if(gI.g>.01 && gState.x>=0.){
      float colony=gI.g+.65*(lag.b-.5)+.39*(glass.r-.5);
      float moss=smoothstep(.22,.62,colony)*smoothstep(.31,.6,heat);
      s.colour=mix(s.colour,vec3(.27,.29,.061)*(.29+1.14*glass.b+.36*lag.g),moss);
      s.slope=mix(s.slope,(glass.rg-.5)*.81,moss);
      s.ao*=1.-.26*moss*(1.-glass.b);
      s.rough=mix(s.rough,.99,moss);
    }
  }` }
}
if (name === 'desert') studies.desert = getSurface('desert').withTracks()
const ground = createSurfaces({
  imprints: flooded ? { puddles: { fill: name === 'ironMud' ? .31 : .82, minDepth: name === 'ironMud' ? .011 : .081 } }
    : false,
  grounds: createGrounds({ height: terrain }),
  damp: wetness[name] ?? 0,
  layers: [studies[name] ? { surface: studies[name] } : name],
  quality: form.quality.value,
  sun: sun.position,
  size: [40, 40],
  cell: name === 'lavaRafts' && form.quality.value === 'high' ? .054 : flooded && form.quality.value === 'high' ? .105
    : ['crackedClay', 'ploughed', 'desert', 'saltPan', 'sand', 'honeycombRock', 'lavaRafts', 'clayRills', 'washedSilt', 'windCrust', 'hotEarth'].includes(name) && form.quality.value === 'high' ? .079 : flooded ? .15 : name === 'dryingPool' ? .121 : .14,
})
if (['crackedClay', 'honeycombRock', 'clayRills', 'ploughed'].includes(name)) ground.mesh.castShadow = true
scene.add(ground.group)
if (name === 'ironMud') {
  scene.add(fragments(fieldHeight(ground.mesh), (x, z) => {
    const shelf = 1 - smooth(.035, .18, Math.abs(basin(x, z) - .35))
    return shelf * smooth(.43, .76, noise(2.4 * x, 1.7 * z, 1781))
  }, { count: form.quality.value === 'high' ? 29000 : 8200,
    width: 10, length: 10, radius: .083, colour: 0xffe6c6, flatten: .94, ferric: true }))
}
if (name === 'washedSilt') {
  scene.add(stubble(fieldHeight(ground.mesh), false, form.quality.value === 'high', distributary))
}
if (name === 'desert') {
  scene.add(fragments(fieldHeight(ground.mesh), bankFall, {
    count: form.quality.value === 'high' ? 62000 : 14000,
    width: 14, front: 16, length: 32, radius: .125, colour: 0xc19d80, flatten: .81
  }))
}
if (name === 'wadiGravel') {
  const high = form.quality.value === 'high'
  const at = fieldHeight(ground.mesh)
  scene.add(fragments(at, (x, z) => {
    const y = at(x, z)
    const source = Math.max(at(x - 1.7, z), at(x + 1.7, z)) - y
    const steep = Math.abs(at(x - .21, z) - at(x + .21, z))
    return Math.max(wadiBar(x, z), smooth(.33, 1.76, source)) * (1 - smooth(.11, .38, steep))
      * smooth(.22, .71, noise(x * .84, z * 1.16, 1451))
  }, { count: high ? 12200 : 3900, width: 18, length: 19, radius: .265,
    colour: 0x875b49, flatten: .87 }))
}
if (name === 'crackedClay') {
  const at = fieldHeight(ground.mesh)
  scene.add(fragments(at, (x, z) => {
    const loss = stripping(x, z)
    if (loss < .04 || loss > .97) return 0
    const retreat = 4 * loss * (1 - loss)
    return retreat * retention(terrain, x, z) * smooth(.28, .71, noise(6 * x, 7 * z, 1448))
  }, { count: form.quality.value === 'high' ? 34000 : 9400,
    width: 14, length: 11, radius: .079, colour: 0xad8069, flatten: .52 }))
}
if (name === 'dryingPool') {
  const at = fieldHeight(ground.mesh)
  if (form.quality.value !== 'low') {
    const slip = ground.group.children.find(child => child.isMesh && child !== ground.mesh && child.material.side === T.DoubleSide)
    scene.add(bankSkin(at, bankAge, slip?.material ?? ground.mesh.material))
  }
  scene.add(fragments(at, (x, z) => {
    const age = bankAge(x, z)
    return 3.7 * age * (1 - age) * noise(5 * x, 6 * z, 1442)
  }, { count: form.quality.value === 'high' ? 17000 : 5500,
    width: 5, length: 7, radius: .081, colour: 0xb66940, flatten: .54 }))
}
if (name === 'volcanic') {
  const at = fieldHeight(ground.mesh)
  const high = form.quality.value === 'high'
  scene.add(pillows(at, cushion, high), sulphur(at, high))
  for (const [x, z, size] of vents) steam(x, z, .57 * size, .24)
}
if (name === 'curledMud') scene.add(puddle(ground.mesh, fieldHeight(ground.mesh), sun))
if (form.quality.value !== 'low' && (cliffs || overview)) shadeHollows(ground.mesh)
ranges(scene, ground, name)
if (['ploughed', 'churnedLoam', 'tilth'].includes(name)) {
  const track = name === 'churnedLoam'
  const high = form.quality.value === 'high'
  const at = track ? ground.at : fieldHeight(ground.mesh)
  if (track) scene.add(fragments(at, tornLip, {
    count: high ? 26500 : 8200, width: 3.2, length: 14, radius: .073, colour: 0xdfb286, flatten: .71
  }))
  if (name === 'tilth') scene.add(shoots(at, high))
  scene.add(spoil(at, track, high, name === 'ploughed'), stubble(at, track, high))
}
// The standard water shader expects an environment. Supply a sky reflection
// for these untextured daylight studies and suspended ferric sediment.
const water = ground.group.getObjectByName('grounds-water')
if (water) {
  // No leaf fall in the bare oxide basin.
  if (name === 'ironMud') for (const litter of water.children) litter.visible = false
  const compile = water.material.onBeforeCompile
  water.material.onBeforeCompile = shader => {
    compile(shader)
    // Fade the film over an irregular band inside the physical spill
    // boundary. Suspended grains obscure the bed in the deeper pockets.
    shader.fragmentShader = shader.fragmentShader.replace('float absorption=1.-exp(-78.*waterDepth);', `
      vec2 silt=texture2D(pondNoise,pondXZ*.49).rg;
      float fines=texture2D(pondNoise,pondXZ*2.7+.17*silt).b;
      float thickness=waterDepth*${name === 'ironMud' ? '1.' : '.29'};
      float wetEdge=clamp(.65*silt.x+.35*fines,0.,1.);
      shore=max(shore, (.004+.014*wetEdge)*${name === 'ironMud' ? '1.' : '3.2'});
      float absorption=1.-exp(-(102.+106.*silt.y+72.*(fines-.5))*thickness);
    `).replace('#include <opaque_fragment>', `
      float film=1.-smoothstep(.0,.017,thickness);
      ${name === 'ironMud' ? `
        vec2 settle=texture2D(pondNoise,pondXZ*6.32+.25*silt).gb;
        float gaps=smoothstep(.43,.74,.48*settle.x+.52*fines);
        diffuseColor.a*=1.-gaps*.76*(1.-smoothstep(.004,.032,thickness));
        wetEdge+=.47*(settle.y-.5);
      ` : ''}
      outgoingLight*=.73+.54*wetEdge;
      float margin=smoothstep(.0,.012,thickness+.009*(wetEdge-.53));
      diffuseColor.a*=margin*(1.-.24*film*(1.-fines));
      vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      vec3 sky=mix(vec3(.81,.8,.76),vec3(.29,.48,.77),smoothstep(.0,.68,ray.y));
      float fresnel=.022+.91*pow(1.-facing,4.);
      outgoingLight+=${name === 'ironMud' ? 'vec3(.52,.136,.017)*(.36+.83*wetEdge+.29*fines)' : 'vec3(.049,.024,.009)'}*absorption;
      float clarity=${name === 'ironMud' ? '.23+.35*fines' : '.46+.38*silt.g+.16*fines'};
      outgoingLight=mix(outgoingLight,sky,clarity*fresnel*(1.-film*.52));
      #include <opaque_fragment>`)
  }
}
if (name === 'hotEarth') {
  scene.add(sulphur(fieldHeight(ground.mesh), form.quality.value === 'high'))
  for (const vent of vents) steam(...vent)
}
const camera = new T.PerspectiveCamera(54, 1, .02, 450)
const [height, back, ahead] = { eye: [1.7, 3, 5], near: [.4, .48, .12], far: [15, 7, 0] } [form.view.value]
const side = name === 'churnedLoam' ? -.76 : .13
camera.position.set(side, height + ground.at(side, back), back)
camera.lookAt(side, ground.at(side, -ahead), -ahead)

function draw() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  ground.update(camera)
  renderer.render(scene, camera)
}
addEventListener('resize', draw)
redrawOnRestore(renderer, draw)
draw()
