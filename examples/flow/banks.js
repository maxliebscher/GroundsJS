// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import { createGrounds } from '../../src/height.js'
import { createSurfaces } from '../../src/surfaces.js'
import { createBlades } from '../../src/blades.js'
import { createStones } from '../../src/scatter.js'
import { axis } from './gully.js'

export function patchBankGrassShader(s, field) {
  s.uniforms.mudField = field
  s.vertexShader =
    'uniform sampler2D mudField;\n' +
    s.vertexShader
      .replace('share(d)*.8, share(d)', 'share(d)*.95, share(d)*2.')
      .replace(
        'float wind =',
        `
       vec4 bankDeposit=texture2D(mudField,root.xz/24.+.5);
       float bankStain=smoothstep(.28,.82,bankDeposit.w+bankDeposit.g*4.+.22*(form.x-.5));
       float bankVigour=texture2D(gNoise,root.xz*.19).b;
       H*=mix((2.3+6.6*form.y)*(.63+1.05*bankVigour),.51,bankStain); W*=2.9;
       float bankStraw=smoothstep(.22,.79,.66*bankVigour+.34*fract(17.*form.x));
       float wind =`,
      )
      .replace(
        '#include <project_vertex>',
        `// Apply the deposit after blade growth and before Three projects the vertex.
       transformed.z+=bankStain*.14*t*t;
       vec3 bankTone=mix(vec3(.095,.143,.105),vec3(.46,.352,.159),bankStraw);
       vTone=mix(bankTone,vec3(.077,.054,.038),bankStain*(1.-smoothstep(.43+.46*form.y,1.02,t)*.73))
         *mix(mix(.33,1.47,t),1.,calm*.84);
       #include <project_vertex>`,
      )
}

