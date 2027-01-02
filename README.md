<h1 align="center">GroundsJS</h1>
<p align="center">58 surfaces for <strong>Three.js</strong> with height, wetness, wear and footstep data.</p>

<p align="center">
  <a href="https://github.com/maxliebscher/GroundsJS/stargazers"><img src="https://img.shields.io/github/stars/maxliebscher/GroundsJS?style=flat-square&amp;labelColor=1e2433&amp;color=d9ae74" alt="GitHub stars"></a>
  <a href="https://github.com/maxliebscher/GroundsJS/releases"><img src="https://img.shields.io/github/package-json/v/maxliebscher/GroundsJS?style=flat-square&amp;labelColor=1e2433&amp;color=434b63&amp;label=version" alt="Version"></a>
  <a href="https://github.com/maxliebscher/GroundsJS/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-434b63?style=flat-square&amp;labelColor=1e2433" alt="License Apache-2.0"></a>
  <a href="https://threejs.org"><img src="https://img.shields.io/badge/three.js-r185%E2%80%93r188-434b63?style=flat-square&amp;labelColor=1e2433&amp;logo=threedotjs" alt="three.js r185 to r188"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/"><img src="https://img.shields.io/badge/WebGL%202%20%2B%20WebGPU-434b63?style=flat-square&amp;labelColor=1e2433" alt="WebGL 2 and WebGPU"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/"><img src="https://img.shields.io/badge/live-demo-434b63?style=flat-square&amp;labelColor=1e2433" alt="Live demo"></a>
  <a href="https://github.com/sponsors/maxliebscher"><img src="https://img.shields.io/badge/%E2%99%A5-sponsor-d9ae74?style=flat-square&amp;labelColor=1e2433" alt="Sponsor"></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/GroundsJS/"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/open-demo.svg" width="300" alt="Open the live demo"></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/GroundsJS/promo/GroundsJS-Launch.mp4"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/launch.jpg">
    <img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/launch.webp" width="100%" alt="GroundsJS launch film. A tennis ball lands in snow.">
  </picture></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/GroundsJS/promo/GroundsJS-Launch.mp4"><strong>GroundsJS launch film · 64.5 seconds with sound</strong></a><br>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?drive">Drive the ball</a> ·
  <a href="https://maxliebscher.github.io/GroundsJS/examples/library.html">Surface library</a> ·
  <a href="#gallery">Gallery</a> · <a href="#quick-start">Quick start</a> ·
  <a href="https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md">API</a> · <a href="#webgpu">WebGPU</a> · <a href="#limits">Limits</a> · <a href="#licence">Apache 2.0</a>
</p>

## Drive the ball

