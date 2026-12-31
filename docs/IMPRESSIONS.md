# Ground impressions

All coordinates are in metres with Y up. Paths and places use world XZ. The continuous field is independent of the renderer.

```js
import { createGrounds, createSurfaces } from '../src/index.js'

const grounds = createGrounds({
  height: (x, z) => .025*x - .14*Math.max(0, 1-x*x-z*z),
  paths: [
    { points: [[-5,0],[5,0]], width: 4, gauge: 1.2, rutWidth: .08 },
    { points: [[0,-5],[0,5]], width: 3, gauge: 1.4, rutWidth: .1,
      wheels: 4, wander: .04, slip: .01, order: 2 }
  ],
  walks: [{ points: [[-4,-2],[2,1],[4,2]], stride: .65 }],
  standing: [{ position: [1,2], radius: .38, fade: .26 }]
})

const ground = createSurfaces({
  grounds, layers: ['rammedEarth'], size: [8,8], cell: .03,
  imprints: { puddles: { fill: .8 } }
})
scene.add(ground.group)
const hit = {}
if (ground.grid.query(1,2,hit)) {
  console.log(hit.y, hit.nx, hit.ny, hit.nz)
}
```

Use a WebGL2 renderer and supply a scene environment for water reflections. Call `ground.update(camera)` before rendering and `ground.dispose()` at teardown. The [comparison page](../examples/imprints.html) provides ten variations of each group at 1.7, 8 and 25 m. A selection change rebuilds the example. The example uses a 35° sun. Odd crossing variations run through meadow, even ones cross bare soil. The footprint selector increases the cut from firm soil to mud.

## Wheels and walking lines

A path without new wheel options retains the original profile. At intersections the strongest negative relief and largest wetness survive. Displaced soil from later passes may cover the earlier depression. `order` is ascending, default 0, with input order breaking ties. The reported route index is still the nearest route in the original array.

- `width` controls the lane. `gauge` measures between wheel centres, or between the centres of the two pairs. Keep gauge below lane width. `rutWidth` controls each tyre independently. Try 0.06–0.12 for narrow wheels. Set `rutDepth` in metres (default 0.078, zero disables the pass). Strength, soil moisture and infill modify this nominal cut. `passes: [0, .07]` makes a second pass 7 cm along the lateral axis (tangent Z, −tangent X). Offsets are absolute from the path, in array order. The default is [0]. Either option activates explicit wheels. Quadratic bends connect the straight runs through intermediate waypoints. Width varies slightly along each run. Wander or slip also allows partial infill.
- `wheels` is 2 or 4. In a pair the centres are 1.48 tyre widths apart. `wander` and `slip` are maximum slow and rapid lateral excursions, initially zero. The explicit wheel profile defaults to 0.16 m if activated without a width. Allow space within the lane for the full assembly.
- Pass `soilMoisture: (x,z) => fraction` to `createGrounds` to vary explicit tyre cuts and shoulders in world space. Values are clamped to 0–1. Very dry ground can carry the vehicle without marking and saturated ground accepts a wider cut. Omit the callback for the original load profile. Paired tyres broaden less than single tyres to preserve the central ridge. The sampler, exported height and detail texture use the same function. The callback must be deterministic.
- A walking line needs two or more distinct `points`. Step spacing along the line is `stride` (0.70), transverse separation is `spacing` (0.18), and `phase` (0) sets the first step along the route. Defaults for `length`, `width`, `depth`, `wander` and `strength` are 0.29, 0.10, 0.019, 0.04 and 1. The default step varies between 0.65 and 0.75 m. Alternate soles turn out by about 5–10°. A stepped heel and ball press deeper than the shank. Choose `depth: .01` for firm soil or `depth: .026` for a wider transition into mud. Use `footAngle` in radians for a fixed mirrored toe angle. Set `wetDepth` for the depth at full saturation. It defaults to `depth`. The two depths interpolate using soil moisture at the step centre. Soles overlap by maximum pressure. Repeated passes build a bounded compaction field. Direction is the weighted mean heading, normalised when nonzero.
- Each standing place supplies `position`, positive `radius`, and optional `fade` outside the radius (default 60% of the radius). The centre height after tracks and walking is the target. Intersecting discs share their mean target. Bakes pad each disc by a cell diagonal to keep interpolated support level. Use a fine grid where neighbouring pads have different elevations. Surface decorations remain separate from footing.


- A path with `tread: 'tractor'` defaults to 490 mm wide and 58 mm deep. A `'car'` tread defaults to 190 mm and 17 mm. These activate explicit wheels. Override `rutDepth` or `rutWidth` for another tyre. The sample's `lug` reports retained pressure, from 0 to 1. Use 12–18 mm cells to resolve the large bars. The wheel texture retains finer grooves.

## Grids and filtering

