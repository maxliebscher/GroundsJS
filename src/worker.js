// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Works out the slow parts of a ground in a worker. The page and the worker
// build the same ground from the same description. Only arrays travel.
import { record, replay } from './prepared.js'

/** Builds a ground, keeps the results of its slow steps and drops the rest. */
export function bakeGround(create, options) {
  const { result, steps } = record(() => create(options))
  result.dispose()
  return steps
}

/** Builds a ground from the steps of `bakeGround`. The steps can be used once. */
export function buildGround(create, options, steps) {
  return steps ? replay(steps, () => create(options)) : create(options)
}

function buffers(steps) {
  const found = new Set()
  for (const list of steps.values()) for (const value of list)
    for (const array of ArrayBuffer.isView(value) ? [value] : Object.values(value))
      if (ArrayBuffer.isView(array)) found.add(array.buffer)
  return [...found]
}

/** Call this in a module worker. `describe(input)` returns the options of the ground. */
export function serveGround(create, describe, scope = globalThis) {
  scope.onmessage = async ({ data: { id, input } }) => {
    try {
      const steps = bakeGround(create, await describe(input))
      scope.postMessage({ id, steps }, { transfer: buffers(steps) })
    } catch (error) { scope.postMessage({ id, error: String(error?.message ?? error) }) }
  }
}

/**
 * Builds a ground on the page from steps worked out in a worker. Without a
 * worker, or if it fails, the page does the work itself and the ground is the same.
 */
export async function loadGround(create, describe, { createWorker, input, onFallback } = {}) {
  let worker, steps
  try {
    worker = createWorker()
    steps = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => data.error === undefined ? resolve(data.steps) : reject(new Error(data.error))
      worker.onmessageerror = () => reject(new Error('The result of the worker could not be read'))
      worker.onerror = event => { event.preventDefault?.(); reject(new Error(event.message || 'The worker did not start')) }
      worker.postMessage({ id: 0, input })
    })
  } catch (error) { onFallback?.(error) }
  finally { worker?.terminate() }
  return buildGround(create, await describe(input), steps)
}
