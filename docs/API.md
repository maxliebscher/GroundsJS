# GroundsJS API

Units are metres, Y points up, coordinates are XZ.

### Placement and precision

Build a patch near its own origin. You can move, rotate and uniformly scale `ground.group` or its parents. Use a positive scale on all three axes. A negative, zero or non-uniform scale is unsupported and triggers a warning once per group. Ground heights, masks, impressions, scatter, stone pools and depth pages use group coordinates. Call `ground.update(camera, seconds)` after moving the camera or group, then `depth.update(renderer, camera)` if using relief. Cameras may have parents. Sun directions are world directions.

```js
import { Vector3 } from 'three'

ground.group.position.set(10000, 0, -10000)
ground.group.rotation.y = Math.PI / 2
const p = ground.group.worldToLocal(player.getWorldPosition(new Vector3()))
const hit = ground.surfaceAt(p.x, p.z)
if (hit) ground.group.localToWorld(p.setY(hit.height))
```

`centre` selects a rectangle of the local field. It does not move the origin of the field. Keep callbacks, `at`, `surfaceAt`, contact coordinates and masks in that frame. Returned normals are local. Large **local** coordinates (for example `centre: [10000, 10000]`) do not support millimetre detail. Float32 steps there are about 0.98 mm. Use the group transform above for distant sites. For worlds where the camera, shadows or instanced objects still shake, shift the scene origin near the camera. Standalone `createSurfaceMaterial` and `createPavingMaterial` use the host's world coordinates.

## createReactiveGround(options) and createDeformation(options)

See [Reactive ground](REACTIVE.md) for the moving window, contacts, support queries and fixed time step. The renderer-free field and drawable surface share the same interface.

## createGrounds(options)

The height field. No renderer or DOM needed. See [ground impressions](IMPRESSIONS.md) for wheel profiles, walking lines, standing places, level water, filtered queries, the camp preset and offline export.

| Option | Default | Meaning |
| --- | --- | --- |
| `paths` | `[]` | Point lists or `{ points, width = 3.7, strength = 1, gauge, wetness, sink = 0, bank = 0.7 }`. `sink` lays the way that many metres below its surroundings, `bank` is the width of the ragged slope beside it |
| `areas` | `[]` | `{ points, lift = 0.15, soft = 0.5, ragged = 0.2, reach, uneven }`. Raises the ground inside a polygon, or lowers it with a negative `lift`. The edge is `soft` metres wide and wanders by `ragged` metres. With `reach` the step runs out that far inside, like a bank |
| `uneven` | `0` | Height in metres of bumps and hollows from trodden use. An area can set its own |
| `height` | `() => 0` | Terrain below the paths |
| `seed` | `815` | Variation |
| `wetness` | `0.6` | Moisture in the tracks |

Returns `sample(x, z, out)` with `distance`, `route`, `side`, `along`, `lift`, `y`, `rut`, `ridge`, `shoulder`, `wet`, `mask` and `area`; `at(x, z)`; `normal(x, z, step, out)` (both `step` and the reusable output array are optional); and `apply(geometry, { absolute, attribute })`, which displaces an existing geometry and can be repeated safely.

## createGround(options)

