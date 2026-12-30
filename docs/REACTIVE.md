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

In a checkout, run `npm install` and `npm run dev`. Open [the field lab](https://maxliebscher.github.io/GroundsJS/examples/reactive/). WebGL 2 is required. Start on snow with a short approach path, or reset to clear it. A marked mannequin is included, with cyan on its left and yellow on its right. The example can also run from a static server rooted at the parent of the checkouts.

| Action | Keyboard or mouse | Standard gamepad |
| --- | --- | --- |
| Move and steer | W, A, S, D or arrows | Left stick |
| Run | Shift | Right bumper |
| Jump or brake | Space | A |
| Crouch or stand | C | X |
| Lie down or stand | X | B |
| Drive or exit | V | Y |
| Slide down sand or stand | F | D-pad down |
| Choose surface | 1–4 | Left bumper cycles |
| Switch day and evening | L | D-pad up |
| Reset position and tracks | R | Back |
| Pause or resume | P | Start |
| Look around | Drag | Right stick |
| Zoom and recenter | Wheel and double-click | |
| Controls and sound | H and M | |

Hold the brake and accelerate to spin the rear wheels. The triggers also drive forward and reverse. Sound starts muted. Controls include detail, camera angle, a view of the field channels and optional refill. Fresh snow adds 5 mm/s to a depression. Wind moves loose snow or dry sand. This demonstrates deposition on the ground only.

### Optional host inputs

The field lab works on its own. A host may map `ground-contacts` to an ES module providing `createGroundContacts`, `createGroundEffects` and `footSound`. This enables coating transfer, particles, rolling contact events and sound.

Map `ground-rig` to a Y-up GLB in metres to replace the mannequin. The rig uses these clips.

- `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`
- `Jump_Start`, `Jump_Loop`, `Jump_Land`
- `Crouch_Idle_Loop`, `Crouch_Fwd_Loop`, `Crawl_Idle_Loop`, `Crawl_Fwd_Loop`
- `Driving_Loop`, `Slide_Loop`

The approaching boot moves slightly closer to the centreline on packed snow. A planted sole keeps its horizontal position. Its centre rests on the matching bed triangle. The solver tilts it across the heel, toe and sides, adjusts step length with speed and slope, lowers the pelvis to keep the knee in reach and solves the two leg segments after sampling the animation. Small grooves can run under the edges of a rigid shoe. Crawling hands and knees leave additional marks. The sliding wrist follows the surface.

### Repeatable views

Use URL parameters to start in a particular state. For example, [slide in evening light](https://maxliebscher.github.io/GroundsJS/examples/reactive/?ground=sand&mode=slide&light=evening) or [drive in snow](https://maxliebscher.github.io/GroundsJS/examples/reactive/?mode=drive).

- `ground=snow|mud|sand|wetSand`, `quality=high|medium|low`, `seed=815`
- `mode=stand|crouch|prone|drive|slide`, `light=evening`, `refill=off|wind|snow`
- `view=follow|side|print|tracks|wide`, `clean` hides the controls, `fresh` removes the approach path
- `rig=0&contacts=0` disables the optional rig and contacts.
- `still` disables the real-time loop. Call `lab.advance(seconds, controls)` for a repeatable sequence. Real-time simulation uses a fixed 60 Hz clock, drawing at most 60 moving frames per second, then sleeping when idle. Enabled refill draws at up to 8 Hz while idle.

```js
// In the console with ?still&clean
lab.advance(2.42, { move: 1 })
lab.view('print')
lab.light(true)
lab.view('side')
lab.open('mud')
lab.advance(0.95, { jump: true })
lab.open('snow', 'high', 'drive')
lab.advance(0.5, { move: 1, spin: true })
lab.advance(2.6, { move: 1, turn: 0.1 })
lab.view('tracks')
lab.summary()
```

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

Both libraries use metres, seconds and a local ground chart. GroundsJS uses XZ coordinates with Y as height. A host with a different up vector projects its world frame to the chart and maps the answer back. A surface adapter needs just two methods.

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
