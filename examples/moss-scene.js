// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to share the same fixed habitats, camera and seed with the moss demo.
// Updated oak contact, worn strips and exposed joints for the paving and tree studies.
// The oak shares the woodland litter and shoots. Its bark uses no cover mesh.
import {
  Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh, PerspectiveCamera, Scene,
} from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { createStandGeometry } from 'weedsjs/geometry'
import { smooth, swellNoise as noise } from '../src/surfaces/base.js'
import { hash4 } from '../src/hash.js'
import { treeStudy } from './moss-tree.js'

export const mossPlots = ['forestFloor','treeFoot','slabs','wildCobbles']
export const mossHeights = [.3,1.5,4,10]

const youngCut = .123

// The row of stones is older than its worn strip. This is the existing
// wear field, in metres in the same frame as the stone and moisture maps.
function traffic(x,z) {
  const centre = .084*Math.sin(.93*x)+.036*Math.sin(2.23*x+.7)
  const d = Math.abs(Math.abs(z-centre)-.71)
  return .055+.945*(1-smooth(.118,.276,d+.038*(noise(4*x,3*z,58)-.5)))
}

function pavingWeather(cobbles) {
  if (cobbles) return {
    growth:'joints', seed:293, moss:1, wear:traffic, sand:.12, age:.97,
    shade:(x,z)=>.56+.31*noise(.91*x,.72*z,582),
    moisture:(x,z)=>.54+.35*noise(.78*x+.35*z,1.09*z-.66*x,222),
  }
  return {
    growth:'joints', seed:815, moss:1, shade:.86, drainage:.34, sand:.16,
    // A recent break leaves a pocket of loose sand for a rosette.
    age:(x,z)=>.015+.965*smooth(.028,.068,Math.hypot(x-youngCut,z)),
    moisture:(x,z)=>.52+.39*noise(.68*x-.71*z,.55*z+.39*x,628),
    wear:(x,z)=>.07+.8*smooth(.52,.85,noise(x*.92,z*.87,732)),
  }
}

function seamPlants(ground) {
  const roots = []
  function plant(x,z,scale,yaw) {
    // A rosette needs a bare rooting point. Skip established pads.
    const soil = ground.at(x,z)
    if (soil<.0014) roots.push({x,z,y:soil-.0014,scale,yaw})
  }
  plant(youngCut,0,.32,1.27)
  for (let j=-8; j<=8; j++) for (let i=-5; i<=4; i++) {
    const [u,v,w,a] = hash4(i,j,442)
    if (u>.085 || !j && !i) continue
    plant((i+.12+.76*v)*.9,j*.6,.2+.32*w,2*Math.PI*a)
  }
  const geo = createStandGeometry('plantain',{ roots, seed:815, lod:'mid' })
  const mat = new MeshStandardNodeMaterial({ vertexColors:true, roughness:.88, side:DoubleSide })
  const plants = new Mesh(geo,mat)
  plants.name = 'Plantain in open joints'
  plants.castShadow = plants.receiveShadow = true
  return plants
}

// Keep one ten-metre bed across all views. The walking camera, seed and
// default forest options are identical for the two timed versions.
export function mossScene(api, plot, quality = 'high') {
  const scene = new Scene(), camera = new PerspectiveCamera(43, 16/9, .015, 75)
  const sun = new DirectionalLight(0xfff0d8, 2.3)
  sun.position.set(.56, .54, -.64).normalize()
  const sky = new HemisphereLight(0xe1eeff, 0x99795b, 1.21)
  scene.add(sun, sky)
  scene.background = new Color(0x282f30)
  const tree = plot === 'treeFoot' ? treeStudy(camera,sun.position) : null
  const cobbles = plot === 'wildCobbles'
  const weather = tree ? tree.weather : plot === 'slabs' || cobbles ? pavingWeather(cobbles) : undefined
  const ground = api.createSurfaces({ layers:[tree ? 'forestFloor' : plot], quality, weather,
    wear:cobbles ? traffic : tree?.weather.wear,
    ...(tree && { cell:.055, litter:tree.litter, looseness:tree.loose }),
    grounds:api.createGrounds({ seed:815, height:tree?.height ?? (()=>0) }), sun:sun.position })
  scene.add(ground.group)
  if (tree) scene.add(tree.mount(ground))
  const plants = plot === 'slabs' ? seamPlants(ground) : null
  if (plants) scene.add(plants)
  const shoots = ground.group.getObjectsByProperty('name','grounds-moss')
  const x = plot === 'forestFloor' ? .366 : 0, z = plot === 'forestFloor' ? -.201 : 0
  let height
  function pose(t) {
    const run = (t-.5)*Math.min(.25, .31*height)
    if (tree && height===10) {
      // Look past the stem. The bole continues out through the top of
      // the frame and the far corners remain on the ten-metre bed.
      camera.position.set(-6.65,10,run)
      camera.lookAt(-.78,0,run)
    } else if (tree && height===.3) {
      camera.position.set(-.58,.3,.065+run)
      camera.lookAt(-.145,.066,-.035+.42*run)
    } else if (height === 10) {
      // Nearly the whole ten-metre width at 16:9. The view stays within
      // the actual plot even at the ends of the short camera move.
      camera.position.set(run,10,0)
      camera.lookAt(run,0,0)
    } else {
      camera.position.set(x-.78*height, height, z+.12*height+run)
      camera.lookAt(x, .02, z+.42*run)
    }
    camera.updateMatrixWorld()
    ground.update(camera, 0)
    tree?.update()
  }
  function select(view) {
    height = view.height
    camera.fov = height === 10 ? 2*Math.atan(.48/Math.max(1,camera.aspect))*180/Math.PI : 43
    if (plot !== 'forestFloor' && height===4) camera.fov = 2*Math.atan(Math.min(.35,.61/camera.aspect))*180/Math.PI
    if (tree && height===10) camera.fov = 2*Math.atan(Math.min(.203,.35/camera.aspect))*180/Math.PI
    camera.up.set(0,height === 10 && !tree ? 0 : 1,height === 10 && !tree ? -1 : 0)
    camera.updateProjectionMatrix()
    ground.setWetness(view.wet)
    pose(.5)
  }
  function unlit() {
    sun.intensity = sky.intensity = 0
    scene.background.set(0)
  }
  function dispose() {
    ground.dispose()
    tree?.dispose()
    if (plants) { plants.geometry.dispose(); plants.material.dispose() }
    sun.shadow.dispose()
    scene.clear()
  }
  return { scene, camera, ground, shoots, select, pose, unlit, dispose }
}
