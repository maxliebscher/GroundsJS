// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { MeshStandardMaterial, Vector2 } from 'three'
import { habits, untracked } from '../snow/habits.js'
import { rimeFacets, rimeUnit } from '../snow/optics.js'
import { smooth, swellNoise } from './base.js'
import { flagSites } from './flag-sites.js'

// Swept ridges are longest along the wind. Shorter tongues break off the
// sheltered side. Keep the fine relief of the free-standing snow finish.
const powder = untracked(719)

function drift(x, z) {
  const u = .74 * x + .673 * z, v = .74 * z - .673 * x
  const flow = swellNoise(.33 * u, .36 * v, 1612)
  const cut = v + .59 * flow + .138 * Math.sin(1.34 * u + .7 * v) + .072 * Math.sin(3.21 * u - .63 * v + 4 * flow)
  const bank = swellNoise(.298 * u, .86 * cut, 1613)
  const lip = swellNoise(.69 * u + .46 * bank, 2.13 * cut, 1614)
  const curl = swellNoise(1.19 * u + .27 * lip, 5.21 * cut + .67 * lip, 1615)
  // Round the broad banks inside the 5 cm swell envelope. Reserve
  // the last 9 mm for rippled edges and the finer relief of loose snow.
  const roll = .17 * (bank - .5) + .064 * (lip - .5) + .093 * (flow - .5)
  return .041 * Math.tanh(roll / .049) + .011 * (curl - .5) * smooth(.12, .73, lip) +
    powder(x, z, .035) * .28
}

// The ordinary snow mesh is already in ground coordinates. Keep the
// small solids on the same triangles as the visible crust. Sparse slots
// exclude crystals beyond the rectangle, even near a corner of the bed.
export function snowCrystals(centre, onMesh, inside, info) {
  const material = new MeshStandardMaterial({ color: 0xf3faff, roughness: .29 })
  const stats = { facetBytes: 0, uploadBytes: 0 }
  // Include the gaze point ahead of a low, oblique camera.
  const patches = habits(719, 2600, material, stats, () => Infinity, new Vector2(...centre), .15)
  const { group } = patches
  group.name = 'grounds-crystals'
  group.visible = false
  let wear = -1
  function at(x, z, out) {
    if (!inside(x, z)) return null
    out.height = onMesh(x, z)
    out.pressure = Math.min(1, info.sample(x, z, 3) * wear * 2)
    const e = .002
    const a = onMesh(x - e, z) - onMesh(x + e, z)
    const b = onMesh(x, z - e) - onMesh(x, z + e)
    const slope = 1 / Math.sqrt(4 * e * e + a * a + b * b)
    out.normal[0] = a * slope
    out.normal[1] = 2 * e * slope
    out.normal[2] = b * slope
    return out
  }
  function update(eye, strength) {
    if (Math.abs(eye.y - onMesh(eye.x, eye.z)) >= .84) {
      group.visible = false
      return
    }
    if (strength !== wear) {
      wear = strength
      patches.invalidate(eye.x - 1, eye.z - 1, eye.x + 1, eye.z + 1)
    }
    patches.update(eye, at)
  }
  return { group, update, dispose: patches.dispose }
}

