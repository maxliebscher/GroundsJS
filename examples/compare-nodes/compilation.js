// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Benchmark-only probes, installed separately during setup (including
// depth.prepare) and scene compilation. No changes to the render loop.
// The backend can compile one pipeline while Three builds the next graph.
// These durations overlap and must never be added or treated as GPU time.
export async function profileCompilation(renderer, run, now) {
  const { backend, debug } = renderer
  if (!backend) return { value: await run(), detail: null }
  const builders = debug && 'onNodeBuilderCreated' in debug
  const detail = {
    builders: builders ? 0 : null, nodeBuildMs: builders ? 0 : null, builderYieldMs: builders ? 0 : null,
    pipelines: 0, pipelinePendingMs: 0,
  }
  const restore = []
  function wrap(object, key, wrapper) {
    const original = object[key]
    const own = Object.hasOwn(object, key)
    restore.push(() => { if (own) object[key] = original; else delete object[key] })
    object[key] = wrapper(original)
  }
  if (builders) wrap(debug, 'onNodeBuilderCreated', previous => (builder, object) => {
    previous?.(builder, object)
    wrap(builder, 'build', build => function (...args) {
      detail.builders++
      const start = now()
      try { return build.apply(this, args) }
      finally { detail.nodeBuildMs += now() - start }
    })
    if (builder.buildAsync) wrap(builder, 'buildAsync', build => async function (yieldFn) {
      detail.builders++
      const start = now()
      let paused = 0
      async function pause() {
        const before = now()
        try { await yieldFn() }
        finally { paused += now() - before }
      }
      try { return await build.call(this, yieldFn ? pause : undefined) }
      finally {
        detail.nodeBuildMs += Math.max(0, now() - start - paused)
        detail.builderYieldMs += paused
      }
    })
  })

  // Measure the union of intervals with module creation or a pipeline
  // request outstanding, including Three's completion polling.
  let pending = 0, since
  function done() {
    if (--pending === 0) detail.pipelinePendingMs += now() - since
  }
  for (const key of ['createProgram', 'createRenderPipeline']) {
    if (!backend[key]) continue
    wrap(backend, key, create => function (...args) {
      if (pending++ === 0) since = now()
      const pipeline = key === 'createRenderPipeline'
      if (pipeline) detail.pipelines++
      const promises = pipeline && args[1]
      const from = promises?.length ?? 0
      try { return create.apply(this, args) }
      finally {
        if (promises?.length > from) Promise.all(promises.slice(from)).then(done, done)
        else done()
      }
    })
  }
  try { return { value: await run(), detail } }
  finally { for (const undo of restore.reverse()) undo() }
}
