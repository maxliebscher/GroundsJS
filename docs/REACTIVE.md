# Reactive ground

Use `createReactiveGround` for a moving piece of snow, mud, dry sand or wet sand. Use `createDeformation` for the same simulation without a mesh, for instance on a game server. Both are available from the package root and from `groundsjs/reactive`.

```js
import { createReactiveGround } from 'groundsjs/reactive'

const ground = createReactiveGround({ material: 'snow', depth: 0.46, size: 12 })
const sample = { normal: [0, 1, 0] }
scene.add(ground.group)
await renderer.compileAsync(scene, camera)

function plantBoot(x, z, side) {
  ground.stamp({ x, z, side, kind: 'foot', pressure: 0.97 })
  ground.surfaceAt(x, z, sample)
  return sample.height
}

function simulate(dt, player) {
  ground.move(player.x, player.z)
  ground.step(dt)
}

// Once before drawing. Pass camera here instead of calling move for a camera-centred window.
ground.update()
renderer.render(scene, camera)
// On removal
ground.dispose()
```

## Field lab

Open the [field lab](https://maxliebscher.github.io/GroundsJS/examples/reactive/) or run `npm run dev` in a checkout with dependencies installed and open `/examples/reactive/` locally.

The tour starts in motion. Choose a piece, use the left and right arrows or swipe on the bar to take over. Click the picture to push the load or pay out more rope. Drag to look around. Space or the last button pauses. The last three buttons switch to a closer view, change the light and pause or resume. Each piece keeps its tracks when you leave it. All four move by their own weight.

- A wagon with spruce logs rolls down a snowy lane. Front and rear wheels share two ruts, as wide as the iron tyres.
- An oak barrel rolls down a wet farm track. Its belly presses a curved trough, the hoops draw lines in it, every joint between two staves leaves a rib and a low roll of mud builds up ahead. One side is heavier, so it rocks as it rolls. Older ruts beside it hold puddles.
- A stone on a sledge is let down a dune. The drum of the windlass turns by exactly the rope it pays out.
- An old tractor axle rolls down a wet slope. Each lug leaves its own bar in the wet sand.

`examples/reactive/tracks.js` shows how to press a body of any shape into the ground: pose the body first, then stamp its profile in flat pieces. The load of each piece is the gap between the undisturbed bed and the body. `cask.js` holds the barrel and its motion without any page code.

The models come from [AlltagJS](https://github.com/maxliebscher/AlltagJS), [WeedsJS](https://github.com/maxliebscher/WeedsJS) and [GeoloJS](https://github.com/maxliebscher/GeoloJS) and some parts made for this page. They are packed ahead, so neither the page nor the library loads these modules. Run `node --max-old-space-size=3000 tools/bake-tracks.mjs` to rebuild the models and `python tools/track-maps.py` for the finishes. The second script needs NumPy, SciPy and Pillow.

### Repeatable views

Use `mode=cart|barrel|sledge|axle` or `ground=snow|mud|sand|wetSand` to select a shot. `light=evening`, `view=tracks`, `quality=high|medium|low` and `seed=815` control the initial view. Use `backend=webgl` for the classic renderer or `backend=webgpu` for the node path. By default the demo uses the node path where WebGPU is exposed and WebGL otherwise.

Use `clean` to hide the bar, `fresh` to omit the approach, and `still` to stop the live clock. With `?still&clean`, try:

```js
await lab.open('barrel')
lab.advance(2.5)
lab.view('tracks')
lab.light(true)
await lab.open('sand')
```

For a CPU-only framing check run `node --max-old-space-size=2500 tools/tracks-preview.mjs` and optionally append `portrait` or `close`. The PNGs under `output/tracks/` show the actual loads and a sampled near field. Light, textures, scenery and shadows are not reproduced.

## Choosing a surface

| Material | Default depth | Response |
| --- | --- | --- |
| `snow` | 0.46 m | Deep compression, fractured banks, blue occlusion and slow accumulation |
| `mud` | 0.155 m | Displaced shoulders, sticky footing and a reflective seepage film |
| `sand` | 0.124 m | Fast slope relaxation, wind transport and shallow shifting tracks |
| `wetSand` | 0.074 m | Cohesive sides, higher grip and a darker sheen |

`depth` limits compression relative to the local unmarked top. The `height(x, z)` callback sets that top before adding drifts and small ground variations. Use `relief: 0` for exact authored terrain. Keep the function pure, continuous and inexpensive. It is sampled on entry into either grid. `seed` defaults to 815. The default `centre` is `[0, 0]`.

Choose the width `size` in metres and the sampling density at construction. The default 12 m window uses 512 samples per side at `high`, 384 at `medium` and 256 at `low`. A custom `resolution` must be a multiple of 32 between 128 and 1024. Narrower cells resolve tread blocks better. All levels retain the same shading and simulation rules. Lower levels also draw fewer loose chunks. Choose a cell smaller than about a quarter of the narrowest contact.

The default `light: 'daylight'` uses the built-in sun and sky, including in an empty scene. `setSun(direction, direct?, ambient?)` points the sun along a world direction. Each colour can be a Three.js colour or a linear `[r, g, b]` multiplier, including values above one. With daylight, changing just the direction keeps the previous colours. Scene shadows still shade the bed.

For light from the scene, use `createReactiveGround({ light: 'scene' })`. Both renderers pick the first visible shadow-casting directional light in scene order, or the first visible directional light if none casts shadows. They add all ambient lights and up to eight other directional, hemisphere, point or spot lights as diffuse fill. Only the key sun produces glints. Scene shadow maps mask the key light together. The edge fade applies only to a lone directional shadow map. Camera layers apply. Environment maps and area lights do not count. Without a supported light the ground warns once and falls back to daylight. A visible light at zero intensity still counts, so it can go dark.

In scene mode `setSun(direction)` clears colour overrides and keeps the supplied direction. `setSun()` restores automatic direction and colours. An explicit ambient colour replaces the whole fill term. The shader estimates local occlusion from neighbouring heights.

You can move, rotate and uniformly scale the group. Use a positive scale on the group and its parents. `update(camera)` follows the camera in group coordinates, including a parented camera. Give `move`, stamps and support queries in those same [local coordinates](API.md#placement-and-precision). The mesh holds grid addresses for vertex displacement, so use `at` for support instead of a CPU raycast on its buffer geometry.

## Simulation

`move(x, z)` snaps to a whole cell. World samples have stable addresses in a circular buffer. Only entering strips change. A second grid supplies the distant terrain. The outer band smoothly reduces deformation and blends heights and normals into this grid. Keep active contacts near the centre, especially when using a chase camera.

On High with the default width, full deformation begins to taper about 4.15 m from the centre along either axis and reaches zero by 5.42 m. A filtered trace continues on the distant terrain and fades between about 13.4 and 17.2 m. This last trace supplies colour and lighting only. The CPU returns the solid support at the current detail level.

Returning over a path restores recent displacement, compaction and film from a fixed cache. The outer window spans three field widths and stores up to `2 * resolution` recently allocated blocks of 12 × 12 samples. Snowfall and wind age the stored cuts. Fast relaxation runs in the near field. A full cache reuses the oldest slots, and moving beyond the outer window retires their contents. An instantaneous move of at least one fine window width on either axis clears all history. For persistent trails over an entire world, save contacts in the host.

`step(seconds)` accumulates time in 1/60 s ticks and returns the number executed. It accepts 0 to 60 seconds per call and defaults to one tick. For deterministic replay, apply inputs in the same order on the same ticks. `stamp` is immediate. Send one event per planted foot and use a sweep for continuous motion. Repeated loading packs the floor. A spinning tyre moves tread even when its centre stands still.

`setWeather({ snowfall, wind })` changes the refill rates. Snowfall is deposited metres per second, wind is a transport strength from 0 to 1. Both default to zero. This changes accumulation only. Loose banks relax and saturated mud seeps into depressions even in calm air. Water is a shading film on the solid bed. It does not change the height where a boot rests.

`at(x, z)` returns the support height. `surfaceAt` also reports the undisturbed height, compaction, material name and contact fields below. The support normal is the exact upward triangle normal. Shading uses a smoothed normal plus filtered grain. Reuse an output record with an existing three-element `normal` to avoid allocations. The solver uses fixed typed arrays, including a sparse active list and scratch storage for the displaced rim. `stats.bytes` counts the field, cache and any upload staging arrays, excluding geometry, chips, grain texture and GPU allocations. The renderer transfers the fine height as a full 32-bit float alongside 16-bit displacement and 8-bit compaction and film. The CPU retains the original samples. During movement the renderer uploads changed strips and small rectangles around contacts. Large edits, a new renderer and context restoration use a full upload. `stats.active`, `stats.ticks`, `stats.stamps`, `stats.revision`, `time`, `cell`, `x` and `z` support inspection. `clear()` removes history and resets the clock. `dispose()` detaches the group and releases owned resources. It is safe to call twice. WebGL context loss releases obsolete renderer bindings while preserving the field. Once the renderer restores the context, draw again to upload the data.

## Connecting contacts

### Plain contact interface

The contact interface uses metres and seconds, with XZ coordinates on the ground and Y as height. A host with a different up vector projects its world frame to the chart and maps the answer back. A surface adapter needs just two methods.

- `surfaceAt(x, z, out)` writes into and returns `out`, or returns `null` for no ground. The sample contains `height`, `normal` as three numbers, `material`, `hard`, `wet`, `cover`, `waterDepth`, `sinkDepth`, `resistance`, `slide` and `grip`. The two depths are positive metres. Map only `waterDepth` to a contact's `depth`. Wetness, cover, resistance, downhill slide tendency and grip are unitless from 0 to 1.
- `stamp(mark)` applies a contact synchronously. It returns true if the bed changed. Query again to get the new solid support. Both sides borrow records only for the duration of a call.

| Mark | Meaning |
| --- | --- |
| `x, z` | Required contact centre in the chart |
| `kind` | `foot` (default), `tyre`, `body` or `sledge` |
| `dx, dz` | Nonzero forward direction, default (0, −1) |
| `fromX, fromZ` | Optional previous centre to sweep from, default to the current centre |
| `width, length` | Optional full dimensions, in metres |
| `pressure, impact` | Load and impact in 0…1, default 1 and 0 |
| `side, drag` | Left −1 or right +1. Set `drag` for a broad leg scuff |
| `travel, slip` | Signed rolling distance for tread phase, absolute sliding distance for this contact, both in metres |

The surface owns the shape and attached material. A host can supply contact events, transferred coatings, ejecta and sound. Set `submerged` on a contact to suppress a duplicate mark or splash.

The static `createSurfaces` query has a different `depth` field for joint relief. Never use that value as a water level. The static `snow` layer works in masks and on existing meshes. Use a reactive surface when an actor needs to sink.

## Validation

The simulation never reads back from the GPU. The optional checks in `examples/reactive/measure.js` use a separate orthographic float target to compare rasterized triangle heights to `at` at the interpolated XZ coordinates. Attached fragments are decorative and excluded. The timing check pairs frames with the ground enabled and disabled using WebGL2 disjoint timer queries. It skips unavailable samples. Both diagnostics run only when requested.
