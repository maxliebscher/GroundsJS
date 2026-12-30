# Fresh snow

Use `createSurfaces({ layers: ['snow'] })` for drifts and a packed path. Set `wear: 0` for unbroken powder. Call `setSun` with the direction towards the scene's single sun. Medium and high show crystal glints. High adds small solid crystals close to the camera.

Use `createSnowSurface` when you supply the mesh and change its relief. Import it from `groundsjs` for WebGLRenderer or `groundsjs/nodes` for WebGPURenderer with either backend. The host supplies lights, shadows and the render loop.

```js
import { createSnowSurface } from 'groundsjs'

const snow = createSnowSurface({ sunlight: [.2, .4, -1] })
const previous = mesh.material
mesh.material = snow.material
scene.add(snow.group)

// Call after changing any part of the support, in world metres.
function changed(minX, minZ, maxX, maxZ, cell) {
  snow.invalidate(minX, minZ, maxX, maxZ, cell)
}

// Call after applying the edits and before rendering.
function prepare() {
  snow.update(camera, surfaceAt, renderer)
}

function dispose() {
  mesh.material = previous
  snow.dispose()
}
```

## Supplying the surface

`surfaceAt(x, z, out)` returns `null` outside the mesh. Inside it, set `out.height` in metres and fill `out.normal` with a unit vector in world coordinates. Return `out`. Optional `pressure` and `debris` are the compressed fraction and the fraction under settled debris. Both range from 0 to 1 and default to zero on every call. Use the same heights for the mesh and the samples.

- `snow.height(x, z, step)` gives seeded rest relief in metres. Pass the grid pitch as `step` to omit detail too small for your mesh.
- `state` defaults to `false`. Enable it for a `vec4 groundState` attribute with compression in `.y`. This changes polish and sparkle. The host moves the vertices.
- For loose pieces, `snow.clumpMaterial` takes vertex colours. With `state: true`, also supply a per-instance float `tmLift` for clearance in metres. The surface owns both materials, the crystal group and its maps. Restore borrowed meshes before disposal.

## Light and detail

`sunlight` points towards the sun above the horizon. Set `tint` in linear RGB. `setSun(x, y, z)` and `setCentre(x, z)` rebuild the local light map on the next update. The map defaults to `centre: [0, 0]`, `resolution: 256` and `pitch: .005`, covering 1.28 m per side. Resolution must be a multiple of eight from 64 to 1024.

Pass an initialized renderer for partial uploads. Without one, changes mark the entire texture for upload. `update` returns whether the cover changed. `stats` reports the work of the last update and storage in bytes.

`seed` defaults to 719. `facets` defaults to 3400 and controls the number of nearby crystals in whole patches. Use zero to omit their geometry. By default they appear within 84 cm vertically of the bed. For a long lens, supply `footprint(x, z, halfExtent)` returning pixels per metre for each patch, or zero to exclude it.

The light map estimates how much sunlight reaches a hollow and how much scatters back through the snow. Longer paths favour blue. The approximation fades near the map edge and cannot represent overhangs. Glints use fixed crystal directions and the projected pixel size.

Match `sunlight` to a directional light. Without one, the material keeps the scene lighting and skips the solar scatter and glints. Each linear channel of the sun fades these effects between zero and one. Brighter sunlight keeps the full effect. The map follows a single sun and shades the combined direct light.

## Reading

- Henrik Wann Jensen, Stephen R. Marschner, Marc Levoy and Pat Hanrahan, [A Practical Model for Subsurface Light Transport](https://graphics.stanford.edu/~srm/publications/SG01-subsurf-abstract.html)
- Randima Fernando, [Percentage-Closer Soft Shadows](https://developer.download.nvidia.com/shaderlibrary/docs/shadow_PCSS.pdf)
- Thomas Deliot and Laurent Belcour, [Real-Time Rendering of Glinty Appearances using Distributed Binomial Laws on Anisotropic Grids](https://doi.org/10.1111/cgf.14866)
