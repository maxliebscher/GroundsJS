// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Share one draw across simultaneous inputs. Return true to keep animating.
export function onDemand(draw) {
  let queued = false, previous = -Infinity
  function frame(now) {
    if (now - previous < 1000 / 60 - .5) return requestAnimationFrame(frame)
    queued = false
    previous = now
    if (draw(now)) request()
  }
  function request() {
    if (!queued) requestAnimationFrame(frame)
    queued = true
  }
  return request
}

// A restored WebGL context starts empty. Three.js re-uploads geometry, textures
// and programs by itself, but nothing is drawn until the page asks for it.
export function redrawOnRestore(renderer, draw) {
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = true
    draw()
  })
}

// Keep one heavy picture from holding the card: link the programs without
// blocking, fill the shadow map and buffers behind a single pixel, then shade one
// tile per frame. The renderer needs preserveDrawingBuffer to keep the tiles.
// Returns a draw function that resolves to the render counts of the whole scene,
// or to null when a newer draw or a lost context cut it short.
export function inTiles(renderer, scene, camera, { columns = 4, rows = 4 } = {}) {
  let run = 0
  return async function draw() {
    const mine = ++run
    await renderer.compileAsync(scene, camera)
    const ratio = renderer.getPixelRatio(), { width, height } = renderer.domElement
    const shadows = renderer.shadowMap
    let counts
    for (let tile = -1; tile < columns * rows; tile++) {
      await new Promise(requestAnimationFrame)
      if (mine !== run || renderer.getContext().isContextLost()) return null
      let x = 0, y = 0, w = 1, h = 1
      if (tile < 0) shadows.needsUpdate = true
      else {
        const i = tile % columns, j = rows - 1 - Math.floor(tile / columns)
        x = Math.floor(i * width / columns)
        y = Math.floor(j * height / rows)
        w = Math.floor((i + 1) * width / columns) - x
        h = Math.floor((j + 1) * height / rows) - y
      }
      const auto = shadows.autoUpdate
      shadows.autoUpdate = false
      renderer.setScissorTest(true)
      renderer.setScissor(x / ratio, y / ratio, w / ratio, h / ratio)
      renderer.render(scene, camera)
      renderer.setScissorTest(false)
      shadows.autoUpdate = auto
      // Scissoring culls nothing, so the first pass counts the whole picture.
      if (tile < 0) counts = { ...renderer.info.render }
    }
    return counts
  }
}
