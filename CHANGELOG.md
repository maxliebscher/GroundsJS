# Changelog

## Unreleased

### Living moss

- The [moss demo](examples/moss.html) shows a forest floor, an oak, slab joints and cobble gaps from 30 cm to 10 m. The node entry uses the same material on WebGPU and its WebGL 2 fallback.
- Forest cushions spread into mats with dry edges, fresh tips and occasional capsules. Around the oak, shoots follow bark furrows and leave patches of soil, needles and crumbs visible between the roots.
- Slab joints collect low pads and pockets of sand. On cobbles, upright tufts, creeping shoots and feathery fronds join in shaded gaps. Worn tracks stay clear even with custom weather.
- Wet leaves darken and take on a soft sheen. Pale beech leaves keep their grey-beige tint. Damp soil scatters light more broadly than pooled water.
- Fallen cones have overlapping scales. Flat bark chips no longer cut across cushions.

### Building ground in a worker

- [`groundsjs/worker`](docs/API.md) prepares meshes, height fields, texture layers, litter and moss away from the page. Without a worker, or if it fails, the page builds the same ground itself.

### Fixes and checks

- Packed the oak's vertex data to fit the default WebGPU limits and stopped empty litter batches from drawing.
- Added [pipeline checks and a hardware comparison](docs/NODES.md#living-moss). The full comparison checks all 64 pairs against a limit of +0.1 ms per view at p95, or +0.2 ms for the tree foot on the WebGL 2 fallback.