export function banks(scene, at, level, sun, field, rand, preset, contact) {
  const { abs, sin, cos, min, max } = Math
  const size = [24, 30],
    centre = [0, -3]
  const grounds = createGrounds({ height: at })
  function patch(x, z) {
    return (
      0.38 * sin(2.4 * x + z) +
      0.27 * cos(3 * z - 1.6 * x) +
      0.21 * sin(7 * x + 1.6 * z) * cos(z * 6) +
      0.14 * sin(16 * z + x * 4)
    )
  }
  // Continue the bed past the lab boundary. Each horizon band falls away
  // behind its crest so a camera looking along the bend never sees an end cap.
  for (let k = 0; k < 2; k++) {
    const ridge = new T.PlaneGeometry(126, 30, 192, 42).rotateX(-Math.PI / 2).translate(0, 0, -31 - k * 18)
    const pos = ridge.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i),
        t = (-z - 16 - k * 18) / 30
      const summit =
        10 +
        k * 6 +
        2.55 * sin(0.17 * x + 1.25 * k) +
        1.63 * cos(0.39 * x + 0.08 * z) +
        0.61 * sin(x * 1.07 - 0.31 * z) +
        0.35 * patch(x, z)
      const dome = Math.max(0, 1 - 5 * (t - 0.45) ** 2)
      const join = k ? 0 : at(x, z) - 0.23
      pos.setY(i, join * (1 - min(1, 6 * t)) + summit * dome)
    }
    ridge.computeVertexNormals()
    scene.add(new T.Mesh(ridge, new T.MeshStandardMaterial({ color: k ? 0x78838a : 0x958974 })))
  }
  const bank = createSurfaces({
    grounds,
    centre,
    size,
    cell: level === 0 ? 0.19 : 0.115,
    wear: 0.93,
    quality: 'low',
    sun: sun.position,
    layers: [
      { surface: 'sand', tint: [0.68, 0.64, 0.59] },
      {
        surface: 'rammedEarth',
        mask: (x, z) =>
          min(1, max(0, 0.46 + 0.47 * patch(x, z) + 0.39 * max(0, 1 - abs(x - axis(z)) * 0.34))),
      },
    ],
  })
  bank.mesh.castShadow = true
  const soil = bank.mesh.material,
    compile = soil.onBeforeCompile
  soil.onBeforeCompile = (shader) => {
    compile(shader)
    shader.uniforms.mudField = field
    shader.uniforms.contactMap = contact
    shader.vertexShader =
      'uniform sampler2D mudField;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec2 uvBank=position.xz/24.+.5;
      float wash=texture2D(mudField,uvBank).g;
      float lead=texture2D(mudField,uvBank-vec2(0.,.26/24.)).g;
      float breakUp=.65+.23*sin(position.z*9.+position.x*5.)+.12*cos(position.x*21.);
      // A low berm travels ahead of the snout. Leave small slumps in the
      // damp shoulder after the mobile layer retreats.
      float berm=smoothstep(.045,.31,lead)*(1.-smoothstep(.0,.11,wash));
      float mudMark=texture2D(mudField,uvBank).a;
      transformed.y+=breakUp*(.117*berm-.061*mudMark*(1.-smoothstep(.01,.13,wash)));
    `,
      )
    shader.fragmentShader =
      'uniform sampler2D mudField,contactMap;\n' +
      shader.fragmentShader.replace(
        'diffuseColor.rgb = s.colour;',
        `
     vec2 cell=gWp.xz;
     vec2 rough=texture2D(gNoise,cell*.38).rg-.5;
     float n=float(textureSize(mudField,0).x);
     vec2 pTrace=(cell+.115*rough)*(1.-1./n)/24.+.5;
     vec4 trace=texture2D(mudField,pTrace);
     vec2 inward=vec2(-sign(cell.x),0.);
     float inDepth=texture2D(mudField,pTrace+inward*(.11+.18*rough.y)/24.).g;
     float wake=texture2D(mudField,pTrace-vec2(0.,.17/24.)).g;
     float reach=max(trace.g,max(wake,inDepth));
     float live=smoothstep(.005,.12,reach+rough.x*.016);
     float stain=smoothstep(.66,.93,trace.w+rough.y*.41);
     float drop=smoothstep(.72,.86,texture2D(gNoise,cell*1.7).g);
     float seam=smoothstep(.0,.046,texture2D(mudField,cell*(1.-1./n)/24.+.5).g);
     float washFilm=max(seam,clamp(.23*stain+live*.76+drop*max(stain,live)*1.48,0.,1.))*smoothstep(-12.,-11.7,gWp.z);
     vec3 sand=mix(s.colour,vec3(.39,.28,.159),smoothstep(.06,.27,wake));
     diffuseColor.rgb=mix(sand,vec3(.072,.055,.041)*(.85+.56*rough.x),washFilm);
     ${preset === 'path' ? 'diffuseColor.rgb=mix(vec3(.48,.37,.22),diffuseColor.rgb,smoothstep(1.,1.4,abs(gWp.z)));' : ''}
     ${preset === 'track' ? 'diffuseColor.rgb*=mix(vec3(.35,.38,.16),vec3(.73,.65,.49),1.-smoothstep(.2,.48,abs(abs(gWp.x)-.85)));' : ''}
     diffuseColor.rgb*=1.-texture2D(contactMap,cell/24.+.5).r;
   `,
      )
  }
  const stones = createStones({
    centre,
    size,
    at: bank.at,
    path: (x, z) => abs(x - axis(z)) < 4,
    loose: (x, z) => 0.4 + 0.45 * patch(x, z),
  })
  stones.group.material.flatShading = false
  const grass = createBlades({
    at: (x, z) => bank.at(x, z) - 0.057,
    normal: grounds.normal,
    centre,
    size,
    turf: (x, z) => {
      const margin = abs(x - axis(z))
      if (margin < 2.39 + 0.29 * sin(z)) return false
      return 0.46 * patch(x, z) + 0.35 * patch(x * 2.9, z * 2.9) + 0.19 * patch(x * 6, z * 6) > 0.094
    },
    uniforms: bank.uniforms,
    range: 26,
    density: [1780, 2370, 2980][level],
  })
  let patched = false
  function update(camera) {
    grass.update(camera)
    if (patched || !grass.group.children.length) return
    patched = true
    const mat = grass.group.children[0].material,
      build = mat.onBeforeCompile
    mat.customProgramCacheKey = () => 'bank-tuft'
    mat.onBeforeCompile = (s) => {
      build(s)
      patchBankGrassShader(s, field)
    }
  }
  scene.add(bank.group, stones.group, grass.group)
  // Several leaning sprays share a woody base. Leaves occur in staggered
  // pairs along each stem and cluster towards its outer end.
  const positions = [],
    colours = []
  function triangle(a, b, c, light) {
    positions.push(...a, ...b, ...c)
    for (let i = 0; i < 3; i++) colours.push(light, light, light)
  }
  for (let branch = 0; branch < 4; branch++) {
    const dx = 0.18 * sin(branch * 4),
      dz = 0.18 * cos(branch * 4)
    triangle([-0.015, 0, 0], [0.015, 0, 0], [dx, 1, dz], 0.34)
    for (let i = 0; i < 11; i++) {
      const y = 0.26 + i * 0.067,
        x = dx * y,
        z = dz * y,
        a = i * 2.4 + branch
      const u = 0.126 * cos(a),
        v = 0.126 * sin(a)
      const mid = [x + u * 0.53, y + 0.053, z + v * 0.53]
      const left = [mid[0] - v * 0.26, mid[1], mid[2] + u * 0.26]
      const right = [mid[0] + v * 0.26, mid[1], mid[2] - u * 0.26]
      triangle([x, y, z], left, right, 0.48 + 0.41 * y)
      triangle(right, left, [x + u, y + 0.155, z + v], 0.61 + 0.45 * y)
    }
  }
  const sprig = new T.BufferGeometry()
  sprig.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  sprig.setAttribute('color', new T.Float32BufferAttribute(colours, 3))
  sprig.computeVertexNormals()
  const shrubs = new T.InstancedMesh(
    sprig,
    new T.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: T.DoubleSide }),
    1440,
  )
  const dummy = new T.Object3D(),
    tint = new T.Color()
  shrubs.count = 0
  for (let j = 0; j < 68; j++) {
    const x = (j % 2 ? 1 : -1) * (3.45 + rand() * 4.6),
      z = rand() * 23 - 14
    const r = 0.22 + rand() ** 1.5 * 0.58
    const hue = 0.152 + 0.096 * rand()
    for (let k = 0; k < 19; k++) {
      const a = rand() * 6.28,
        d = r * rand() * 0.45,
        h = r * (0.54 + rand() * 0.7)
      const px = x + d * sin(a),
        pz = z + d * cos(a)
      dummy.position.set(px, bank.at(px, pz) - 0.055, pz)
      dummy.scale.set(h, h, h)
      dummy.rotation.set(0.65 * cos(a), rand() * 6, -0.72 * sin(a))
      dummy.updateMatrix()
      shrubs.setMatrixAt(shrubs.count, dummy.matrix)
      shrubs.setColorAt(shrubs.count++, tint.setHSL(hue, 0.16 + rand() * 0.16, 0.23 + rand() * 0.2))
    }
  }
  shrubs.castShadow = shrubs.receiveShadow = true
  scene.add(shrubs)
  return update
}
