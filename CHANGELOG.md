# Changelog

## Unreleased

### Tracks in the field lab

- The [field lab](https://maxliebscher.github.io/GroundsJS/examples/reactive/) now shows a log wagon in snow, an oak barrel in mud, a stone sledge on a windlass rope in sand and a tractor axle in wet sand. Each object presses its own shape into the ground.
- Reactive mud varies between drying and soaked patches in a browner tone. Its wet shine lies in calm patches instead of bright streaks. Distant tracks fade over a longer stretch. Crumbs and fine sand stay sharp at a low viewing angle.
- In the field lab, drag the picture to look around and click it to push the load or pay out more rope. Pieces change only from the bar and the arrow keys. Space pauses.
- Spruces and hills fade into the colour of the sky behind them. The mud lane lies in a meadow of tufts that thins out towards the wood, with curled and half-buried leaves.
- Wet mud mirrors the glow around a low sun. Evening light on the barrel comes lower across the lane, and sunlit snow keeps its grain. Grass on the hill follows the slope.
- Slow graphics chips draw each load with fewer pixels until it moves smoothly.
- One bar at the bottom takes the colour of the ground. Arrow keys and swipes change the piece, and the page plays by itself until you click.

### Demo pages

- Every demo page now links to the start page and to the source code at the end of its controls. The launch page has the source link at the top right.

### Beech floor and meadow soil

- Added `createBeechFloor` and `createMeadowSoil` to `groundsjs/nodes`, with [TypeScript options and local surface queries](docs/API.md#beech-floor-and-meadow-soil). Both generate their textures from the seed.
- The [beech floor](https://maxliebscher.github.io/GroundsJS/examples/beech.html) shows pressed summer litter or fresh autumn leaves over last year's fall. Fine meshes carry folded veins, stalks, holes, husks and moss shoots.
- The [meadow](https://maxliebscher.github.io/GroundsJS/examples/meadow.html) has two cuts, groups of matt clover, low herbs and fallen stems. Cut blades have uneven straw tips. Drought cracks are optional.
- At eye height the mown meadow shows individual cut tips along each pass. The long meadow has mixed stands of arching blades, leaning stems and seed heads. Thin blades transmit warm light.
- At 30 m, leaf drifts follow the slope around broken moss patches. The meadows show straight mower passes or worn paths across grass stands and damp ground.
- Both demos build the selected view first, in a worker, and reuse detail maps when you move.

### Living moss

- The [moss demo](examples/moss.html) shows a forest floor, an oak, slab joints and cobble gaps from 30 cm to 10 m. The node entry uses the same material on WebGPU and its WebGL 2 fallback.
- Forest cushions spread into mats with dry edges, fresh tips and occasional capsules. Around the oak, shoots follow bark furrows and leave patches of soil, needles and crumbs visible between the roots.
- Slab joints collect low pads and pockets of sand. On cobbles, upright tufts, creeping shoots and feathery fronds join in shaded gaps. Worn tracks stay clear even with custom weather.
- Wet leaves darken and take on a soft sheen. Pale beech leaves keep their grey-beige tint. Damp soil scatters light more broadly than pooled water.
- Fallen cones have overlapping scales. Flat bark chips no longer cut across cushions.

### Building ground in a worker

- [`groundsjs/worker`](docs/API.md) prepares meshes, height fields, texture layers, litter and moss away from the page. Without a worker, or if it fails, the page builds the same ground itself.

### Fixes

- Packed the oak's vertex data to fit the default WebGPU limits and stopped empty litter batches from drawing.