[Open the road](https://maxliebscher.github.io/GroundsJS/examples/launch.html?drive) and drag or use **WASD** to steer. The two lanes cover all 58 surfaces in a loop. The film shows [ten pairs up close](https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=24.500) before [the full causeway comes into view](https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=41.500). You can also start driving at the end of the film.

The mesh and the rolling ball use the same height data. Sample a point to get its height, normal, surface type and wetness.

## Examples

- Watch [snow melt into puddles](https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=17.500) or [a cart track fill with water and wear down](https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=47.000).
- Compare tracks in [snow](https://maxliebscher.github.io/GroundsJS/examples/reactive/?ground=snow), [mud](https://maxliebscher.github.io/GroundsJS/examples/reactive/?ground=mud) and [sand](https://maxliebscher.github.io/GroundsJS/examples/reactive/?ground=sand). Choose a load, swipe or use the arrow keys to compare the marks.
- Inspect [moss on steps](https://maxliebscher.github.io/GroundsJS/examples/moss.html?site=steps&view=close) and [layers of autumn leaves](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=autumn&view=eye) up close.
- Switch seasons on the [beech floor](https://maxliebscher.github.io/GroundsJS/examples/beech.html?season=summer&view=eye) or compare [mown and long grass](https://maxliebscher.github.io/GroundsJS/examples/meadow.html?cut=long&view=close) from 30 cm to 30 m.
- Adjust **Wetness** and **Wear** on [cracked clay](https://maxliebscher.github.io/GroundsJS/examples/?site=Cracked%20clay), [cobbles](https://maxliebscher.github.io/GroundsJS/examples/?site=Cobblestones&wet=1) or [a cart track](https://maxliebscher.github.io/GroundsJS/examples/?site=Cart%20track). Press **←** or **→** to change surfaces. Choose **Eye**, **Detail** or **Wide**, drag to orbit and scroll to zoom.
- Compare joints in [encaustic tiles](https://maxliebscher.github.io/GroundsJS/examples/?site=Encaustic%20carpet), [laid paving](https://maxliebscher.github.io/GroundsJS/examples/paving.html?view=near) and [curved paths](https://maxliebscher.github.io/GroundsJS/examples/paths.html).
- Inspect [loose gravel](https://maxliebscher.github.io/GroundsJS/examples/?site=Gravel), [ground depth](https://maxliebscher.github.io/GroundsJS/examples/ground-depth.html) and [exposed earth](https://maxliebscher.github.io/GroundsJS/examples/earth.html).
- Drag wood across the channel in the [debris flow lab](https://maxliebscher.github.io/GroundsJS/examples/flow/) to divert the mud.

## Gallery

Each image opens its film frame or interactive scene.

<p>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=3.700"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/print.webp" width="49%" alt="Heel, arch and tread in the snow"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=11.300"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/roots.webp" width="49%" alt="A boot print on a mossy path"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=45.500"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/wire.webp" width="49%" alt="Exposed height mesh with the ball and footprints"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=15.600"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/wet.webp" width="49%" alt="A splash in the reflected light on wet stones"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=42.700"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/road.webp" width="49%" alt="All 58 surfaces in two lanes across the water"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/launch.html?t=22.800"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/dune.webp" width="49%" alt="A boot print in windblown sand"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/?site=Park%20path"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/park-path.webp" width="49%" alt="Mown blades beside loose gravel"></a>
  <a href="https://maxliebscher.github.io/GroundsJS/examples/?site=Cart%20track"><img src="https://raw.githubusercontent.com/maxliebscher/GroundsJS/main/docs/media/cart-track.webp" width="49%" alt="Water film in the wheel beds of a cart track"></a>
</p>

## Quick start

Install the package with Three.js.

```sh
npm install groundsjs three
```

The examples below use `WebGLRenderer` and assume a scene, a camera and a unit vector pointing toward the sun. For `WebGPURenderer`, see [WebGPU](#webgpu). The supported Three.js peer range is `>=0.185.1 <0.189`.

```js
import { corridor, createGround, createGrounds, loadTextures } from 'groundsjs'

const walk = [[0, -8], [1, 0], [0, 8]]
const path = corridor(walk, 3)
const ground = createGround({
  size: [16, 16],
  textures: await loadTextures(),
  grounds: createGrounds({ paths: [{ points: walk, width: 3, strength: 0.3 }] }),
  lawn: (x, z) => -path(x, z),
  sun: sunDirection
})
scene.add(ground.group)

// In the render loop
ground.update(camera, seconds)
ball.position.y = (ground.at(ball.position.x, ball.position.z) ?? 0) + radius
```

Vite and webpack 5 resolve the three WebP maps from the package. With an older Vite setup, a custom cache or hoisted dependencies can move the maps away from the optimized module. If the dev server misses them, add `optimizeDeps: { exclude: ['groundsjs'] }` so Vite serves the package's plain modules. For Rollup, use `nodeResolve()` from `@rollup/plugin-node-resolve` and `importMetaAssets()` from `@web/rollup-plugin-import-meta-assets` in the plugins list.

With esbuild, enable file imports for bundled maps. Serve the emitted files alongside the JavaScript or set `--public-path` to their URL.

```sh
npx esbuild main.js --bundle --format=esm --conditions=grounds-assets --loader:.webp=file --outdir=dist
```

A plain import map can point to the package's `src/index.js` or `src/nodes/index.js` with `textures/` next to `src/`. Bundling CDNs move the JavaScript away from its maps. With esm.sh, pass the public texture directory to `loadTextures(baseUrl)`.

```js
import { loadTextures } from 'https://esm.sh/gh/maxliebscher/GroundsJS@main'
const textures = await loadTextures('https://cdn.jsdelivr.net/gh/maxliebscher/GroundsJS@main/textures')
```

For self-hosted maps, put `gravel.webp`, `gravel-normal.webp` and `lawn.webp` in one directory. Both `loadTextures('/assets/grounds')` and `loadTextures('/assets/grounds/')` work. No special bundler condition is needed for an explicit directory.

Blend surfaces from the collection:

```js
import { corridor, createSurfaces, maskOf } from 'groundsjs'

const lane = corridor([[0, -8], [0, 8]], 2.6)
const court = createSurfaces({
  size: [16, 16],
  layers: ['cobbles', { surface: 'rammedEarth', mask: maskOf((x, z) => -lane(x, z), 1.6) }],
  wear: 0.6
})
const step = court.surfaceAt(0, 0) // { height, normal, kind: 'stone', wet, ... }
```

On medium and high, [material refinements](https://github.com/maxliebscher/GroundsJS/blob/main/docs/SURFACES.md#material-refinements) shade joints in low sun and let a layer fill hollows first. As you raise `setWetness`, pores darken before a film shines. Lower it to see damp rims. Pass `living: false` to turn all three effects off, or `living: { cavities: false }` to disable just one. Low skips all three.

Use `layers: ['snow']` for soft drifts with a worn path or add `wear: 0` for fresh powder. For a mesh you deform yourself, [createSnowSurface](https://github.com/maxliebscher/GroundsJS/blob/main/docs/SNOW-SURFACE.md) lights the changing relief and adds crystals near the camera.

### Run the examples

Open the [launch film](https://maxliebscher.github.io/GroundsJS/examples/launch.html) or the [surface lab](https://maxliebscher.github.io/GroundsJS/examples/). In the [field lab](https://maxliebscher.github.io/GroundsJS/examples/reactive/), a log wagon, a barrel, a stone sledge and a tractor axle leave different tracks. See [controls and repeatable views](https://github.com/maxliebscher/GroundsJS/blob/main/docs/REACTIVE.md#field-lab).

To run the examples locally, run `npm install` and `npm run dev` from a checkout. Open `/examples/` on the local server.

To prepare the demo site, run `npm run thumbnails` with Playwright Chromium installed, then `npm run site`. The library loads the small WebP previews from `examples/library-thumbnails/` and renders any missing ones live.

## WebGPU

Import from `groundsjs/nodes` when using [WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html). The same entry works with its WebGL2 backend. The main entry and the existing subpaths keep their original WebGL materials and do not import the node implementation.

```js
import { WebGPURenderer } from 'three/webgpu'
import { createSurfaces, loadTextures } from 'groundsjs/nodes'

const renderer = new WebGPURenderer({ canvas }) // Add forceWebGL: true to select WebGL2
await renderer.init()
const ground = createSurfaces({
  layers: ['gravel', { surface: 'lawn', mask: x => Math.max(0, Math.min(1, x + 0.5)) }],
  textures: await loadTextures(),
  size: [8, 8],
  quality: 'high'
})
scene.add(ground.group)
ground.update(camera, seconds)
await renderer.compileAsync(scene, camera) // Once before showing the scene
renderer.render(scene, camera)
```

The [image comparison](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#parity-notes) covers 125 scenes in close and plan views on two node backends, for 500 image pairs.

The node entry is **experimental**. Hardware validation covers one RTX 3080 Laptop GPU with Chrome 159 and Three.js r187. “Compared” refers to the default catalogue scenes. Offline shader tests cover additional options.

| Feature | WebGPU | WebGL2 via WebGPURenderer | Notes |
| --- | --- | --- | --- |
| `createSurfaces`, `createGround` | Compared | Compared | All 58 grounds, 14 presets, layer masks and dressing |
| `createSurfaceMaterial` | Built | Built | Offline tests cover custom geometry and standard material hosts |
| Height, parallax and `createGroundDepth` | Compared | Compared | Regular meshes only for depth. Await `depth.prepare(renderer)` before updating, or [precompile the visible ground](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#compilation) with `{ scene, camera }`. Logarithmic depth is unsupported |
| Wetness, wear, weather, cover and `ploughMaterial` | Compared | Compared | Use the returned material. A plain standard host is copied. A standard node host is retained |
| `bakeContacts` | Compared | Compared | Returns a promise. Await it before passing the result to `setContacts` |
| Paving, stone fields and paths | Compared | Compared | Four paving kinds, eight stone patterns and ten path builders |
| Baked impressions and reactive tracks | Compared | Compared | Snow, mud, sand and wet sand. A changed packed bed uploads once in full per draw cycle |
| Litter, moss, lichen and algae | Compared | Compared | Nine original litter beds and ten growth modes. The forest and shingle beds have a separate [comparison](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md) |
| [Beech floor and meadow soil](#beech-floor-and-meadow-soil) | Built | Built | Standalone beds with generated textures and three [photo views](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#beech-floor-and-meadow-soil) |
| [Living moss](#living-moss) | TSL and compute | Reduced relief and sheen | Separate [image and GPU checks](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#living-moss) |
| `createFlow` and `createFlowView` | Compared | Compared | Import both from `groundsjs/nodes`. The view requires filterable 32-bit float textures and float render targets |
| Custom GLSL | Limited | Limited | Only the constructs used by GroundsJS are translated. Unsupported statements fail at material build time |

### Compare the renderers

With `npm run dev` running, open `/examples/compare-nodes/` on the local server. Change the ground, backend, quality, camera or shadows to draw a new pair. Both sides use the same camera pose, light and simulation time. The difference toggle amplifies RGB errors fourfold for inspection.

Run both commands from a checkout on a WebGPU-capable machine with Chrome or Playwright Chromium installed. The first uses a close view at high quality. The second uses a plan view at medium quality.

```sh
npm run compare:nodes
npm run compare:nodes -- --view plan --quality medium
```

Each command starts its own loopback server and a visible browser. It saves both PNGs and `report.json` under `output/nodes/` and exits nonzero for missing pairs, errors or exceeded [limits](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#measurement). The default mean absolute error limit is 1 sRGB level out of 255, with two documented WebGPU exceptions for grain tint. An explicit `--max-mae` applies to every selected case.

```sh
npm run compare:nodes -- --backend webgl --filter terrain-relief,growth-round --max-mae 1
npm run perf:nodes
```

The [performance run](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#performance) measures sustained throughput at 1920 × 1080 across five scenes, an empty baseline and a heavy scene. It alternates renderer order and reports CPU submission, optional GPU timers, compilation and resource counts after disposal separately. If doubling the heavy scene’s pixel count fails to increase the median time, the command marks the comparison invalid and exits nonzero. Reports go to `output/nodes-perf/`.

Median milliseconds per frame at 1920 × 1080 on an RTX 3080 Laptop GPU with Chrome 159 and Three.js r187, using the default `npm run perf:nodes` settings.

| Scene | Classic WebGL2 | Nodes, WebGPU | Nodes, WebGL2 |
|---|---:|---:|---:|
| Empty | 0.00 | 0.27 | 0.03 |
| Gravel surface | 0.67 | 0.85 | 0.75 |
| Tractor track | 1.03 | 1.20 | 1.09 |
| Terrain relief | 1.40 | 1.78 | 1.50 |
| Trodden snow | 0.20 | 0.39 | 0.25 |
| Water channel | 0.51 | 0.70 | 0.56 |
| Heavy scene with shadows | 1.20 | 1.48 | 1.30 |

The empty scene measures renderer overhead. In this run the first compilation with nodes took about 0.2 to 1.1 seconds per ground. [Prepare the ground](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#compilation) before showing it.

## API

| For | Start with |
| --- | --- |
| Heights, normals and wheel ruts | [`createGrounds`](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#creategroundsoptions) works on its own with your material |
| Lawns, gravel edges, planting and basin openings | [`createGround`](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#creategroundoptions) |
| The registry, custom surfaces and blends | [Surface catalogue](https://github.com/maxliebscher/GroundsJS/blob/main/docs/SURFACES.md) · [Layers and transitions](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#weather-and-transitions) |
| Setts, slabs, kerbs, streets and junctions | [`createPaving`](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#createpavingoptions) · [`buildPath`](https://github.com/maxliebscher/GroundsJS/blob/main/docs/PATHS.md) |
| Footprints, wheel marks and deformable ground | [Impressions](https://github.com/maxliebscher/GroundsJS/blob/main/docs/IMPRESSIONS.md) · [Reactive ground](https://github.com/maxliebscher/GroundsJS/blob/main/docs/REACTIVE.md) |
| Debris, water and moving obstacles | [Flow simulation](https://github.com/maxliebscher/GroundsJS/blob/main/docs/FLOW.md) |

Keep the three WebP maps in `textures/` next to `src/`, or pass their directory URL to `loadTextures()`. The reactive surface generates its own grain map.

## Living moss

Open [Moss](https://github.com/maxliebscher/GroundsJS/blob/main/examples/moss.html) to move from leaf tips at 30 cm to a ten-metre survey. Slide **Wetness** to see a dry shoulder turn green and beads form on sheltered tips. The forest mixes raised cushions, a low carpet and feathery runners. A few mature stands carry capsules.

At the [tree foot](https://github.com/maxliebscher/GroundsJS/blob/main/examples/moss.html?site=treeFoot&view=close), moss follows the bark furrows and gives way to needles and crumbs of earth between the roots. Wet beech leaves darken and catch a soft highlight. At 10 m, neighbouring cushions join into mats across the forest floor.

Look for folded shoots and pockets of sand in the [slab joints](https://github.com/maxliebscher/GroundsJS/blob/main/examples/moss.html?site=slabs&view=close). In [shaded cobble gaps](https://github.com/maxliebscher/GroundsJS/blob/main/examples/moss.html?site=wildCobbles&view=close), creeping shoots connect upright tufts and feathery fronds. The [survey](https://github.com/maxliebscher/GroundsJS/blob/main/examples/moss.html?site=wildCobbles&view=far) shows two worn strips through the moss.

With the [WebGPU setup](#webgpu), the default forest includes the living bed.

```js
import { createSurfaces } from 'groundsjs/nodes'

const floor = createSurfaces({ layers: ['forestFloor'], size: [10, 10] })
scene.add(floor.group)
floor.setWetness(0.78)
floor.update(camera) // Repeat after moving the camera or the ground.
renderer.render(scene, camera)
```

For stone joints, use `layers: ['slabs']` and `weather: { growth: 'joints', moss: 1, shade: .85, moisture: .75 }`. For a tree, see [placement and controls](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#living-moss). The same TSL material runs on the WebGL 2 fallback with less relief and sheen. The classic entry keeps the original moss.

Run `node tools/compare-nodes.mjs --moss` on a hardware-accelerated machine. Open the printed `index.html` for full frames, movement strips, instance and triangle counts, and paired timings.

## Moss, lichen and algae

Choose `weather.growth` when creating a surface. Set `moss` for cushions and shoots or `algae` for a film. Moisture, shade, age and wear accept values from 0 to 1 or functions of X and Z in metres. Generated grounds use group coordinates. Standalone surface materials use world coordinates. The underlying surface still determines the footstep sound.

```js
import { createSurfaces } from 'groundsjs'

const paving = createSurfaces({
  layers: ['slabs'],
  size: [8, 8],
  weather: {
    growth: 'joints', moss: 0.9, moisture: 0.78, age: 1,
    shade: (x, z) => 0.6 + 0.25 * Math.sin(x + z),
    wear: x => Math.exp(-3 * x * x)
  }
})
scene.add(paving.group)
// Call paving.update(camera) as the camera moves.
```

The exported `growthModes` list and TypeScript type `GrowthMode` cover `carpet`, `joints`, `dry`, `lava`, `cups`, `mint`, `gold`, `rust`, `round` and `film`. The [forest path](https://maxliebscher.github.io/GroundsJS/examples/moss.html?site=path&view=eye), [schist ledge](https://maxliebscher.github.io/GroundsJS/examples/moss.html?site=rock&view=eye), [lava field](https://maxliebscher.github.io/GroundsJS/examples/moss.html?site=lava&view=eye) and [stone steps](https://maxliebscher.github.io/GroundsJS/examples/moss.html?site=steps&view=close) include example scenery. Use the camera and quality menus to compare the same patch at different distances and detail levels.

## Ground litter

Explore [autumn leaves](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=autumn&view=eye), [climbing ivy](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=ivy&view=eye), [roots in gravel](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=roots&view=eye) and [windfall against masonry](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=wall&view=near). Each study has eye, near and far views. The example builds its own walls and overhead branches.

```js
import { createLitter } from 'groundsjs'

const bed = createLitter({
  bedType: 'autumn', layers: ['slabs'], size: [8, 12], seed: 42,
  species: ['oak', 'beech', 'birch'], season: 'autumn', decay: .38,
  density: 320, pressure: (x, z) => Math.exp(-18 * (x - 0.12 * Math.sin(z)) ** 2)
})
scene.add(bed.group)
// In the render loop
bed.update(camera, seconds)
```

Use `bedType: 'forest'` for [mixed litter](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=forest&view=eye) or `'shingle'` for [small stones and pebbles](https://maxliebscher.github.io/GroundsJS/examples/litter.html?bed=shingle&view=near). [Placement](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#createlitteroptions) happens once at construction. Use `transport` to move pieces before settling and `deposit` to concentrate them. Query footing with `bed.surfaceAt(x, z)`, change wetness with `bed.setWetness(value)` and release resources with `bed.dispose()`. TypeScript exposes `CreateLitterOptions` and `LitterBed`.

## Beech floor and meadow soil

Open the [beech floor](https://maxliebscher.github.io/GroundsJS/examples/beech.html?season=autumn&view=eye) to compare loose copper leaves in autumn with the pressed summer litter. In the [meadow](https://maxliebscher.github.io/GroundsJS/examples/meadow.html?cut=mown&view=close), compare the cut tips and broad mower passes with [leaning stems and seed heads](https://maxliebscher.github.io/GroundsJS/examples/meadow.html?cut=long&view=eye). Press **1**, **2** or **3** for 30 cm, eye height or 30 m. **H** hides the controls.

Both demos print load stages in the console when the first picture is ready. Append `&gpu=1` to a photo link for the median GPU time at 2560 × 1440. See the [measurement and CPU preview instructions](https://github.com/maxliebscher/GroundsJS/blob/main/docs/NODES.md#beech-floor-and-meadow-soil).

These standalone beds use `groundsjs/nodes` with Three.js `WebGPURenderer`, including its WebGL2 backend. They generate their own textures. Start with a lit scene, camera and initialized renderer.

```js
import { createBeechFloor, createMeadowSoil } from 'groundsjs/nodes'

const bed = createBeechFloor({ season: 'summer', size: [12, 12], seed: 41 })
// For a meadow, use createMeadowSoil({ cut: 'long', size: [12, 12] })
scene.add(bed.group)

function draw() {
  bed.update(camera)
  renderer.render(scene, camera)
}

draw()
```

Call `draw()` again after moving the camera or calling `bed.setWetness(value)`. Use `bed.at(x, z)` for the ground height and `bed.surfaceAt(x, z)` for the local slope, material and moisture. Call `bed.dispose()` when removing the bed. The [soil API](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#beech-floor-and-meadow-soil) covers shade, outcrops and optional drought cracks.

## Ways and winter

Walk the [heath boardwalk](https://maxliebscher.github.io/GroundsJS/examples/ways.html), [vineyard](https://maxliebscher.github.io/GroundsJS/examples/ways.html?place=1), [park alley](https://maxliebscher.github.io/GroundsJS/examples/ways.html?place=2), [forest hollow](https://maxliebscher.github.io/GroundsJS/examples/ways.html?place=3) or [winter wood](https://maxliebscher.github.io/GroundsJS/examples/ways.html?place=5). Drag to look and use **WASD** to walk. Choose **low** for lighter geometry.

`createWays` takes polylines in metres. Set `gauge` for paired wheel tracks or leave it at zero for a footpath. Pass `height` to `createGrounds` and use `mask` for a worn surface layer. The example adds vegetation, structures and ice separately.

```js
import { createWays } from 'groundsjs'

const track = createWays({
  lines: [{ points: [[0, 12], [1, 0], [-2, -12]], width: 2.4, gauge: 1.4, ditch: 0.12 }],
  season: 'autumn'
})
const sample = {}
track.sample(1, 0, sample) // Reuse for height, wear, wet, growth and litter.
```


## Limits

- Use the main entry with `WebGLRenderer` and [the node entry](#webgpu) with `WebGPURenderer`. Keep each ground and its renderer on the same path.
- Static sites are intended for up to about 40 × 40 m per ground. The surface mesh and the stones are built up front. Blades are built as the camera approaches.
- The reactive field follows a player or camera. A fixed-size cache retains recently visited tracks just outside the detailed area. Long trips, teleports and cache pressure can retire them. Use a local coordinate system for large worlds.
- Blades and stones receive shadows but do not cast them.
- The soil studies include ground cover. For separate planting on catalogue grounds, pass its far colour with `setCover`. See [Planting](https://github.com/maxliebscher/GroundsJS/blob/main/docs/API.md#planting).

## Licence

Code: [Apache License 2.0](https://github.com/maxliebscher/GroundsJS/blob/main/LICENSE) © 2026 Max Liebscher. Use it in games, products and client work, free or paid. If you pass on the code or something built from it, include the licence and the credit from [NOTICE](https://github.com/maxliebscher/GroundsJS/blob/main/NOTICE). The credits screen or the documentation is a good place.

Film and pictures: [CC BY 4.0](https://github.com/maxliebscher/GroundsJS/blob/main/LICENSE-MEDIA.md).
