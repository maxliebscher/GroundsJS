// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Envelope the entire batch, including shadow maps and the final output
// pass. Three's render timestamp describes the last frame in a resolve.
export function gpuTimer(renderer, api = globalThis) {
  const device = renderer.backend?.device
  if (device) return device.features?.has('timestamp-query') ? timestamps(device, api) : null
  const gl = renderer.getContext()
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (!ext) return null
  const query = gl.createQuery()
  if (!query) return null
  return {
    name: 'EXT_disjoint_timer_query_webgl2',
    begin() {
      gl.getParameter(ext.GPU_DISJOINT_EXT) // clear any earlier disjoint
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    },
    end() { gl.endQuery(ext.TIME_ELAPSED_EXT) },
    async read() {
      // WebGL requires a return to the event loop before results become
      // available. Keep all polling outside both measured intervals.
      const deadline = performance.now() + 2000
      while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        if (performance.now() > deadline) return null
        await new Promise(resolve => setTimeout(resolve, 4))
      }
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return null
      return gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
    },
    dispose() { gl.deleteQuery(query) },
  }
}

function timestamps(device, { GPUBufferUsage: usage, GPUMapMode }) {
  const querySet = device.createQuerySet({ type: 'timestamp', count: 2 })
  const resolved = device.createBuffer({ size: 16, usage: usage.QUERY_RESOLVE | usage.COPY_SRC })
  const staging = device.createBuffer({ size: 16, usage: usage.COPY_DST | usage.MAP_READ })

  // Portable timestampWrites on two empty passes on Three's own queue.
  // Putting both writes on the same pass would time the marker alone.
  function marker(start) {
    const encoder = device.createCommandEncoder()
    const index = start ? { beginningOfPassWriteIndex: 0 } : { endOfPassWriteIndex: 1 }
    encoder.beginComputePass({ timestampWrites: { querySet, ...index } }).end()
    if (!start) {
      encoder.resolveQuerySet(querySet, 0, 2, resolved, 0)
      encoder.copyBufferToBuffer(resolved, 0, staging, 0, 16)
    }
    device.queue.submit([encoder.finish()])
  }
  return {
    name: 'timestamp-query',
    begin() { marker(true) },
    end() { marker(false) },
    async read() {
      await staging.mapAsync(GPUMapMode.READ)
      try {
        const [start, end] = new BigUint64Array(staging.getMappedRange())
        return end > start ? Number(end - start) / 1e6 : null
      } finally { staging.unmap() }
    },
    dispose() {
      staging.destroy()
      resolved.destroy()
      querySet.destroy()
    },
  }
}