`grounds.bake({ size, centre, resolution, samples, puddles })` defaults to [10,10] metres at [0,0], [257,257] vertices and no water. Both endpoints are included. Each axis uses 1–8 subcell samples. The default derives from the narrowest specified tyre and grid pitch. Set `samples: 1` for direct vertex sampling. For explicit wheels, subcell filtering averages the underlying bed and keeps the deepest resolved cut and peak wetness in the cut. Even sample counts also check the vertex centre. This can broaden a tyre on a coarse grid. For a close view use cells smaller than half the tyre width.

`createSurfaces` accepts `imprints: true` or `imprints: {samples, puddles, meadow, overview}`. Its `grid` includes final layer relief and deposits. Resolution is one plus the ceiling of size divided by cell. It keeps the same terrain triangles at every distance so water and contacts cannot separate. A mipmapped texture filters normals, pressure and wetness by pixel footprint. Choose cell and extent to control geometry cost. Rebuild to change static inputs. Without imprints there is no extra grid. A single imprinted rammed earth layer adds a static batch of embedded clods, stones and sparse tufts. Set `meadow: true` with explicit wheel beds for a grass surface and taller grass between tracks. The comparison page uses the basin level callback to admit water in the wettest wheel hollows.

- `grid.query(x,z,out)` writes height `y` and the upward geometric face normal `nx,ny,nz` into a reusable object. Outside the grid it returns null. It uses the low-X low-Z to high-X high-Z diagonal. Smoothed shading normals can differ.
- `grid.filtered(distance,pixelsPerRadian=720)` selects a precomputed level with filtered heights, wetness and wheel mask. Its query differentiates the filtered height. Use the original grid for contact. The returned arrays are shared. Do not edit them.
- `puddles:true` fills enclosed basins to their lowest open outlet. A priority flood uses the triangle edges and treats the outer boundary as open. An object accepts `fill` (0–1 fraction of depth, default 1), `minDepth` (0.003), `shoreline` (0.025 vertical wet band), and `level(x,z,bottom,spill)`. The callback receives the lowest vertex position and absolute bed and spill heights and may return an absolute Y instead of the fractional fill. Set `rutBias` from 0 to 1 to increase partial fills by a fraction of the remaining headroom proportional to the basin’s peak rut coverage. The default is zero. An explicit level takes precedence. The spill height caps the result. Dry vertices have NaN water level. `waterTriangles()` emits horizontal XYZ triangles clipped against the same bed. Water reflects the environment, without a second live view of local objects.

