# Debris flow

Run `npm run dev` with Three installed. Open one of the following views under [the lab](https://maxliebscher.github.io/GroundsJS/examples/flow/). Choose a quality level, stop or restart time, set source volume per second and viscosity, add a log or drag a trunk. Setting amount to zero lets the existing flow settle. Track rain continues as a light background supply.

| Scene | Low | Medium | High |
| --- | --- | --- | --- |
| gully | [low](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=gully&quality=low) | [medium](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=gully&quality=medium) | [high](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=gully&quality=high) |
| path | [low](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=path&quality=low) | [medium](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=path&quality=medium) | [high](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=path&quality=high) |
| clay | [low](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=clay&quality=low) | [medium](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=clay&quality=medium) | [high](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=clay&quality=high) |
| track | [low](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=track&quality=low) | [medium](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=track&quality=medium) | [high](https://maxliebscher.github.io/GroundsJS/examples/flow/?scene=track&quality=high) |

Append `&camera=eye` for ground level or `&time=9` for a paused, HUD-free view after nine simulated seconds. The path cuts across the fall line. Clay has higher viscosity. The track starts with wet wheel beds.

## Host use

```js
import { createDeformation } from 'groundsjs/reactive'
import { createFlow, createFlowView } from 'groundsjs/flow'

const bed = createDeformation({ material: 'mud', height: (x, z) => -0.15 * z })
const flow = createFlow({ bed, size: 24, resolution: 96 })
const inlet = flow.source(0, -10, 1, 2)
const trunk = flow.add('trunk', 0, -4, 3, 0.18)
const detach = flow.attach()
const view = createFlowView(flow, renderer)
scene.add(view.group)
const contact = flow.surfaceAt(0, 0)

function advance(seconds) {
  bed.step(seconds)
  flow.step(seconds)
  view.update()
  flow.surfaceAt(0, 0, contact)
}

function close() {
  detach()
  view.dispose()
  bed.dispose()
}
```

All lengths are metres. The square is centred at the local origin. X varies fastest in each field array. Use `index(x,z)` for the nearest cell. `depth` measures mobile mud, `solid` the signed bed change, `wet` recent flooding and `u,v` horizontal velocity in m/s. Source rates are m³/s. Change `inlet.rate` to stop or resume supply. The default substrate is flat. Stamp the substrate before stepping. The solver samples stamps each tick and returns the combined height, normal and wetness through `flow.at` and `flow.surfaceAt`. Optional `attach()` installs these queries on a writable bed until detached. Use one overlay per bed. The original stamp history remains separate. Render the flow mesh in the patch, avoiding overlapping substrate meshes. Its resolution limits how well it shows narrow cuts.

Bodies take kind, X, Z, length, radius and optional angle in radians from +X towards +Z. Set `held` and write X, Z and angle before each step for a moving obstacle. Clear it to release. Add returns null at capacity (4096 by default). The optional `onImpact(a,b)` reports fast contact and `onImmersion(body,depth)` reports first half-radius immersion. A host can use those events to trigger sound or spray.

Use one view per field. You can move, rotate and uniformly scale the view group. Use a positive scale on the group and its parents. The simulation, debris and probes use group coordinates.

`createFlowView(flow, renderer)` and the numeric third argument keep the built-in daylight. To light the surface from the scene, use `createFlowView(flow, renderer, { light: 'scene', side: flow.resolution })`. The optional `side` sets the render grid just like the numeric argument. Both backends use the first visible shadow-casting directional light in scene order, falling back to the first visible directional light. They add all ambient lights and up to eight more directional, hemisphere, point or spot lights as diffuse fill. Camera layers apply. If the scene has only an environment map, area lights or no supported lights, the view warns once and uses daylight. A visible light with zero intensity still counts.

WebGL 2 needs EXT_color_buffer_float and OES_texture_float_linear. Without a view the same CPU simulation and queries work headlessly. Keep the output object for repeated probes. Grids, instance buffers, phase fields and scratch vectors are reused. Creating bodies, sources or probes allocates.

## Channel and contact model

The gully starts 5.8 simulated seconds into a continuous 15 m³/s release behind the upper bend. Add `&dam` to hold a transverse log near the origin. Pick it up and release it to let the current carry it away. Try [the advancing front](https://maxliebscher.github.io/GroundsJS/examples/flow/?quality=high&time=6.4), [the jam](https://maxliebscher.github.io/GroundsJS/examples/flow/?quality=high&time=10&camera=eye) and [the held log](https://maxliebscher.github.io/GroundsJS/examples/flow/?quality=high&dam&time=11). A timed high view pre-rolls on the CPU and runs the final 0.2 s on both grids. Its fine detail can differ from uninterrupted playback.

- The default closed patch retains overdamped Bingham transport. It limits each transfer to a quarter of the donor volume and 24% of the head difference. Use this mode for shallow patches and settling.
- With `channel: true`, the 60 Hz update retains signed discharge on the east and south faces. It accelerates under surface slope with reduced gravity 6 m/s², removes Coulomb and yield stress losses, then applies depth-dependent viscous, quadratic and obstacle drag. A common donor limiter bounds total outgoing mass. The +Z outlet drains at 2.8 m/s and the other edges are closed. The lab returns wood leaving this outlet to the upper bend.
- Density is 1650 kg/m³. Erosion can remove up to 15 cm of the original bed. Deposition favours slow flow. Drying transfers mobile depth to solid thickness. The closed balance is cell area times the sum of depth and signed bed change, plus `stats.discharged`, minus `stats.supplied`. Units are cubic metres. The parameters are visual approximations without field calibration.
- Set `staticBed: true` only for immutable terrain. The solver caches the initial height but still applies its own bed changes. Leave it off for reactive stamps.

### High resolution

```js
const river = createFlow({ bed, channel: true, resolution: 128 })
river.source(0, -10, 1.35, 15)
const surface = createFlowView(river, renderer, 256)
```

A larger third argument in channel mode enables independent WebGL 2 transport. Three full-screen passes predict discharge, limit outflow and gather mass into alternating float targets. A small blend with neighbouring discharge damps short oscillations. Only initialization samples coarse liquid depth. Later ticks upload bed, obstruction and source or bed-exchange increments. The fine solve needs no readback. Read `surface.target` again each frame because the target alternates. The CPU runs the lower-resolution field for probes and debris, so `at` is approximate. Use the shared display height for visual contact.

After `surface.update()`, bind `surface.surfaceMap` as a sampler for a host shader. It stores elevation, visible thickness, obstacle head and wet history. For a field centred on the origin, sample the height in metres like this.

```glsl
float n = float(textureSize(surfaceMap, 0).x);
vec2 uv = vec2(.5) + (localXZ / size) * (1. - 1. / n);
float y = texture(surfaceMap, uv).r;
```

The mesh, floating wood and tracer colour and shadow passes use this same reconstruction (513² at high). Three samples anchor a log at its centre and constrain its slope. Allow for intentional immersion, holding and stack height. Rigid tips can still intersect steep slopes. CPU picking, physics and external objects placed solely with `at` remain approximate. Bed rocks stay on the bed.

### Rendering and debris

The display mesh has four subdivisions per render cell, up to 1024 segments per axis. This limit leaves the solver and texture resolutions unchanged. An eleven-sample longitudinal filter and displaced rolls round the channel front. Backtraced material coordinates carry displaced folds, pressure wrinkles and three scales of normal detail. Two phases reset half a cycle apart over 1.2 s. The bank material samples wet history to darken exposed soil and flatten grass. GroundsJS sand, rammed earth, loose stones and lawn blades share the gully height function. A side sun casts shadow maps over the banks, wood and flow.

Large capsules use spatial bins with stable contact order. A jam slows wood and adds pressure head. Contact with trapped wood supports layers up to 68 cm above the flotation height. Twigs test one obstacle per cell and can snag on held trunks for up to 3.32 seconds. Moving or releasing the trunk frees the snag. Small surface clasts follow selected tracers. This approximates stacking and break-through. Crossed branches can overlap, a rapid drag can skip cells and a trunk spanning two banks can bridge the bed. The method does not solve fracture or full 3D rigid-body dynamics.

## Measurements

Append `&bench` to any link. After pre-roll and six warmups the page averages 30 frames including one fixed step, instance updates, drawing and gl.finish. This includes scheduling and display pacing. For software rendering `&bench&short` uses two warmups and four measured frames.