| Option | Default | Meaning |
| --- | --- | --- |
| `textures` | required | Result of `loadTextures()` |
| `grounds` | flat | Result of `createGrounds()` |
| `size`, `centre` | `[10, 10]`, `[0, 0]` | Extent |
| `cell` | `0.08` | Mesh spacing. Outlines are cut exactly along straight runs at any spacing |
| `lawn`, `bed`, `hole` | none | Signed distance functions, negative inside. Beds appear only within a lawn |
| `contacts` | `[]` | Footprints that darken the ground around them. See [Contacts](#contacts) |
| `edge` | `{}` | `{ ragged, spill }` in metres. `ragged` (up to 0.2) moves the lawn outline in small waves, `spill` lets earth crumble from the cut into the gravel and hangs sod over the edge. Try 0.04 and 0.15 |
| `patches` | `0` | Lean, dry ridges and lush hollows in the lawn, from 0 to 1. Colour and blade length follow together |
| `cover` | none | Colour of a planting seen from afar. See [Planting](#planting) |
| `looseness`, `damp` | `0.45`, `0` | Number or function from 0 to 1 |
| `wetness` | `0.2` | Overall wetness, strongest in the ruts |
| `tint` | white | Gravel colour multiplier |
| `bedHeight`, `bedColours` | `0.12`, three colours | Mound height and simple flower rings from the rim inward, 0.45 m each. `null` leaves the bed bare for a plant library |
| `holeDepth` | `0.6` | Depth of the cut walls. The floor is yours |
| `sun` | | Direction towards the sun, for shadows between the stones |
| `quality` | `'high'` | `'high'`, `'medium'` or `'low'` |

The result has `group`, `mesh`, `uniforms`, `at(x, z)`, `update(camera, seconds)`, `setQuality(name)`, `setWetness(value)`, `setSun(direction)`, `setContacts(list)`, `setCover(cover)` and `dispose()`. `at` includes lawn and bed heights and returns `null` over a hole or outside the extent. `dispose` leaves the textures to you.

CPU field queries keep float32 samples. GPU masks, climate and the surface control map use 8 bits per channel (at most 0.5/255 absolute packing error for values in [0, 1]). Lawn distances are clamped to ±9 m. The lawn control map, planting cover, caps, deposits and depth state use half floats. Cover keeps dark linear colours and values above 1. Packing error is below one half-float spacing, under 0.1% for normal values and under 0.00000006 for subnormals within range. Terrain heights and track coordinates stay float32 with explicit bilinear interpolation.

The public field textures (`gMap`, `gMask`, `gWeather`, `gCover`, `gCaps`, `gDeposit` and `gTrack`) keep their original `Float32Array` in `.image.data`. These are the CPU samples. After editing them in place, set `texture.needsUpdate = true` to update the shader input.

Use `readField(texture, out?)` from `groundsjs` or `groundsjs/nodes` to read the uploaded values as a flat RGBA `Float32Array`, with X varying fastest. It decodes byte, half-float and float fields. The optional destination must have one float per component. Call it again after changing a field.

```js
import { readField } from 'groundsjs'

const rgba = readField(ground.uniforms.gMap.value)
ground.setContacts(contacts)
readField(ground.uniforms.gMap.value, rgba)
```

In a custom surface use `linearField(gTrack, uv)` for tracks. GroundsJS also redirects ordinary two-argument `texture2D(gTrack, uv)` and `texture(gTrack, uv)` calls to that helper.

## createSurfaces(options)

One to four surfaces from the [collection](SURFACES.md), blended by masks.

| Option | Default | Meaning |
| --- | --- | --- |
| `layers` | required | Names or `{ surface, mask, angle, scale, tint }`. Every layer after the first needs `mask(x, z)` from 0 to 1. `tint` is a colour or three linear factors, also above 1 |
| `living` | `true` | All [three switches](SURFACES.md#material-refinements) are on at medium and high, off at low. Use `false` to disable all or `{ wetness: false }` to disable only the wet finish. |
| `tracks` | `null` | `[{ points, width, gauge, strength }]`. Wheels leave fine streaks and two pressed lanes along the line, on loose surfaces such as rammed earth and sand. Colour and fine relief only: give the same points to `createGrounds` for real ruts |
| `grounds`, `size`, `centre`, `cell` | as above | Height field, extent and mesh spacing |
| `wetness`, `damp` | `0`, `0` | Overall wetness from 0 to 1 plus a local number or function. Pores darken before a film forms. Lower `setWetness` to leave a damp rim and set it to zero to clear the rim. |
| `wear` | `0.5` or [site field](SURFACES.md#wear-and-drainage) | Number or function from 0 to 1. Worn stone shines, wood greys, gravel packs down |
| `dust` | `0` | Number or function from 0 to 1. Dust fills joints first and stays thinner in worn lanes |
| `drops` | `0` | Single drops where `damp` fades out, from 0 to 1. Made for `splash()` |
| `looseness`, `contacts`, `patches`, `cover`, `tint`, `sun`, `quality` | as above | `looseness` sets gravel density or the local supply of loose fines on a [prepared bed](SURFACES.md#wear-and-drainage). `patches` controls the lawn |
| `textures` | | Needed for gravel, cart track and lawn |
| `material` | new standard material | Caller-owned host for the ground mesh. In `createStoneField` it shades the joint bed. The stones have their own material and keep the cut of the `quality` they were built with. Later, `setQuality` changes the bed and hides or restores their growth and loose detail |
| `litter` | forest mix on a single default `forestFloor` | Use `false` to skip the loose bed or pass [placement options](#createlitteroptions). The weather layer still supplies needles. |
| `weather` | surface default | Pass `null` to disable the default weather |

The upper layer settles into joints and hollows of the lower one first. The result has `group`, `mesh`, `layers`, `at(x, z)`, `surfaceAt(x, z, out)`, `update`, `setQuality`, `setWetness`, `setWear`, `setSun`, `setContacts`, `setCover` and `dispose`. With a function for `wear`, `setWear(0.5)` keeps it as given and other values scale it.

`surfaceAt` reuses the supplied output object and returns a fresh normal array on each call. A saved normal stays valid when you reuse the object.

Use the material on the returned mesh. With a supplied host, the ground borrows it or uses a copy when it needs separate shader inputs. Disposing the ground releases its own resources and restores hooks on a borrowed host. Dispose of the supplied material yourself after its last use.

Disposing a borrowed host first also releases the ground and its depth pass. Material clones share the ground textures until the last copy is released. Dispose of each clone when done. A clone keeps the furrows but starts without the mesh's depth pass. Calling `ploughMaterial` on any copy changes only that copy.

`createGroundDepth(ground)` requires a regular mesh. An imprint grid already supplies its own relief. This applies to `tractorTrack`, `rutPools`, `leafMud`, `meadowTrack` and `campGround`. For options loaded at runtime, check `if (!ground.grid)` before attaching depth. Call `ground.update(camera)` before `depth.update(renderer, camera)` and dispose of depth before the ground.

Depth quality defaults to `high`. Use `medium` or `low` for smaller maps. Both renderers support standard and reversed depth. Leave `logarithmicDepthBuffer` off when using this pass.

Relief shadows follow one sun. Match `setSun` to the scene's directional light. With several direct lights the same fine shadow affects their combined response. With only point or spot lights the ground skips the sun rays. Puddles, mineral highlights and snow glints can exceed 1 in linear colour. Check them with your scene's exposure and tone mapping.

## Build a ground in a worker

Use `groundsjs/worker` to build fields, atlases and litter off the main thread. Options can include functions, which cannot be sent to a worker. Define them in a module that both sides import.

```js
// yard.js
export const yard = ({ moss }) => ({ layers: ['cobbles'], size: [8, 20], weather: { moss, litter: .3 } })

// yard-worker.js
import { createSurfaces } from 'groundsjs/nodes'
import { serveGround } from 'groundsjs/worker'
import { yard } from './yard.js'
serveGround(createSurfaces, yard)

// page.js
import { createSurfaces } from 'groundsjs/nodes'
import { loadGround } from 'groundsjs/worker'
import { yard } from './yard.js'
const ground = await loadGround(createSurfaces, yard, {
  createWorker: () => new Worker(new URL('./yard-worker.js', import.meta.url), { type: 'module' }),
  input: { moss: .5 },
})
```

The ground is the same one, byte for byte. If the worker cannot start or throws, the page does the work itself and `onFallback(error)` is called. `input` is plain data. The description must give the same result on both sides, so take random numbers from a seed. Register your own surfaces in the shared module. Living joints, turf, imprints and pressed leaves still do part of their work on the page.

`bakeGround(create, options)` and `buildGround(create, options, steps)` are the two halves, for a worker of your own. The steps can be cloned or transferred and are used once.

## createLitter(options)

`createLitter` returns the same ground as `createSurfaces` with loose pieces on top. It defaults to `layers: ['forestFloor']` and an autumn leaf bed. Use `bedType: 'forest'` for moss, needles, leaves, twigs and small stones, or `'shingle'` for chipped stones and rounded pebbles. The other beds are `mulch`, `drift`, `needles`, `verge`, `wall`, `roots`, `ivy` and `crossing`.

| Placement option | Meaning |
| --- | --- |
| `seed`, `density` | Repeatable scatter and candidates per square metre at high quality. The forest mix uses 45 candidates and other beds use 160. |
| `bakedOnly` | Bake the loose pieces into the ground colour and skip their meshes. Defaults to `true` for `bedType: 'forest'` at low quality and `false` otherwise. |
| `species` | A list of beech, oak, maple, birch, hornbeam or poplar. Repeat a name to weight it. |
| `season`, `decay` | Spring, summer, autumn (default) or winter in lowercase. Override the usual decay with a number from 0 for fresh litter to 1 for a vein skeleton. |
| `wind`, `sourceBounds`, `transport` | Drift angle in radians, group-local source rectangle `[minX, minZ, maxX, maxZ]` and optional `(x, z) => [dx, dz]` travel in metres. With transport the source can lie outside the bed. Only pieces landing inside it settle. |
| `deposit`, `pressure` | Functions of `(x, z)` from 0 to 1. Set the local chance of accumulation and how much the bed is pressed down. |

On a single `forestFloor`, the `forest`, `autumn` and `mulch` beds include a layer of old leaves. Its colour and surface normals follow the hollows, worn paths and obstacles. It adds no meshes. For a cheaper forest with flat silhouettes, pass `litter: { bakedOnly: true }` to `createSurfaces` or `bakedOnly: true` to `createLitter`.

Placement and `bakedOnly` are fixed at construction. Pass `wetness` from 0 to 1 or call `setWetness(value)` to darken and flatten the leaves. Call `update(camera, seconds)` before rendering. Three mesh levels blend into the baked ground colour with distance. Footing queries still return the supporting ground or root. Call `dispose()` when done.

## Beech floor and meadow soil

Import `createBeechFloor(options)` or `createMeadowSoil(options)` from `groundsjs/nodes`. Each constructs one `SoilGround` synchronously, including the distant colour projection. Construction cost grows with area. Keep the instance while moving the camera or changing wetness.

| Option | Default | Meaning |
| --- | --- | --- |
| `size`, `centre` | `[36, 36]`, `[0, 0]` | Side lengths up to 64 m each and the local XZ centre |
| `seed` | `41` | A safe integer for repeatable relief and placement |
| `height(x, z)` | Zero | Extra height in metres, added to the bed relief |
| `shade` | Filtered canopy in the wood, open sky in the meadow | A number or function of XZ from 0 to 1. One blocks direct sun. A supplied field replaces the generated mask. |
| `outcrops` | Roots and stones in the wood, none in the meadow | An array of `Outcrop` records in bed coordinates. An empty array removes the generated outcrops. |
| `wetness` | `0` | Added water from 0 to 1. Hollows can remain damp at zero. |
| `season` | `'autumn'` | Beech only. Use `'summer'` for last year's pressed leaves. |
| `cut`, `drought` | `'mown'`, `false` | Meadow only. Use `'long'` for uncut grass. Drought permits cracks in dry, sunlit patches. |

Add `bed.group` to the scene and call `bed.update(camera)` before rendering, including before the first compile. The group contains the terrain `mesh` and nearby details. `bed.setWetness(value)` changes how much water the surface absorbs. `bed.dispose()` removes the group and releases its resources.

Both queries use bed-local coordinates and return `null` outside the rectangle. `bed.at(x, z)` measures the terrain, including outcrops. Loose leaves and standing blades sit above it. `bed.surfaceAt(x, z, out?)` fills a reusable object or returns a new `SoilSample`. Its `name` is `beechFloor` or `meadowSoil`. The `kind` and `material` fields both report `leaves`, `earth`, `wood` or `stone`. Depth is zero. In addition to height, normal, hardness and wetness it reports `sun`, `moss`, `drift` and `crackExposure` in [0, 1]. Crack exposure measures suitability for cracks. It is zero unless drought is enabled.

`bed.meanReflectance` is the area-weighted dry RGB projection in linear light. Camera angle, daylight, contact shadows, wetness and tone mapping all affect the final picture. See the [rendering and capture notes](NODES.md#beech-floor-and-meadow-soil).

## createSurfaceMaterial(options)

Use the shading options above on an existing mesh laid out in world XZ. Only `createSurfaces` builds geometry for `litter`, `imprints` and `outcrops` or accepts `grounds` and `cell`. Supply `size` for masks, local fields, weather and baked finishes. The `centre` defaults to the origin. `upOnly` leaves steep faces unchanged. `state: true` reads the `groundState` vertex attribute. World positions still include the batch, instance and model transforms.

Returns `material`, `setQuality`, `setWetness`, `setWear`, `setSun`, `setContacts`, `setCover` and `dispose`. The last two setters need `size`.

On an existing snow mesh, set `state: true` and `wear: 0` to drive compaction from `groundState.y` alone. Supply a four-component vertex attribute with compression from 0 to 1 in the second channel. Use `[0, 0, 0, 0]` for fresh snow. The host supplies displacement and normals. The material changes the finish without moving the vertices.

## createSnowSurface(options)

[Fresh snow](SNOW-SURFACE.md) for a mesh whose height changes. Both entries return a bed material, a material for loose pieces, a nearby crystal group and a local light map. Call `invalidate` over changed bounds, then `update(camera, surfaceAt, renderer)` before drawing. The host retains its mesh and renderer. Call `dispose()` on the snow when finished.

## Weather and transitions

The [library lab](../examples/library.html) shows every registered finish. Thumbnails and walkable examples use 12 × 12 m plots, directional shadows and the same procedural sky reflection. Thumbnails use medium quality and a coarser mesh. Build time includes the first camera update and excludes shader compilation and rendering. Select a thumbnail or use the walk strip. Move with WASD or arrows, drag to aim, then compare the same ground at 0.4, 1.7 and 15 m. The Weather menu rebuilds the scene at the current camera position.

```js
import { createSurfaces, transition, groundPresets } from 'groundsjs'

const verge = transition((x, z) => 0.72 - Math.abs(x), {
  width: 0.18, ragged: 0.14, spill: 0.09, erosion: 0.018, seed: 94
})
const site = createSurfaces({
  size: [4, 6],
  layers: ['aggregate', { surface: 'bed', mask: verge }],
  weather: {
    moisture: 0.74, shade: x => x < 0 ? 0.82 : 0.4, age: 0.9,
    wear: x => Math.max(0, 1 - Math.abs(x) * 2), drainage: 0.3,
    moss: 0.94, algae: 0.34, weeds: 0.78, litter: 0.7,
    mud: 0.3, puddles: 0.85, wind: [1, -0.3]
  },
  outcrops: [
    { kind: 'root', points: [[-1.6, 0], [-1, 0.24], [-0.5, 0.1]], radius: 0.09 },
    { kind: 'stone', centre: [0.83, -0.4], radius: 0.16 }
  ]
})
scene.add(site.group)
// Each frame before rendering
site.update(camera, elapsedSeconds)
// On removal
site.dispose()
```

All positions, radii, distances and grid spacings are in metres. Roots taper in point order. Add branches as smaller roots. Caps alter the mesh and footing. The underlying layer still supplies the step kind. Use a cell smaller than the radius. The default for raised baked finishes is 20 mm, or 10 mm with caps or raised deposits, increased for large areas to target about 54,000 grid cells. A single wild cobble layer with `weather.mud > 0.56` targets about 83,000 cells to resolve sediment around the crowns. An explicit cell takes precedence. Call `update` before rendering to select the distant mesh, thin small stones and moss tips, and switch between nearby grass clumps and distant single blades. Each update reserves the visible terrain mesh and apportions the remaining detail by distance, aiming for at most 495,000 triangles for a single ground including one directional shadow pass. A fine explicit grid can exceed that target by itself. Additional lights or grounds add their own submissions. Shadow maps and a shadow-casting light must be enabled in the host.

Root and stone shading uses a local map over the combined outcrop bounds. For closely spaced features its target spacing is 1.5 mm, capped at 1280 samples per axis. Widely separated groups on one ground have coarser bark. Bark grooves change height and surface normals. On a single gravel layer, caps concentrate loose grit and litter around their feet. An explicit `weather.litterBed` overrides this litter distribution.

### Deposits

`weather` accepts the following controls. Strengths range from zero to one. Use `weather: {}` for the basic moisture field alone. Omit weather to preserve the original surfaces. Single-layer forest grounds, volcanic gravel, wild cobbles and road slabs in `createSurfaces` supply default deposits when omitted.

| Input | Meaning |
| --- | --- |
| `moisture`, `shade`, `slope`, `wear`, `age`, `drainage` | Numbers or functions of group X and Z (world X and Z for standalone materials). Defaults are 0.55, 0.3, estimated slope, the outer wear setting, 0.8 and 0.4. More drainage dries hollows. |
| `edge`, `wind`, `seed` | Signed distance to shelter, downwind XZ vector and integer scatter seed. Defaults use the nearest transition or rectangle rim, positive X and zero. Initial contacts add shelter. |
| `moss`, `algae`, `weeds`, `litter` | Film and cushions, dark green stains, joint shoots and a mixture of leaves, needles, twigs and bark. |
| `growth` | Moss and lichen pattern. On `forestFloor`, `carpet` combines cushions with low, spreading fronds. On `slabs`, `cobbles`, `roadSlabs` and `wildCobbles`, `joints` keeps moss in the recesses. Set `moss` above zero. |
| `litterBed` | Optional number or spatial function for pre-existing litter, from 0 to 1. Set `litter` above zero. The open floor default is zero except on forest surfaces. |
| `litterMix` | Relative weights for needles, twigs, bark and leaves in that order. Default `[0.46, 0.14, 0.12, 0.28]`. Use `[1, 0, 0, 0]` for needles alone. |
| `soil`, `sand`, `mud`, `puddles` | Relative washed sediment amounts and pooled surface film. |
| `frost`, `ice`, `snow` | Crystalline whitening, thin ice and old snow patches. For example, use `weather: { moisture: 0.9, frost: 0.5, ice: 0.7, snow: 0.65 }`. |

The fields are baked at construction. Rebuild to change deposition, wind or shelter. The existing wetness, wear and contact setters still update shading. They do not redistribute accumulated material. `surfaceAt().wet` estimates local moisture before fine grain, frost and snow. Puddles, thin ice and frost are shading effects. Moss, retained sediment and old snow also raise the mesh. Static snow adds up to 19 mm. It does not deform or bury existing lawn blades.

`createSurfaceMaterial` accepts the weather fields and an optional `height(x,z)` for slope and depressions. Its optional `climate` map contains moisture, growth, retention and pool potential in channels 0 through 3. Its optional `deposit` map holds moss coverage, sediment coverage, litter retention and rise in metres. Call `map.sample(x,z,channel)` for bilinear interpolation or `map.get(x,z,channel)` for nearest sampling. The fine deposit map uses 8 mm samples up to 640 texels per axis, or 1280 for living joints on the node entry. When mud exceeds 0.56 and wear is a function, the contact map uses 14 mm samples up to 1024 texels per axis to resolve tyre ribs. Only `createSurfaces` builds shoots, litter, cushions and outcrops.

### Living moss

Use `createSurfaces` from `groundsjs/nodes` with `WebGPURenderer`. The bed uses a single layer. Omitting `weather` gives `forestFloor` its default woodland climate, root network and litter. An explicit weather object replaces those defaults. For example, the following field keeps the trunk clear and favours the sheltered side of its base.

```js
import { createSurfaces } from 'groundsjs/nodes'

const bed = createSurfaces({
  layers: ['forestFloor'], size: [4, 4],
  weather: {
    growth: 'carpet', moss: 1, shade: .78, moisture: .65, wear: .08,
    treeFoot: (x, z) => Math.hypot(x - .4, z + .2) - .18,
    barkSites: [{ at: [.22, .12, -.2], normal: [-1, 0, 0], cover: 1, moisture: .8 }],
    wind: [-.9, .4], seed: 371
  }
})
```

- `treeFoot(x, z)` returns signed distance in metres, negative inside the trunk. Supply the tree separately. Root and stone `outcrops` exclude shoots on exposed caps. A root shelters its lee. The wind vector also orients the fronds. Set `weather.litter` above zero to show the woodland needle layer between the roots. Use `weather.age(x, z)` to thin the moss where fresh litter has buried it.
- With `forestFloor` and `growth: 'carpet'`, pass an optional array of `weather.barkSites` at construction. Each candidate has a local XYZ position `at` in metres, a nonzero outward XYZ `normal`, a placement probability `cover` and local `moisture`. Both fractions run from 0 to 1. The [oak example](../examples/moss-tree.js) samples triangles by area and uses the height above soil, slope, shelter and furrow depth to choose sites. The ground rejects buried points and shares the woodland shoot budget with the remaining tufts.
- The default woodland uses a filtered deposit on its distant grid. `readField(bed.uniforms.gDeposit.value)` reads the active upload. The CPU height queries and the original float samples stay fixed across view changes.
- `growth: 'joints'` with positive `moss` favours saw cuts and sheltered shoulders on `slabs` and `roadSlabs`. On `cobbles` and `wildCobbles` it follows local troughs and leaves the convex faces bare. The defaults for wild cobbles and road slabs select the short growth automatically. Compacted mud retains its own finish.
- A single `wildCobbles` layer with living moss uses irregularly spaced stones. Relief, pigment and growth share their boundaries. On both cobble surfaces, high `weather.shade` and `weather.moisture` let short runners bridge the deeper gaps.
- Use `wear(x, z)` to mark established traffic. An explicit `weather.wear` takes precedence for growth. Cobble cover thins from 0.25 wear and disappears at 0.68. Shoots leave extra space for their tips along a worn edge. The [two worn strips](../examples/moss-scene.js) stay clear when wetness changes.
- `setWetness(0…1)` changes pigment and sheen across the baked moisture field. It keeps roots, litter and footing fixed. Call `update(camera, seconds)` before drawing after a camera or group change. The visible shoots and their shadows shrink into the filtered bed with distance.
- High quality on WebGPU adds a close view through the leaves. Medium keeps the filtered canopy and reduces shoot ranks. Low keeps the raised surface and colour. The WebGL 2 backend omits compute relief, close tracing and individual shoot glints. Use `living: { moss: false }` to select the classic bed, or `weather: null` to disable deposits.

The node types extend `GroundWeather` and `LivingGroundOptions`. `createSurfaceMaterial` can shade a supplied mesh using the same fields. It leaves geometry and scatter to the caller. Inspect `readField(ground.uniforms.gDeposit.value)` for the cover and rise, and `gWeather` for the local moisture. See the [capture protocol](NODES.md#living-moss).

### Planting hook

`transition(shape, options)` returns a layer mask. Negative signed distances indicate the overlay side. Options default to 0.18 m blend width, 0.16 m raggedness, 0.08 m spill, 0.014 m erosion and seed 74. Give `lip` in metres to raise the overlay bank, for example 0.035 for turf. The default is zero. `verge.distance(x,z)` includes the irregularities. `verge.cut(x,z)` returns the signed bank and erosion profile. `verge.sample(x,z,out)` writes distance, outward unit direction `nx,nz` (zero at a flat point) and overlay share `cover`. The external planting system can sample that edge, use `site.at(x,z)` to seat plants and supply distant colour with `setCover`.

```js
const edge = {}
site.setCover({
  near: 4, far: 12,
  colour(x, z, rgba) {
    verge.sample(x, z, edge)
    rgba[0] = 0.07
    rgba[1] = 0.14
    rgba[2] = 0.035
    rgba[3] = Math.max(0, 1 - Math.abs(edge.distance) / 0.22)
  }
})
```

### Presets

Spread a recipe into the constructor, for example `createSurfaces({ ...groundPresets.autumnTrack, size: [4, 6] })`. Reading a preset builds its terrain once. You can replace a preset by assigning another recipe of the same mesh kind. `Object.keys(groundPresets)` lists names without building terrain. Copy the nested weather object separately when overriding individual amounts.

The recipes use no external images. The garden verge uses the lawn blade renderer with a procedural base. The forest track leaves its central wheel channels free of blades. The keys include `campGround`, `abandonedSlabRoad`, `gardenPath` (ten years of growth), `rainyCobbles`, `autumnTrack`, `dryLake`, `lavaHeath`, `vineyardTrack` and the [field ways](SURFACES.md#field-ways).

## Contacts

An entry is a signed distance, `{ shape, reach }` with the reach in metres (0.16 by default), or the result of `bakeContacts`. `setContacts(list)` replaces the whole list and is meant for buildings that load after the ground.

`bakeContacts(renderer, objects, { size, centre, level, below, above, reach, texel })` looks at finished models from below and returns their softened footprint as `{ shade(x, z) }`. It projects world XZ into an axis-aligned rectangle and clips world Y between `level - below` and `level + above`. Instanced and batched meshes work. For a transformed ground, bake while the objects are in the ground's local frame, for example before moving the common parent. The baker has no ground transform. It reads the picture back once, so call it after loading. Await the result with `groundsjs/nodes`.

```js
ground.setContacts([pavilionShape, bakeContacts(renderer, [statue, steps], { size: [16, 16] })])
```

## ploughMaterial(material, options)

Plough land for large ground sheets, beyond the area that `createSurfaces` covers. It extends any `MeshStandardMaterial`, keeps the colour of the sheet between the ploughed strips and returns the same material. Calling it again on that material replaces its fields. Ridges and clods exist in colour and light only and fade with the distance before they could shimmer.

```js
const land = new MeshStandardMaterial({ color: 0x6f8136, roughness: 1 })
ploughMaterial(land, { bearing: 0.3, width: 17, ploughed: i => i % 3 === 0 })
```

| Option | Default | Meaning |
| --- | --- | --- |
| `bearing` | `0` | Direction across the furrows in radians, from x towards z |
| `width`, `centre` | `17`, `[0, 0]` | Width of a strip. Strip 0 begins at the centre |
| `ploughed` | all | `(index) => boolean` for strips -128 to 127 |
| `spacing`, `depth` | `0.32`, `0.09` | Distance and height of the ridges in metres |
| `balk` | `0.5` | Unploughed edge of each strip in metres |
| `near`, `far` | `0`, `260` | Distances from the centre between which the land is ploughed |
| `mask` | none | `(x, z) => 0..1`, read once over the square of `far`: ends the fields at a wood, a road or a village |
| `soil`, `amount` | dark loam, `1` | Linear colours of furrow and ridge, strength from 0 to 1. Larger amounts use full strength. |

## Splash

`splash([[x, z, reach], ...], { wind, reach })` returns a function for `damp`. Wind shifts and stretches the wet patch away from the fountain, and its border is uneven. Dress the rim itself with `createSurfaceMaterial({ upOnly: false, damp, drops })`.

## Planting

A plant library that thins its plants with distance can hand the ground a cover, so that a bed never turns into bare soil:

```js
const cover = {
  near: 6, far: 20,            // metres from the camera: plants start to thin, plants are gone
  colour(x, z, out) {          // linear RGB and the fraction of covered ground from 0 to 1
    out[0] = 0.10; out[1] = 0.16; out[2] = 0.05; out[3] = 0.9
  }
}
ground.setCover(cover)         // null removes it
```

The ground blends to that colour with `smoothstep(near, far, distance)`. The plants should keep the remaining share. `colour` is read once on a 6 cm grid. The cover lies on gravel, lawn and soil alike, wherever the last value is above zero.

## createPaving(options)

Setts, slabs and kerbs laid stone by stone as real geometry. Use it where the stones are seen up close or from the side: worn streets, courts, bent kerbs with a lowered crossing, channels and repairs. The surfaces `cobbles` and `slabs` stay the cheaper choice for even areas. `groundsjs/paving` loads it alone.

```js
import { createPaving, createPavingMaterial } from 'groundsjs'

const material = createPavingMaterial(), line = [[-10, 0], [0, 0], [10, 3]]
const street = createPaving({ line, band: [0, 5], bond: 'along', height: (x, z) => grounds.at(x, z), material })
const kerb = createPaving({ kind: 'kerb', line, band: [-0.3, 0], height: x => Math.abs(x) < 2 ? 0.03 : 0.12, material })
scene.add(street.group, kerb.group)
street.update(camera); kerb.update(camera) // before each frame
```

| Option | Default | Meaning |
| --- | --- | --- |
| `kind` | `'setts'` | `setts`, `smallSetts`, `slabs`, `kerb` or an object like the entries of `pavingKinds` |
| `line` | required | Points `[x, z]`. Bends are rounded |
| `band` | `[-1, 1]` | Covered offsets to the right of the line. Negative values lie on the left |
| `height` | `() => 0` | Finished ground. A stone takes its slope from four points, then its own small tilt and height error |
| `mask` | none | Keeps the stones whose centre returns `true`: buildings, covers, changes of surface |
| `cut` | `false` | Trims stones to the edge of the mask instead of keeping them whole, shortened and if need be split along their length |
| `look` | none | `(x, z, random)` returns `{ tone, tint, damp, wear, sink }` for a stone. `sink` in metres |
| `material` | own | A shared `createPavingMaterial({ roughness, bump })` samples grain and bumps in world XZ. Omit it to keep the pattern attached when moving or rotating the paving group |
| `chunk`, `near` | `9`, `16` | Edge of a chunk. Within `near` metres stones have 56 triangles, beyond it 12 |
| `seed`, `castShadow` | `1`, `false` | Variation and shadows |

Fields of the kind such as `course`, `length`, `gap`, `palette` or `bond` (`'across'` or `'along'` the line) can be passed directly. `variation` sets how much single stones differ in brightness, `0.14` by default. Old worn paving is more even, about `0.05`. `fill` from `0` to `1` tells how far sand or mortar fills the joints, `0` by default: open joints are dark, filled ones hardly show. Bring the ground mesh closer to `height` to match, about 10 to 15 mm below it for filled joints. Returns `group`, `material`, `stones`, `count`, `update(camera)` and `dispose()`.

Keep the ground mesh 20 to 30 mm below `height` and give it the colour of the joints. Without `cut`, stones at the edge of a mask keep their full size. Paving has no `surfaceAt`: use your ground height.

## buildPath(kind, points, options, terrain)

Roads, junctions, roundabouts, driveways, drains, plazas and garden paths, see [Paths](PATHS.md).

## Registry

`surfaceNames()`, `getSurface(name)` and `registerSurface(description)`.

Surface names are resolved at runtime. Bundles using `createSurfaces` include the built-in collection so a name can come from saved data. You can omit the preset builders by leaving `groundPresets` out of a bundled import.

## Shapes

`polygon(points)`, `corridor(points, width)`, `ellipse(x, z, a, b, turn)` and `union(...shapes)` return signed distances. `maskOf(shape, soft)` turns one into a layer mask.

## Quality

| Level | Gravel relief | Blades | Blades per m² | Stones |
| --- | --- | --- | --- | --- |
| `high` | 9 steps, self-shadow | 30 m | 2400 | yes |
| `medium` | normal map | 18 m | 1500 | yes |
| `low` | normal map | 9 m | 800 | no |

Density applies up close and falls with distance while the remaining blades widen. Beyond 4 m a blade is one triangle of the same area instead of three. Blades take the slope of the ground into their shading.

### Measuring the library on hardware

Run `npm run dev` and open `/examples/library.html?bench=gardenPath&frames=300`. Use any exact key from `groundPresets` and a positive integer frame count (default 300). The gallery stays idle. One unmeasured warm-up draw builds the high quality 12 m plot's shaders and populates the grass fields. The camera travels six metres at a fixed 1.7 m above the reference plane. The drawing buffer is 1280 × 720.

Keep the tab in the foreground. The page reports the renderer name exposed by the browser, mean frame interval including browser frame pacing, and the peak submitted triangle count. A browser may mask the adapter name. When available, WebGL timer queries measure the render including shadows. The page shows the mean GPU time and the number of valid samples. A fixed pool of up to 16 queries skips sampling if all are pending. Disjoint or timed-out results are discarded. The frame interval excludes the final query drain. Construction and first draw are outside both averages.
