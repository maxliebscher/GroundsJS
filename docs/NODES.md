# GroundsJS shader inventory
<!-- Added the pipeline checks and revised the notes on litter and distant growth. -->

GroundsJS by Max Liebscher, https://github.com/maxliebscher/GroundsJS · Apache-2.0

This is the migration map for the library in `src/`. Paths below are relative to that directory. The [support table](../README.md#webgpu) records which parts can be used from `groundsjs/nodes`. A shader used only by an example is outside the package.

## Living moss

Open [the study](../examples/moss.html) for the forest floor, a tree foot, slab joints and cobble gaps. Each view shares its geometry, seed and camera path with the capture tool. The older scenery studies remain available in the habitat menu. See [API controls](API.md#living-moss) for masks, wind and wetness.

```sh
node tools/compare-nodes.mjs --moss
```

Open the printed `output/nodes/<time>/index.html`. The full run saves **64 pairs**. Each backend draws four plots at 0.3, 1.5, 4 and 10 metres, once dry and once at wetness 0.78. Each side has a 1920 × 1080 frame and an eight-step strip of native crops. In `report.json`, `before` is the local main snapshot `a845bbe` and `after` is the working tree. Git supplies the snapshot from local objects without a checkout or fetch. Run from a clone containing that commit.

- At 0.3 m inspect the thinning fringe, folded leaves, scattered capsules and exposed stone. Look for overlapping scale tips on the fallen cones. Compare dry tips and wet beads in the same patch.
- At 1.5 m inspect the three growth forms and root contact. Check the strips at native size for moving seams or popping silhouettes. The wet forest lists the shoot draws and triangles at the centre pose. Compare `shoots.hidden` and `shoots.visible` for a separate timing pair with the litter budget held fixed.
- At 4 m check that the surface still carries the shape of the bed. At 10 m the forest and paving cameras look straight down across 9.6 m. The tree camera looks across the paths at an angle so the trunk continues out of frame.

The [oak study](../examples/moss-tree.js) fits the soil to the buttress heights and pockets supplied by WeedsJS. Both sides use the same tree and ground inputs. The example uses the pinned development dependency for the oak and the small plantain rosettes between slabs. The package receives plain samples only.

On the oak, check for broken bands of shoots up to about 30 cm above the soil on the weather side. The oak keeps its original bark triangles. A shared leaf atlas and woodland palette colour the furrows between the shoots. At 30 cm, compare the ground left of the trunk with the forest floor. Look for individual needles and crumbs of earth in breaks in the moss.

Compare the same pale beech leaf dry and at 78% wetness. Its grey-beige surface should darken, with a tighter highlight and visible veins. At 1.5 m, check both woodland plots for small reflections in hollows and a broad, dim sheen on the soil between them.

The gallery reports the centre pose after timing. `instances` sums the instance counts of visible batches in the camera frustum, including shoots and both levels of fading litter. `triangles` and draw calls come from the renderer. The ground and the oak contribute triangles without adding instances.

On the slabs, compare the height of the pads with the chipped edges and check that some cuts show dry sand and brown growth. On the cobbles, look for short fans, tilted pads and feathery shoots of different sizes. Shaded gaps should carry longer strips, with dry breaks and two clear wheel paths. Check the survey for repeating courses.

Both sides use one WebGPURenderer per plot. The timer alternates order over 20 batches per side. **Each pair allows up to +0.1 ms at p95** on either backend, except the tree foot on the WebGL 2 fallback with +0.2 ms. Its soil detail costs up to 0.15 ms there at 0.3 and 1.5 m on an RTX 3080 Laptop GPU. The check compares the two GPU frame times at the 95th percentile for that view. It reports CPU submission separately. A first draw over 200 ms after compilation, missing timestamps, missing images, blank frames or a lit result with the lights off fail the check. The image difference is descriptive because the bed changes. The common catalogue, litter and living comparisons keep `living.moss` off to isolate the features shared with the classic entry.

Use `--only changed` to keep the three nearer forest heights, slabs at 1.5 m and the other close-ups. Use `--only forestFloor` for just the six forest pairs per backend. Both filters keep the same limit and reference. Use `--backend webgpu` or `--backend webgl` to isolate one backend.

### Work per frame

The CPU deposit supplies the height, coverage, litter placement and foot support. On WebGPU, a TSL compute pass reads four diagonal heights and an up-sun blocker into a single filtered slope, hollow and shadow map. It runs on first use and after the deposit, local sun or device changes. Wetness changes reuse it. Active depth pages supply their own relief. The WebGL 2 fallback keeps the same displaced mesh and TSL colour graph and omits the compute pass, close leaf tracing and individual shoot glints.

Above 8.5 m the default woodland switches to its coarse grid. It returns below 8 m. A second packed image on the CPU joins neighbouring crowns across shallow hollows and softens contact shading. It preserves differences in colour between colonies and thins the outer 10–20 cm into scattered shoot tips. The distant tips use the filtered bed texture. Switching grids uploads the selected image once and refreshes the relief. The shader, texture count and physical footing stay the same. At 10 m look for dry, olive and fresh crowns and litter showing between the last shoots.

The litter budget rounds down to the last complete piece and hides tiles that cannot fit one. A fallen woodland cone has a woody core and 26 overlapping scales, totalling 120 triangles.

The canopy reuses the weather grain and broad colour fields. At walking distance it derives the fold from the filtered leaf sample. Extra height taps fade in only below a 1.35 mm pixel footprint. Opaque growth skips hidden mineral layers. Each growth form shares an instance buffer across tiles. Only fertile stands submit capsules. Compaction drops out-of-view and fully collapsed shoots while retaining the original rank for both colour and shadow.

Each joint pad shares one draw with its folded shoots. The pad samples the same leaf texture as the bed. Cobble gaps use up to three draws for shoots. At construction, the bed fits each form to the direction of the gap and divides the tile budget between them. The slab bevel reuses the two stone grain bands, and only steep mossy faces sample the two runoff layers. The wet cobble finish damps the normal in deep gaps and widens the highlight there.

### Checking WebGPU limits without a device

```sh
node --test --test-concurrency=2 test/nodes/webgpu-limits.test.mjs test/nodes/demo-limits.test.mjs
```

The first test file builds the WGSL programs for every mesh and material in the four studies at high, medium and low quality, including hidden detail levels. The second runs the comparison catalogue, living surfaces and litter on smaller patches. It uses a prefiltered cube for environment bindings and skips device uploads and readback.

The tests count the vertex layouts and bindings Three generates, including buffers shared between attributes and textures read by both shader stages. The oak uses six buffers for nine attributes. Its test reserves at least one of the eight WebGPU slots. Use the capture run above to check driver compilation, pixels and timings.

## How the node entry works

The original factories own the geometry, material settings, masks, uniform objects and generated images. The node entry asks a private copy of each standard material hook to assemble its statements around a short list of Three.js chunk names. It does this during construction and after structural changes such as switching quality. Renderer code never calls these hooks on the returned node materials.

`nodes/recipe.js` reads the conditionals, declarations, expressions, functions and ascending loops used in this library. `nodes/graph.js` builds native TSL expressions, variables, branches, loops, uniforms and texture reads from them. Both Three.js backends generate their own shader code. No shader text is evaluated as JavaScript. Keeping the original functions as the source of the graph also keeps the cell hash, relief search, weather masks and simulation equations in one place. GLSL `mod` uses floor division. Descending smoothstep edges use the same clamped cubic as ascending edges with the endpoints reversed.

| Three.js injection or pass | Consumers | Node stage |
| --- | --- | --- |
| Vertex `common`, `beginnormal_vertex`, `begin_vertex` | Surface state, blades, sprigs, flowers, litter, rails, joint seams, water, depth focus | `nodes/material.js` binds attributes, writes varyings, `positionLocal` and `normalLocal` |
| Vertex `project_vertex` | World-space layer coordinates, paving, furrows, clod fragments, depth seating and flow supports | World position after instancing, or an explicit local fit before Three projects. The fitted position also feeds `castShadowPositionNode` |
| Fragment `common`, `color_fragment`, `alphamap_fragment` | Assembled functions, dressing, furrows, grain, water, bark, moss and contact colour | Diffuse colour and opacity after the standard maps and instance colours |
| `roughnessmap_fragment`, `metalnessmap_fragment`, `normal_fragment_begin`, `normal_fragment_maps` | Surface stack, weather, tracks, grain, pressed leaves, polished stone, ironwork, water, rail heads and sprigs | Standard roughness, metalness and view-space normal inputs. The depth ray uses the active clip-space range for fragment depth |
| `lights_fragment_end`, `aomap_fragment` | Ivy transmission, direct and indirect visibility, litter contacts | Standard lighting model with individual reflected-light channels |
| `opaque_fragment` | Imprint water | Modify outgoing light before renderer colour conversion |
| Standalone grid shaders | Contact projection and blur, depth cache, flow and contact atlas | `nodes/pass.js`, `nodes/contacts.js`, `nodes/flow.js`. Top-left screen coordinates, explicit outputs and two attachments for depth |
| Standalone lit shaders | Reactive near and far bed, crust and flowing mud | `nodes/radiance.js` supplies displaced vertices, shadow nodes, custom radiance and renderer output |

## Surfaces

`material.js` validates the layers and assembles the surface functions and their shared chunks. Generated patches pass group position to the fragment shader. Standalone materials use world position including batching and instancing. The `state` flag only enables the `groundState` vertex attribute. In the fragment stage it chooses the layer frame, transforms the footprint and sun, mixes up to four surfaces by mask and depth, then applies the finishes below. The corresponding TSL graph uses attributes, world position, derivatives, uniforms and texture nodes. The Surface record carries colour, slope, roughness, metalness, indirect and direct occlusion, depth, porosity and susceptibility to wetting. Its outputs feed standard lighting, with the two occlusion factors applied separately to reflected light.

| Source in `surfaces/` | Grounds and contribution | TSL mapping |
| --- | --- | --- |
| `base.js`, `../hash.js`, `../shading.js` | Surface defaults, shared uniforms, grain, seam filtering, rounded boxes, wood rings, integer cell and stone hash | Typed locals, explicit gradients, unsigned bit operations, distance functions |
| `gravel.js`, `cart-track.js`, `lawn.js`, `bed.js` | gravel, cartTrack, lawn, bed. Two-origin sampling, gravel height tracing, stone contacts, turf vigour, cut soil | Texture gradients, integer texel loads, relief loop and state-dependent shading. The separate `createGround` hook in `shading.js` also handles spill, sod, planting and reduced direct specular |
| `slabs.js`, `cobbles.js`, `planks.js`, `floorboards.js`, `parquet.js`, `tread-plate.js` | slabs, cobbles, planks, floorboards, parquet, treadPlate. Course, cell, grain and tread profiles | Cell hashes and local frames, depth and slope functions, wear and metal channels |
| `asphalt.js`, `rammed-earth.js`, `sand.js`, `tilth.js`, `snow.js` | asphalt, rammedEarth, sand, tilth, snow. Grit, compacted soil, ripples, lumps and snow grain | Filtered noise, analytic relief, conditional soil sampling |
| `bake.js` | Shared pigment, gain, coverage and depth atlas for painted layers | Reuse the CPU bake. Read its centre and two neighbours with explicit gradients for colour and slope |
| `masonry.js`, `cast.js`, `firing.js`, `flag-sites.js` | wildCobbles, aggregate, oldConcrete, roadSlabs, pavers, clinker, polygonSlabs, terrazzo, largeTerrazzo, roadAsphalt. Aggregate, settlement, seams, chipped edges and firing | Atlas finishes and analytic site search, texture and derivative nodes |
| `country.js` | ballast, pebbles, desert, volcanic, forestFloor, forestTrack, ploughed, sown, crackedClay, slush, ruttedIce | Shared bakes, control masks, rock and ice detail. See also the imported finish functions below |
| `earth.js`, `earth-beds.js`, `earth-clay.js`, `earth-reg.js`, `earth-volcanic.js`, `earth-debris.js`, `earth-slip.js` | curledMud, washedSilt, ironMud, churnedLoam, duneTrail, slateScree, windCrust, honeycombRock, rainPits, lavaRafts, ashStripes, saltPan, wadiGravel, clayRills, hotEarth, dryingPool. Fracture, scour, crusts, ripples, salts and waterlines | Shared layer functions and state. Debris adds a contact sampler. Lifted flakes and slips copy the underlying material hook for their undersides |
| `puddle-ice.js`, `street.js`, `tram-heads.js` | puddleIce, zebraCrossing, tramJunction, brokenAsphalt. Frozen water, road paint, rails and gutters | Analytic marks and filtered cracks. A separate rail hook uses UVs, derivatives, oxidation and welds to change colour and roughness |
| `inlay.js`, `bookmatch.js` | encaustic, romanMosaic. Tile rotation, grout, veining and tesserae | Cell-local vector operations, neighbour loops and antialiasing |
| `../presets.js`, `field-panels.js`, `field-road.js`, `leaf-mud.js`, `../camp.js` | Private verge and winter verge functions and preset-specific baked finishes | The same layer path, including the ground state, maps, tints and mask transforms |

## Height, relief and dressing

| Source | GLSL responsibility | TSL mapping |
| --- | --- | --- |
| `surfaces/base.js`, `surfaces/gravel.js` | Quality-dependent parallax search, finite differences and self-shadowing | Loop, break and mix with the original footprint fades, step counts and light direction |
| `blades.js`, `scatter.js` | Instanced blade roots, vigour, wind, distance thinning, bent normals and tone. Clod grain, river marks and grit normals. Flower and stem sway and colour | Vertex attributes, local position and normal, time uniform, interpolated tone and standard material inputs |
| `depth/cache.js`, `depth/structure.js` | Full-screen GLSL3 cache pass with two outputs per ring. Settled setts, sand drifts, worn slabs, tilth and verges replace selected profiles | Clip-space pass, two render attachments, group-space texture reads, preserved strip updates |
| `depth/index.js`, `depth/sprigs.js` | Ground and shadow displacement, focus grid, ring sampling, ray depth, horizon occlusion and wet film, seated stones, blades, litter and joint sprigs | Vertex position and shadow position, filtered page reads, fragment depth, normal, direct and indirect lighting and output nodes |
| `contacts.js` | Height-clipped model footprint and separable 17-tap blur with readback | Project world XZ, discard outside the Y range, blur two render targets and read back asynchronously |

## Weather, paths and interaction

| Source | GLSL responsibility | TSL mapping |
| --- | --- | --- |
| `material.js`, `mineral.js`, `weather.js` | Local wear, dust, planting, caps, drops, porous dampening, film, climate and mineral grain | Reuse field maps, layer state and sun. Apply the same masks to colour, roughness, metalness, slopes and occlusion |
| `furrows.js` | Plough rows, optional field mask, alpha and furrow normals on a host material | World coordinates, mask sampler, derivatives and standard material channels |
| `paving.js`, `paths/` | Paving grain, stone state, colour, roughness and normal on individual and instanced pieces. Paths reuse these materials | Instance attributes and a grain sampler in group coordinates for generated paving or world coordinates for a shared material. Keep path layout, mitres, cuts and grading on the CPU |
| `stone-field.js`, `stone-seams.js`, `stone-water.js` | Joint bed variants, sockets, wear mask, rain, polished crystals, inlet metal, seam shading, pool depth and ripples | Shared surface graph plus attributes, texture samples, basin parameters and standard lighting |
| `tracks.js`, `sole-map.js`, `wheel-map.js`, `water.js` | Track directions, tread, sole pages and wheel beds. Pooled water shades by clearance, wave slope and Fresnel | Field and atlas lookups, contact and wetness masks, separate transparent water surface |
| [`createSnowSurface`](SNOW-SURFACE.md) | Local light map, compressed snow, loose pieces and crystal facets | Shared CPU lighting and geometry, node materials and partial texture updates |
| `reactive/index.js`, `reactive/shaders.js` | One shader pair for near and far deformation and instanced crust. Packed integer heights, trails, local occlusion, snow, mud, dry and wet sand, debug views, shadows and fog | Integer texture loads, bit casts, vertex displacement, interpolated state, fragment lighting and renderer output. Reuse the deformation field, mesh and crust |
| `litter/index.js`, `litter/grain.js`, `litter/gravel-contact.js` | Leaf and bark markings, veins, normals, transmission, roughness and host contact darkening | Instance and vertex attributes, material channels, directional light contribution and contact texture |
| `weather.js`, `moss.js` | Pressed litter, original growth modes, lichen, algae and wall projection | Common weather and substrate graph |
| `moss-bed.js`, `moss-shoots.js`, `moss-batch.js`, `nodes/moss.js` | The classic entry keeps its original bed | Native TSL canopy, relief compute pass, packed shoot ranks and shared shadow taper |

## Flow

| Source | GLSL responsibility | TSL mapping |
| --- | --- | --- |
| `flow/view.js`, `flow/channel.js` | Full-screen coarse flux and channel update, then fine prediction, limiting and gather | Clip-space quad, integer grid fetches and ping-pong float targets in CPU row order |
| `flow/skin.js` | Reconstruct the visible skin, displace the mesh, shade advected grain, wet banks, debris and shadows | Height and state textures, vertex position, fragment radiance, shadow and output nodes |
| `flow/contact.js` | Orthographic instanced capsules with maximum blending | Clip-space position, interpolated profile and red contact output |
| `flow/debris.js` | Bark grain and roughness, wet support, clast and log tilt in colour and depth passes | Object and instance attributes, skin texture, matching visible and shadow displacement |

The CPU solvers, height queries, mesh builders, generated textures, layer bakes, paths, litter placement and contact fields remain shared. They do not need a second shader implementation.

## Integration limits

- Initialize the renderer before contact baking, depth preparation or flow creation. Await `bakeContacts` and `depth.prepare`. Both entries share the same ground update and disposal calls. Dispose a depth attachment before disposing its ground.
- A standard node host keeps its original normal, roughness and metalness inputs. Custom vertex and fragment stages and physical materials are unsupported as hosts. A classic standard host stays usable with its original renderer. Use the material returned by the node factory.
- In custom functions, put `return` at function level or at the end of a top-level `if` arm. Returns in `else`, loops and nested blocks fail at shader build time.
- The surface registry is shared. A new description may use the same expression vocabulary as the built-ins. Arbitrary GLSL extensions, shader chunks, function overloading and other loop forms are outside that vocabulary. Unsupported syntax or missing inputs throw when building the affected shader.
- The node renderer binds resident textures. Multiple dirty rectangles in a reactive update are therefore coalesced into a full packed-bed upload. Unchanged draws reuse the upload. Test bandwidth at the intended resolution.
- Ground depth needs renderable half-float targets. Ground fields and depth use byte or half-float interpolation and explicit loads for float32 samples. The offline WebGPU shader test builds the ground and depth pages with `float32-filterable` disabled. It checks bindings and generated loads. It cannot verify images on devices without the feature. The separate flow view requires renderable, filterable 32-bit floats. Check the texture limit when combining relief, tracks, weather, shadows or environment maps. On Three r187 a blend of slabs and sand with relief, tracks and leaf litter uses 16 fragment texture slots. Each directional shadow needs one more.
- Flow and reactive ground use built-in daylight by default. Both renderers share the [scene light selection](REACTIVE.md) for `light: 'scene'`.
- The renderer supplies PBR lighting, derivatives, shadows, fog and output conversion. In particular flow uses the renderer's shadow filter. The classic renderer's fixed PCF rotation is specific to its shader chunk. Compare shadows separately from the material-only run.
- Reactive ground uses each renderer's built-in fog order. Classic WebGL mixes fog after tone mapping and colour conversion with a fog colour in the output space. Nodes use the renderer's scene fog before output conversion. Read signed coordinates (debug view 5) into a linear floating-point target with no tone mapping.

## Parity notes

The published baseline passed all 500 pairs on an RTX 3080 Laptop with Chrome 159 and Three r187. Each backend covered 125 scenes in a close view at high quality and a plan view at medium quality. These numbers predate the [material refinements](SURFACES.md#material-refinements).

| Node backend | Highest mean absolute RGB error, in sRGB levels out of 255 |
| --- | --- |
| WebGPU | 2.732 (ash stripes) |
| WebGL2 | 0.072 (growth cups) |

The node entry remains **experimental** because hardware validation covers one GPU, browser and Three.js revision.

- **Terrain relief.** An assignment inside a conditional left Three free to restore the raw sprig template before projection. Both the colour and shadow paths now commit a fitted position outside the condition. Rejected sprigs collapse to zero area.
- **Pebbles and soil.** The WebGL2 fallback inferred an integer input for a byte attribute bound through a floating-point vertex pointer. The adapter expands `fragmentKind` to floats with the same 0, 1 and 2 codes. This affects seven surfaces and five presets. Normalized stone wear still uses its original normalized samples.
- **Lichen, field panels and honeycomb rock.** ANGLE D3D11 probes reproduced incorrect per-site values when temporaries were declared outside nested searches. On r187 and newer, the GL graph declares each temporary inside the loop. On r185–186 it walks the same nine sites in a single loop where control flow permits.
- **Leaves and shoots.** Both renderers batch forest litter by shape family. The vertex shader reads the original form from a shared table. Matted leaves share a texture with ground tint and needles. Pressed weather deposits use `leafState`.
- **Ash stripes and volcanic rock.** In isolated ANGLE D3D11 tests a selected tint multiplied by itself after a nested search produced the unsquared value. The WebGPU calculation preserved the square. The original images show darker highlights on ash and a smaller change on volcanic grains. The node entry keeps the shared expression. Changing brightness globally would alter the result on other drivers.
- **Flow.** Mirroring the solver texture in memory and filtering at `1-v` rounded bilinear weights differently on D3D11. The raw `view.target` now reads back in CPU row order on both backends, starting at minimum Z. When sampling that raw target through TSL on the WebGL2 backend, flip the UV's Y component to cancel Three's automatic render-target conversion. For visible contact, use `view.surfaceMap` with ordinary TSL coordinates as before.

## Measurement

The [comparison page](../examples/compare-nodes/index.html) renders on request. `npm run compare:nodes` starts a loopback server and compares the classic renderer to native WebGPU and then to the WebGL2 node backend. Chrome is preferred. Playwright Chromium is the fallback if Chrome is absent. The process exits nonzero for backend substitution, a known software adapter, a shader error, a flat frame, a missing or duplicate result, a missing PNG or a tolerance violation. Completed pairs stay in the timestamped directory. Check `failures` for runtime errors and `audit.problems` for missing data and exceeded limits.

| Option after `npm run compare:nodes --` | Default | Other values |
| --- | --- | --- |
| `--backend` | `both` | `webgpu`, `webgl` |
| `--filter` or `--only` | All 125 cases | Comma-separated groups, exact IDs or unique names such as `pebbles,terrain-relief,reactive,flow-fine`. Unknown and ambiguous names fail before launch |
| `--max-mae` | See limits below | One inclusive sRGB limit from 0 to 255 for all selected pairs, replacing the defaults |
| `--quality` | `high` | `medium`, `low` |
| `--litter` | Off | Runs 18 litter comparisons per backend and paired 1080p GPU timings at 0.5, 2 and 10 metres. Use this flag on its own. |
| `--moss` | Off | Captures four dry and wet [moss studies](#living-moss) from 0.3 to 10 metres. Includes 1080p timings and camera strips. |
| `--living` | Off | Adds 140 comparisons per backend at 1080p, including walking, close and distant views. The extra scenes have fixed camera and quality settings. |
| `--view` | `detail` | `plan` |
| `--shadows` | Off | Enable the directional shadow map |
| `--channel` | Chrome, then bundled Chromium | Playwright browser channel such as `msedge` |

Groups are `surface`, `preset`, `terrain`, `paving`, `path`, `stone`, `reactive`, `litter`, `growth` and `flow`. The two sides use separate cameras to keep the renderers' clip conventions independent. See [cases.js](../examples/compare-nodes/cases.js) for the 640 × 480 frame, 43° camera, 1.75 s update time, seed 815 where exposed, sun vector and light intensities. Pixel ratio is one, with antialiasing and tone mapping off.

`mae` and `rmse` use all RGB bytes in the original sRGB canvases. `normalizedMAE` divides the mean absolute error by 255. `max` and `p95` use the largest channel error per pixel. `fractionOver8` counts pixels with any channel more than eight levels apart. The fourfold difference preview never changes a metric or PNG.

| Acceptance check | Inclusive limit |
| --- | --- |
| Mean absolute RGB error | 1 level by default |
| WebGPU `surface-ashStripes` and `surface-volcanic` | 2.75 and 2.25 levels respectively, for the tint difference above |
| Maximum absolute height error for each required comparison, including the flow grid and skin | 0.0001 m |
| Mean absolute contact shade error | 1/255 |

Run `node tools/compare-nodes.mjs --litter` for the loose bed. Each sheet includes a full view and a native crop. The timed forest uses the same terrain, light and needles on both sides. The added cost is the change in p95 GPU milliseconds per frame over 20 batches per side. Missing timestamps, missing views or a change above 0.6 ms fail the run.

With `--living`, native sampling studies compare a 12-frame sequence to a 4× reference on each axis. These record sampling error. For a paired treatment, each renderer must reduce temporal RMS error to at most 75% of the untreated value and preserve 95–105% of the reference mean luminance. Missing results fail the run. The snow controls require identical pixels after a local relight and a full bake. The close view also checks snow with all lights hidden or dimmed to zero. Each RGB channel must stay at or below 1 out of 255. Three further close views show moss on relief, turned rails and root contacts.

These are regression limits. To enforce a single RGB limit across the entire catalogue use `npm run compare:nodes -- --max-mae 1`. For one case use `npm run compare:nodes -- --filter terrain-relief`.

For raked soil, slabs, cobbles, planks, floorboards, tread plate, sand, tilth and puddle ice, `heights` also compares both shader depth functions against the shared CPU query and each other. It uses the surface lab's 128 × 128 lattice at 0.0137 m spacing, reporting mean and maximum absolute error in metres and the fraction over 0.1 mm. Flow cases compare the two renderers' simulation depth and reconstructed visible elevation after eight fixed ticks. The contact case compares the shade beneath two asymmetric instances at every texel centre. Other surfaces use the shared mesh or field data and the image comparison.

All required height and contact checks passed in the verified run. For a failing grid, `worst.index` is the row-major sample index with minimum Z first. The two values follow the order in the comparison name.

## Performance

Run `npm run perf:nodes` with the browser in the foreground. The command saves raw trials and a checked summary in `output/nodes-perf/<timestamp>/report.json`. It measures the classic renderer against each selected node backend. Pixel ratio is one. The five 1920 × 1080 scenes are `surface-gravel`, `preset-tractorTrack`, `terrain-relief`, `reactive-snow` and `flow-channel`. Simulation state stays fixed. Each batch follows a small camera orbit with a different pose on every frame.

Two controls always run, including with `--filter`. The empty scene measures renderer and clear overhead. The heavy scene fills the view with high-quality gravel and cobbles, parallax, scattered stones, litter and directional shadows. It runs at 1920 × 1080 and 2700 × 1536 with the same projection, exactly doubling the pixel count. Resolution order reverses on successive trials. If either side's median completed time per frame fails to increase, `audit.plausibility` marks the backend comparison invalid. The command withholds those summaries, keeps the raw trials for diagnosis and exits nonzero. Passing this check establishes sensitivity to resolution. It does not rule out CPU limits in other scenes.

The primary metric is **sustained throughput** in milliseconds per frame. Submit N consecutive renders, force completion once, then divide elapsed wall time by N. Both WebGL2 paths read one RGBA pixel from the drawn canvas before yielding. WebGPU waits for `queue.onSubmittedWorkDone()`. This includes the amortized cost of completion. Pacing between batches, timer readout and image capture stay outside the measured interval.

The node renderer normally advances its frame ID once per display refresh. The benchmark advances it for every submission so shadow maps update even inside a batch. It uses `updateFrame()` on r188 and the node frame clock on r185–187. The heavy scene requires exactly one ground shadow pass per frame on both sides.

Each side calibrates N independently for each resolution. Short batches are discarded and retried with more frames. Order alternates by batch and the first renderer reverses each round. Each round uses a fresh page. Browser and driver caches may survive page changes. Default summaries pool 20 batch averages and report their median and nearest-rank p95. The p95 describes batch averages, so it cannot identify individual frame stalls.

| Option after `npm run perf:nodes --` | Default | Meaning |
| --- | --- | --- |
| `--rounds` | 2 | Fresh trials for each case and node backend |
| `--batches` | 10 | Measured batches per renderer per trial, positive and even |
| `--batch-ms` | 100 | Minimum elapsed time per accepted batch, at least 100 ms |
| `--warmup` | 10 | Initial unmeasured renders per side at each resolution. Zero skips the warmup |
| `--frames` | 1 | Lower bound on frames per measured batch. Calibration may raise this |

The backend, browser, filter, quality, view and shadow options also apply. The heavy control always uses its own camera, high quality and shadows. For example, `npm run perf:nodes -- --backend webgl --filter terrain-relief` repeats the relief scene and both controls on the node renderer's WebGL2 backend.

| Report field | What is measured |
| --- | --- |
| `throughputMsPerFrame` | Elapsed batch time through completion divided by frames submitted. `doublePixels` contains the repeat at twice the pixel count |
| `cpuSubmissionMsPerFrame` | Synchronous camera and render loop including any driver backpressure, ending before the final wait |
| `gpuMsPerFrame` | GPU timeline across all passes including shadows and output, divided by N. This interval can include queue gaps. WebGL2 uses `EXT_disjoint_timer_query_webgl2`. WebGPU uses two `timestamp-query` markers on Three's queue. Unavailable, disjoint or unusable samples are null and omitted from the GPU statistics |
| `batches` | Raw `frames` and whole-batch totals in `elapsedMs`, `cpuSubmissionMs` and `gpuMs` |
| `setupMs` | Fixture construction including depth page preparation or solver work. Texture loading and renderer startup are excluded |
| `compileMs` | Wall time awaiting `renderer.compileAsync(scene, camera)` on a fresh renderer |
| `setupCompilation`, `compilation` | Node build and pipeline counters during setup and scene compilation respectively. On r187, `nodeBuildMs` excludes the builder's explicit pauses (`builderYieldMs`). `pipelinePendingMs` counts time with shader creation or any pipeline request outstanding, including completion polling. Pipeline work can overlap graph building, so these numbers do not add up to wall time |
| `firstDrawMs`, `workload` | Initial completed draw excluded from steady-state samples, then draw calls and triangles per frame in the first accepted batch. Only the empty control permits no triangles |
| `memory` | Three's counters after a blank baseline, with the fixture live, and after fixture and texture disposal followed by another blank draw. `retained` subtracts the baseline before renderer shutdown. Internal caches can remain. These counters cannot establish actual VRAM usage |

### Compilation

Initialize the renderer and set up the final lights, shadows, geometry and materials before calling `await renderer.compileAsync(scene, camera)`. A change in quality, lights or shader features may require another compilation.

For relief, `await depth.prepare(renderer)` compiles the height page alone. The node entry also accepts the destination view. It fills the active pages and precompiles the visible group with the scene's lights before you attach it.

```js
const depth = createGroundDepth(ground, { quality: 'high' })
ground.update(camera, seconds)
await depth.prepare(renderer, { scene, camera })
scene.add(ground.group)
// Continue to call ground.update and depth.update as the camera moves.
```

On Three r187 with Dawn's validation backend, the first visible relief draw requested three new pipelines after page-only preparation and one after preparing the view. A fresh renderer still needs its output pass. Preparation moves work ahead of display. The benchmark keeps the two compilation steps separate.

The updated graph shares immutable numeric literals within each stage. Repeated height, gradient and packed-bed reads use typed TSL functions with the same expressions as the classic materials. The current layer's gradients travel as arguments. Each material retains its own live uniforms. Equal recipes can reuse Three's programs without sharing wetness, maps or other instance state.

Offline comparison against `0071df0` used Three r187's synchronous shader builders with the [Node test fixtures](../test/nodes/build.mjs). Each sample summed one build per material and vertex layout in the visible scene. After two warmups, the order alternated for 16 GLSL and 12 WGSL samples per version. These are local median **shader generation** times in milliseconds, excluding GPU pipelines, rendering and the separate height page.

| Scene | GLSL before | GLSL after | WGSL before | WGSL after |
| --- | ---: | ---: | ---: | ---: |
| Gravel | 52 | 49 | 42 | 41 |
| Tractor track | 74 | 61 | 81 | 69 |
| Terrain relief | 242 | 185 | 125 | 102 |
| Reactive snow | 100 | 77 | 73 | 58 |
| Flow channel | 120 | 108 | 90 | 85 |

Cold linking dominated the main relief program in a separate standalone ANGLE D3D11 software probe. Six alternating compile-and-link trials showed essentially unchanged CPU cost (about 1.83 s per version). That probe cannot predict Chrome's driver cache or NVIDIA pipeline latency. Inspect each hardware trial's `compilation` and `setupCompilation` alongside the wall times.

## Local checks

The Node tests exercise Three's WGSL and GLSL builders without requesting a graphics device. Run `npm run typecheck` for the strict consumer type check. To run the tests in shards, use `node --test --test-shard=1/12 "test/**/*.test.mjs"` and repeat for shards 2 through 12.