/** A static drift. Its surface can read compression on a displaced host mesh. */
export const snow = {
  name: 'snow', title: 'Snow', family: 'loose',
  step: { kind: 'snow', material: 'snow', hard: false },
  depth: () => 0,
  settle(wear, fines) {
    const load = smooth(.089, .96, wear)
    return .036 * (fines - .37) * (1 - .8 * load) - .063 * load + .013 * load * (1 - load) * 4
  },
  swell: drift,
  glsl: /* glsl */`
#ifdef SUN_SNOW
${rimeUnit}${rimeFacets}
float gRimeFlash=0.;
vec3 gRimeNormal=vec3(0.,1.,0.);
#endif
void snowSurface(vec2 p, inout Surface s) {
  const mat2 wind=mat2(.74,-.673,.673,.74);
  vec2 axis=wind*p;
  vec3 bank=gTex(p*.142,.142);
  vec2 flow=axis+vec2(.17*bank.r,.087*bank.b+.032*sin(3.4*axis.x));
  vec3 shelf=textureGrad(gNoise,flow*vec2(.14,.72),wind*gDx*vec2(.14,.72),wind*gDy*vec2(.14,.72)).rgb;
  vec3 skin=textureGrad(gNoise,(flow+.017*shelf.rg)*vec2(.52,3.68),wind*gDx*vec2(.52,3.68),wind*gDy*vec2(.52,3.68)).rgb;
  float powder=smoothstep(.35,.68,.59*bank.g+.41*shelf.g+.16*(skin.g-.5));
  float crust=(1.-powder)*smoothstep(.3,.72,.72*shelf.r+.28*skin.r);
  // Geometry already carries the settlement. An external pressure field
  // can polish the same skin without displacing the support again.
  float pressure=clamp(gState.y,0.,1.);
  float load=max(pressure,smoothstep(.09,.92,gWear));
  float shoulder=4.*load*(1.-load);
  float fine=1.-smoothstep(.0012,.006,gFp);
  vec3 scuff=gTex(p*1.63+.061*shelf.gb,1.63);
  float dressed=clamp(load+shoulder*(.32*(skin.g-.5)+.57*(scuff.b-.5)),0.,1.);
  float islands=smoothstep(.54,.77,.45*scuff.r+.25*shelf.r+.3*skin.g);
  float packedSnow=dressed*(1.-.72*islands*(1.-pressure));
  float glaze=packedSnow*smoothstep(.36,.64,.59*scuff.g+.28*bank.r+.16*load+.19*(skin.g-.5));
  float debris=0.;
  float abrasion=.44*shelf.r+.28*skin.g+.28*bank.b;
  float fold=smoothstep(.44,.55,abrasion);
  float exposedEdge=4.*fold*(1.-fold)*smoothstep(.32,.68,shelf.b);
  crust=clamp(crust+.29*exposedEdge+.14*fold,0.,1.);
  vec3 tint=mix(vec3(.94,.965,.972),vec3(.864,.933,.99),crust);
  vec2 slope=(shelf.rb-.5)*vec2(.072,.1)+(skin.rb-.5)*vec2(.043,.203)*(.38+.88*crust);
  slope.y+=exposedEdge*(.097+.21*(skin.g-.5));
  float dust=0., pearls=0.;
  vec2 lip=vec2(0.);
#if LEVEL > 0
  vec4 crystals=textureGrad(gMineral,p*3.64,gDx*3.64,gDy*3.64);
  vec4 grains=textureGrad(gMineral,p*10.77,gDx*10.77,gDy*10.77);
  slope+=(grains.rg-.5)*.275+(crystals.rg-.5)*.15;
  dust=(grains.b-.5)*.24+(crystals.b-.5)*.123;
  vec3 clot=gTex(p*9.15+.16*scuff.gb,9.15);
  float exposed=max(.26*crust,dressed);
  float close=1.-smoothstep(.0024,.012,gFp);
  // Buried plates survive in scattered islands. The broken rim loses
  // its sheen and can hold a few loose granules.
  if(exposed*close>.003){
    ${flagSites('(p+.025*scuff.rg+.0035*clot.gb)*vec2(41.,51.)', .96)}
    float cover=smoothstep(.51,.78,.26*skin.r+.43*scuff.b+.21*flag.z+.23*clot.r);
    float margin=second-first+.21*(clot.r-.5)+.195*(clot.b-.5);
    float flake=1.-smoothstep(.02,.12+21.*gFp,margin);
    float ragged=smoothstep(.44,.87,.44*flag.a+.59*clot.g+.22*skin.b);
    float shell=exposed*close*cover*ragged;
    float bevel=1.-smoothstep(.08,.31+27.*gFp,margin);
    float crest=bevel*(1.-flake);
    float split=flake*shell;
    lip=shell*((nextDelta-delta)*(.23*flake+.083*crest)+(flag.rg-.5)*.117);
    dust+=shell*(.36*(flag.r-.5)-.16*flake+.25*crest);
    float plate=shell*step(.42,flag.g);
    glaze=clamp(glaze+.3*plate-.44*split,0.,1.);
  }
  // Only the compacted fraction can carry grit from the path.
  float compact=packedSnow*smoothstep(.41,.78,.55*scuff.g+.3*skin.b+.21*shelf.b);
  float clod=smoothstep(.53,.73,crystals.b+.62*(scuff.r-.5)+.42*(skin.r-.5));
  debris=compact*clod*(.1+.77*fine)*smoothstep(.29,.76,gI.r+.33*scuff.b);
  float hoar=smoothstep(.56,.78,crystals.a+.23*(scuff.g-.5))*fine;
  glaze*=1.-.73*hoar;
  vec4 sugar=textureGrad(gMineral,p*.87+.026*clot.rg,gDx*.87,gDy*.87);
  float grainsAtRest=close*smoothstep(.566,.82,.39*clot.r+.33*scuff.b+.44*sugar.b);
  pearls=grainsAtRest*(.24+.41*shoulder+.67*packedSnow+.21*powder);
  lip+=.83*pearls*(sugar.rg-.5)+.27*exposed*close*(clot.rb-.5);
  dust+=.46*pearls*(sugar.a-.5)+.38*(clot.g-.5)*(packedSnow+.36*crust)*close;
  glaze*=1.-.81*pearls;
  packedSnow*=1.-.23*hoar;
#endif
  float leeward=clamp(.19*(1.-shelf.g)+.22*crust+.69*packedSnow,0.,1.);
  tint=mix(tint,vec3(.731,.865,.949),leeward);
  tint=mix(tint,vec3(.511,.698,.83),glaze*.58);
  tint=mix(tint,vec3(.18,.099,.049),debris*.9);
  float scoured=.84*scuff.r+.43*skin.b-.64;
  tint*=1.+dust+.081*(shelf.g-.5)+packedSnow*(.31*scoured-.045)+.057*(skin.r-.5);
  tint=mix(tint,vec3(1.,1.,1.)*(.8+.41*scuff.b),.52*pearls);
  tint*=1.+(.079*exposedEdge-.041*fold)*(1.-packedSnow);
  s.colour=tint;
  s.slope=lip+slope*wind*(1.-.55*glaze)+(.032+.168*shoulder)*(scuff.rb-.5);
  s.rough=.861-.115*crust-.171*packedSnow-.264*glaze+.119*pearls;
  s.pores=.14+.095*packedSnow;
  s.ao=1.-.086*shoulder-.043*packedSnow;
  s.wets=min(1.,.19+.37*packedSnow+.69*glaze+.173*crust);
#ifdef SUN_SNOW
  vec3 halfDir=rimeUnit(gSunL+gV);
  float foot=max(length(gDx),length(gDy));
  gRimeFlash=gSunMatch*rimeSparkle(gMineral,vec2(0.),p,foot,halfDir,gRimeNormal)*
    (1.-.73*packedSnow)*(1.-.52*glaze)*smoothstep(.42,.91,gRimeNormal.y);
  // Long paths through the shaded side of a drift retain more blue.
  float shaded=gSunMatch*(1.-smoothstep(.03,.63,dot(gRimeNormal,gSunL)));
  s.colour*=vec3(1.)-vec3(.17,.072,-.018)*shaded;
#endif
}`
}