For muddy water, set `imprints: { puddles: { turbidity: .82 } }`. The 0–1 fraction colours the suspended clay and reduces transmission with depth. Zero keeps the original water finish. The setting does not affect drainage, level or clipping. The [rut pools preset](SURFACES.md#field-ways) uses the same wheel passes as the wet clay over a more deeply scoured base.

### Drawing detail

Most imprinted surfaces blend three independently offset samples of soil noise on a triangular lattice. Camp soil instead combines two rotated scales with constant weights to avoid a visible hexagonal contrast pattern. On steep banks the mineral grain blends into side projections. The near shoe relief uses sparse 420 mm square pages with 3.5 mm spacing and a four-texel guard. Pages hold the slope and height of the pressed heel, instep, toe, rim and displaced crumbs. They are allocated only where a print falls. At most 4,096 pages fit into the 8192-square atlas. Each occupied slot costs 64 KiB before mipmaps. Large sets beyond the cap keep the coarse field. Explicit wheels share the CPU profile and add a filtered bed texture at nominal 6 mm spacing (12 mm on camp ground), limited to 1280 samples per axis. In soft soil lateral slip broadens the rut wall and pushes the rim outward. The mesh remains the authority for contacts, exports and water. These finer shading fields do not change the height returned by a query.

Water opacity and colour follow the clearance to the clipped bed. The water plane stays level. Tiny disturbances in the reflection normal use the existing noise texture and fade below pixel resolution. The environment supplies the Fresnel reflection. The bottom shows through the shallow margin, with an inward fade over 1.3 mm of clearance that widens with the projected depth change to at most 4.5 mm. Terrain vertices carry shore moisture into the material to darken the bank. The floating fragments form a single mesh. A short wet fringe spreads into nearby bank samples subject to the vertical shoreline limit. The fringe extends up to 30 cm on gentle banks and leaves water levels unchanged. A coarse grid limits bank detail. The basin examples use a 0.092 m vertical allowance.

## Camp ground

Use `createSurfaces({ ...groundPresets.campGround, size: [10,10] })` or spread `campGround({seed: 27, burns: [{position:[0,0],radius:.7}]})` instead. The factory accepts the height field options. Override `walks` for specific approaches, or pass an empty array to suppress them. The seed varies foot traffic, ash, char, grit, surviving turf and the distribution of straw and wood chips. No input images are needed. The first burn anchors the clearing. The default paths run towards other burn sites or out to the margins. The same corridors guide grass loss and damp soil. One static mesh carries tufts, charcoal, stones and straw across the sheet. Detail density decreases on larger sheets. The comparison page uses 224 cells across the 38 m camp at 25 m and 310 across the smaller views. The build counter includes the first camera update and stops before shader compilation and drawing.

### Combined traffic and layer masks

The [busy ground example](../examples/busy-ground.html) shows the crossing, walking route, fire and verge at 1.7 and 25 m. After rain uses a darker reflective bed with water in enclosed off-track depressions as well as ruts. Six lines of alternating steps use nominal depths of 5–25 mm according to local soil moisture. The close camera covers a 4.5 × 2.9 m sheet at 35° vertical field of view. The 25 m view uses a 36 × 22.2 m sheet at 38°, with 181 × 112 vertices. Both use a 35° sun. Each view clips its own drainage boundary, so individual pools may change between views. The close example uses nominal 79 and 80 mm cuts, with widths of 106 and 180 mm. For the close After rain setting, wheel-centred basins fill to 43.2% of their spill depth so both banks remain exposed. The wide view and its Node export use 200 mm cells to resolve more of each shoreline. For the close settings in Node, use `busyGround(4, 1, false)` with the same centre, grid and imprint options as the close example. These differences are choices in the example. The library overview switch alone leaves contact heights unchanged.

For fixed high cameras choose `imprints: { overview: true }`. This skips the sole normal atlas, caps the wheel texture at 432 samples per axis and omits the individual grass blades, loose stones and straw from camp scatter. Hearth fragments and baked grass remain. This is a build option, not an automatic switch. Rebuild without it before moving close. At the same grid settings the contact surface, masks and water levels remain identical. See [the shared inputs](../examples/busy-ground.js) for the routes and four moisture settings.

```js
import { campGround, createSurfaces } from '../src/index.js'

const camp = campGround({
  burns: [{position: [0,0], radius: .6}],
  masks: { straw: .4, chips: (x,z) => Math.max(0, 1-Math.hypot(x,z)/3) }
})
const imprints = { samples: 2, puddles: { fill: .3, rutBias: .7 } }
const grid = camp.bake({ size: [8,8], resolution: [257,257], ...imprints })
const view = createSurfaces({ ...camp, size: [8,8], cell: 8/256, imprints })
```

Charcoal stays in the burn area. Chips cluster in pockets up to 1.08 m beyond each hearth radius. The wood splinters range from roughly 12 to 96 mm in length and their lower edges follow the mesh into the soil. Without burns the chip layer is empty. Smaller grass tufts extend into partly worn banks.

Each mask multiplies a procedural layer by a number or a deterministic world XZ field, clamped to 0–1 (default 1). Pass `masks: {}` to retain all five maps in the browser. Omitting masks saves five float arrays. The Node method `camp.bake` always returns them in `grid.maps` and includes surface relief. Use `camp.grounds.bake` only for the underlying field without the camp swell. Match size, centre, sample count, vertex counts and basin settings when comparing a bake with a rendered grid.

Export the Damp wide view with `node tools/export-ground.mjs examples/export-busy.mjs /tmp/busy`. A camp module exports the surface as its default and optional grid settings as a named `grid` object. These settings override the surface imprint options.

## Offline files

From the repository root run

```sh
node tools/export-ground.mjs examples/export-options.mjs output 401 401
blender --python examples/import-ground.py -- output
```

The input module exports a default object with height field options and an optional `bake` object. Column and row arguments override its resolution. A single number requests a square. To include surface relief, import `writeGround` from `tools/export-ground.mjs` and call `await writeGround(ground.grid, directory)` on an imprinted surface. This writes terrain fields, excluding material-only detail and scatter meshes.

`ground.json` lists files and grid spacing. Each map is little-endian float32 in row-major order. Index `j*columns+i` corresponds to `(x0+i*dx,z0+j*dz)`. The first row is minimum Z. Blender uses (X,−Z,Y). The importer creates point attributes for the maps and a second mesh for water.

| Map | Values |
| --- | --- |
| height, puddleLevel | Absolute Y in metres, with NaN for dry water samples |
| wetness, shore | Moisture and wet bank coverage, 0–1 |
| rut, ridge, shoulder | Wheel depression, centre and verge masks, 0–1 |
| area, mask | Area and travel coverage, 0–1 |
| footprint, density | Sole pressure and accumulated walking coverage, 0–1 |
| directionX, directionZ | Unit walking direction or zero where undefined |
| burn, ash, mud | Camp scorch, ash and trampled mud weights, 0–1 |
| straw, chips | Camp scatter density weights, 0–1, before individual pieces are placed |
| water.f32 | Consecutive groups of three XYZ vertices in metres, empty when dry |
