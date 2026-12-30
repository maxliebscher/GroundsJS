# Surfaces

Every surface is one module in `src/surfaces/`. The same fields describe all of them, so a scene, a step sound or an editor never needs a special case.

| Name | Surface | Step kind | Notes |
| --- | --- | --- | --- |
| `gravel` | Crushed stone in sand | gravel | Scoured runs uncover crushed chips. Wear and compaction expose the finer matrix. Loose stones recede from 5 to 7 m |
| `cartTrack` | Gravel worked by wheels | mud | Same crushed bed. `getSurface('cartTrack').profile(points)` supplies the ruts and crown |
| `lawn` | Mown grass | grass | Blades as geometry |
| `bed` | Raked soil | soil | Interrupted rake ridges, clods, angular screenings and dry fibres |
| `slabs` | Sawn limestone, 90 × 60 cm | stone | |
| `cobbles` | Granite setts about 13 × 10 cm | stone | Drifting courses, irregular cuts, occasional double replacements and granular sand joints |
| `planks` | Boards 14.5 cm wide along X | wood | Open joints, paired nails, splits along the fibres and dark end grain |
| `floorboards` | Indoor strip floor along X, 10 cm × 1.8 m | wood | Tight joints and a wax finish. Grain turns around knots. Worn lanes turn grey and matt |
| `parquet` | Oak herringbone, 9 × 54 cm | wood | Vessels and growth rings turn with each stave. Turn by 45° for the view along a room |
| `treadPlate` | Rolled steel, plates of 120 × 90 cm | metal | |
| `asphalt` | Poured floor asphalt | asphalt | Joints every 3 m with a worn tar lip, trowel marks and two grades of aggregate |
| `rammedEarth` | Trodden earth | earth | Thin cracked plates and embedded grit on a compacted path. About 1.5 cm of mesh relief |
| `sand` | Sand with wind ripples | sand | Two crossing wave trains with a steeper lee, dark grains and quartz. About 3 cm of mesh relief |
| `snow` | Wind crust, soft drifts and a compressed path | snow | Set `wear: 0` for [fresh snow](SNOW-SURFACE.md). Use [material state](API.md#createsurfacematerialoptions) for an already displaced mesh |
| `tilth` | Dug garden or field soil | soil | Clods in the relief and as geometry, moves the mesh by about 3 cm |

Dimensions are design values. Only gravel, cart track and lawn require loaded images.

## Baked finishes

Use the following names with the same registry. Most layers sample the requested rectangle into a mipmapped colour and depth texture during construction. Aggregate has analytic joints and a separate gravel map. Asphalt uses the local layer coordinates for the saw cut and worn stripe. The shader estimates slopes from neighbouring depths at close range. Larger undulations affect the actual mesh and footing. See [weather and transitions](API.md#weather-and-transitions) for adding deposits.

The roundel in `romanMosaic`, road markings, junctions, the broken gutter and the strip in `ruttedIce` have fixed positions in the layer. Adjacent patches can sample different parts of the same design with `centre`. To place the whole mosaic at (20, 20), keep `centre: [0, 0]` and use `ground.group.position.set(20, 0, 20)`.

| Key | Description and scale |
| --- | --- |
| `wildCobbles` | Warped 126 mm courses with variable widths, split faces and depressed seams |
| `aggregate` | Half-metre panels with elliptical grains about 5 to 20 mm across |
| `oldConcrete` | Stained concrete with wandering fractures |
| `roadSlabs` | Settled, tilted 1.24 × 1.65 m panels |
| `pavers`, `clinker` | Keyed 200 × 105 mm blocks and 215 × 103 mm fired bricks |
| `polygonSlabs` | Irregular flags around 30 cm across |
| `terrazzo`, `largeTerrazzo` | Fine angular chips on 6 mm centres with brass dividers or large veined marble on 115 mm centres |
| `roadAsphalt` | Fractured pavement, local rectangular repair and interrupted worn stripe parallel to Z |
| `ballast`, `pebbles` | Angular ballast on 45 mm centres or flattened river stones of varying size, with smaller pieces packed into the gaps |
| `desert`, `volcanic` | Red stone pavement and dark volcanic gravel |
| `forestFloor`, `forestTrack` | Exposed root forks, moss cushions and curved fallen needles, or twin ruts at 1.38 m gauge with grassy shoulders |
| `ploughed`, `sown` | Furrows at 340 mm and 160 mm spacing along Z. Turned earth has partly buried 10–250 mm clods |
| `crackedClay` | Detached plates, ochre cut faces, deposits at the last wet edge and three scales of cracks |
| `romanMosaic` | A 3.64 m roundel of 21 mm stones. A star, eight leaves and a woven band end in a broken diamond border |
| `slush`, `ruttedIce` | Dirty thaw patches and a polished ice strip about 780 mm wide with fractured snow banks |

The default limit is 1120 texels per axis, about 11 mm on a 12 m sheet. Forest litter uses up to 800, forest tracks 970, river pebbles 1152 and large marble 1536. Clay stores signed and unsigned edge distances, crack width and plate tone. The marble stores edge coverage in alpha and the asphalt stores signed fracture distances in red and green. Use small rectangles for fine terrazzo and narrow joints. Bakes are unique to each layer. The largest river pebble bake uses about 6.75 MiB including mipmaps. Pebble layers share a bounded CPU cache of stone positions and sizes, created on first use. Use the same angle and scale across adjacent pieces to keep the procedural pattern aligned. Filtered boundaries may still show a seam.

A separate 512 × 512 grain map stores pigment, two signed slopes and roughness. The shader combines a 200 mm repeat with a rotated 355 mm repeat and a third scale of about 1.56 m. The third scale retains visible grain at eye height as the finer scales filter down. All three use filtered mipmaps. This preserves fine grain when a large plot loses detail in its depth map. It cannot recover an individual fracture or chip smaller than the coarse texel. Loose sand projects the grain at 3.35 times the normal frequency. On a blend, the revealed fraction of sand determines how much of this fine grain remains visible. Wood reduces the mineral grain to let the long fibres show. The washed gravel map uses the same packing with height in the last channel. Its 400 mm repeat is distorted by the slower stain field.

## Wear and drainage

Used alone with a size, `forestFloor`, `cobbles`, `romanMosaic`, `crackedClay` and `snow` include a worn route, shade and drainage. Wear and loose material affect height, colour and how quickly the surface gets wet. The route follows the layer's rotation and scale. Blended layers use the fields you supply.

Set `wear` and `looseness` to numbers or functions of `(x, z)` to replace the defaults. Use group coordinates for a patch and world coordinates for a standalone material. The fields can also use `weather.wear`, `weather.shade` and `weather.drainage`. With a wear function, `setWear(0.5)` restores its original strength. The setter leaves the support mesh in place.

On a single `forestFloor`, omit `weather` for root forks, moss banks, fallen needles and a [loose bed](API.md#createlitteroptions) of leaves, twigs and small stones. Old leaves gather in hollows beneath the fresh ones. Use `litter: { bakedOnly: true }` to keep the litter on the surface without loose meshes, or `litter: false` to keep only the weather scatter. Set `outcrops: []` to omit the roots, supply your own outcrops or use `weather: null` for bare soil. A weather object replaces the forest preset. Root detail shares the soil texture, up to 1280 samples per axis. Use a smaller patch for close bark.

Root forks and separate clay flakes stop at 64 m on either layer axis. Clay also omits loose flakes above 1,296 m² in layer coordinates. Cracks remain visible. Ground queries include roots and moss. Loose fragments are decorative.

## Material refinements

`createSurfaces` and `createSurfaceMaterial` enable all three switches by default on medium and high. Low skips them. Set `living: false` to disable all three. An object changes only the switches you name.

```js
const ground = createSurfaces({
  layers: ['sand'],
  living: { cavities: false } // Keep wetness and reveal.
})
ground.setWetness(0.35) // Damp grains
ground.setWetness(1)    // A continuous film
ground.setWetness(0.55) // Receding edges
```

| Switch | Effect |
| --- | --- |
| `cavities` | A low sun reaches less of an open joint. Align `setSun` with one directional light. Extra direct lights and traced relief shadows disable this adjustment. |
| `wetness` | Pores darken first while grain stays rough. A film then adds shine. Drying reverses the sequence and leaves a damp rim. Increasing wetness or calling `setWetness(0)` clears the rim. Local moisture still applies. |
| `reveal` | Upper layers fill low spots before covering raised edges. The surface and depth pages use the same height and edge rule. |

The switches affect shading. `surfaceAt` uses the support mesh and the layer masks. `createGround` has its own shading.

The pore and film approximation draws on Henrik Wann Jensen, Justin Legakis and Julie Dorsey, *Rendering of Wet Materials*, and G. Pan, Y. Cui, J. Yang and B. Wang, *A Micro-Ellipsoid Model for Wet Porous Materials Rendering*.

## Field ways

Use `createSurfaces(groundPresets.tractorTrack)` or spread a preset to change its size or quality. These are complete landscapes with their own height fields, independent of the single-material registry. Keep the supplied cell size for close views. Run `npm run dev` and open [the library](../examples/library.html?preset=tractorTrack) with `?preset=` and the key below. Each comparison shows eye height, knee height and a plan view, first in low sun and then under cloud.

| Preset | Construction and scale |
| --- | --- |
| [`tractorTrack`](media/tractor-track.webp) | Wet clay, 1.55 m gauge, mirrored 490 mm tyres, broken 40–58 mm cuts and a narrow car pass. Use `tread: 'tractor'` or `'car'` on a `createGrounds` path to cut the same profiles on your own line. Later passes press earlier ones flat. |
| [`rutPools`](media/rut-pools.webp) | Scoured wheel beds and shallow hollows. Water stays horizontal through the exposed bars, with a damp fringe and suspended silt. Give the scene a sky environment for reflections. |
| [`fieldRoad`](media/field-road.webp) | Wheels carry silt onto matte grey-beige concrete. Between the lanes, patches of sand and small stones interrupt the cement skin around hairline cracks and dried puddle rims. A broken corner exposes coarse gravel and an undercut lip above grass and soil at the joint. The slab stands 4–8 cm above the eroded bank. Walk toward −Z past Z ≈ 0.63 m to follow the dirt lanes. |
| [`leafMud`](media/leaf-mud.webp) | Three 30 cm boot prints pass a shallow pool. A heel presses a leaf into the mud. Use `tread: 'boot'` on a walking line for tread bars, a raised rim and a short toe slide. Set `weather.leafPressure` to a number or a function of X and Z, from 0 for loose leaves to 1 for glossy leaves partly pressed into silt. |
| [`meadowTrack`](media/meadow-track.webp) | Dry, stony wheel beds 1.53 m apart sit 5–9 cm below torn grass shoulders. Tufts and low herbs grow on the centre strip and verges. Set `imprints.stubble` to a number from 0 to 1 or a function of X and Z to scatter broken straw across the beds. |
| [`fieldPanels`](media/field-panels.webp) | Large concrete pours with offset diagonal joints. Fractured corners settle in the mesh. Dark earth and moss collect along the cuts, with pale lichen colonies on patches of exposed aggregate. |

## Fields

| Field | Meaning |
| --- | --- |
| `name`, `title`, `family` | Camel case key, label and group |
| `step` | `kind` is the real surface. `material` is the closest contact material and `hard` indicates whether prints can form |
| `depth(x, z)` | Fine relief in metres, zero at the top and negative in joints. Analytic shaders use the same function. Baked finishes store filtered samples |
| `swell(x, z)` | Optional slow relief that moves the mesh and the footing |
| `relief` | Largest depth in metres |
| `glsl` | Must define `void <name>Surface(vec2 p, inout Surface s)` |
| `pars`, `chunks`, `needs` | Extra GLSL, shared GLSL and other surfaces whose GLSL is required |
| `maps` | Loaded maps that must be present |
| `stones`, `blades` | Asks for loose stones or grass blades |
| `clods` | Loose lumps as geometry: `cell`, `share` of the cells that hold one and `radius` from and to |
| `world` | The layer cannot be turned or scaled |
| `shader` | Reuses the GLSL of another surface |

The shader fills `colour` (linear), `slope`, `rough`, `metal`, `ao`, `lit`, `depth` and `pores`. Blending, wetness, puddle film and contact shade follow for all surfaces together. Dust and plant cover are added before the wetness. `pores` says how strongly water darkens the material. Use `gTex(p * s, s)` for noise, `gSeam(distance, halfWidth)` for joints and `reliefGLSL(name, shape)` to turn a depth function into parallax, slopes and small shadows.

Import `reliefGLSL` from either entry. After defining `float inlayDepth(vec2 p)`, append `reliefGLSL('inlay', { relief: .008, feature: .08, mean: .002 })` to your shader helpers. Call `inlayRelief(p, s)` in the surface function. The three values are the maximum depth, typical feature width and mean depth in metres. The depth function returns negative values for recesses.

## Add your own

```js
import { registerSurface } from 'groundsjs'

registerSurface({
  name: 'clay', title: 'Clay court', family: 'loose',
  step: { kind: 'earth', material: 'earth', hard: false },
  depth: () => 0,
  glsl: `void claySurface(vec2 p, inout Surface s){
    s.colour = vec3(.42,.16,.08)*(.85 + .3*gTex(p*.4, .4).r); s.rough = 1.; s.pores = .9; }`
})
```

## Cost

These reference times predate the material refinements. `lab.tempo()` measured the extra GPU time for the ground at 2560 × 1440 on an RTX 3080 Laptop. Values are median milliseconds over 24 frames, with the 90th percentile in brackets. Other applications shared the GPU.

| Surface | high near | high eye level | medium eye level | low eye level |
| --- | --- | --- | --- | --- |
| Gravel | 1.68 (3.31) | 1.15 (1.60) | 0.90 (0.91) | 0.79 (0.80) |
| Wheel tracks | 1.43 (1.45) | 1.20 (1.20) | 2.30 (3.42) | 1.41 (2.62) |
| Lawn | 1.07 (1.67) | 1.49 (2.10) | 0.84 (1.40) | 0.46 (0.86) |
| Flower bed soil | 0.27 (0.27) | 0.24 (0.25) | 0.24 (0.24) | 0.53 (1.04) |
| Stone slabs | 0.98 (1.91) | 0.85 (1.00) | 0.45 (0.80) | 1.06 (1.09) |
| Cobblestones | 1.16 (2.10) | 0.73 (0.73) | 1.09 (1.10) | 1.01 (1.18) |
| Planks | 1.81 (1.82) | 1.67 (1.69) | 1.59 (1.63) | 1.67 (2.14) |
| Parquet | 1.59 (1.86) | 1.02 (1.56) | 1.30 (1.55) | 1.01 (1.04) |
| Tread plate | 1.29 (1.31) | 1.13 (1.14) | 1.14 (1.58) | 1.13 (1.25) |
| Poured asphalt | 1.01 (1.01) | 0.97 (0.98) | 0.31 (0.32) | 0.31 (0.32) |
| Rammed earth | 0.39 (0.62) | 0.34 (0.35) | 0.35 (0.86) | 0.34 (0.35) |
| Sand | 0.56 (0.87) | 0.47 (0.47) | 0.34 (0.34) | 0.32 (0.33) |
| Blend: courtyard, three layers | 1.50 (2.58) | 2.41 (2.54) | 0.63 (0.63) | 0.57 (0.88) |
| Blend: beach walk | 0.75 (1.05) | 0.92 (1.35) | 0.50 (0.50) | 0.45 (0.71) |
| Blend: terrace | 1.07 (1.07) | 0.97 (0.98) | 0.39 (0.64) | 0.77 (0.78) |

Several rows are no faster on the lower levels. The clock of the graphics chip was not fixed, so these runs cannot rank the levels against each other.

Measured later in one separate run at eye level on the high level (20 frames, same graphics chip, other work running): park path 3.72 (4.03), the same view in version 0.2.0 3.76 (4.04), old lawn 4.33 (4.58), planting from afar 4.21 (4.79), hall with lanes and dust 1.38 (1.63), fountain rim 1.45 (1.70), floorboards 1.21 (1.46). Compare these values with each other, not with the table.

`lab.parity(name)` compares `depth()` in JavaScript with the shader at 16,384 points. The analytic checks cover raked soil, slabs, cobbles, planks, floorboards, tread plate, sand, tilth and puddle ice. The CPU and GPU comparison limit is 0.1 mm.
