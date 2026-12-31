// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// The slow steps of a ground produce plain arrays. A worker records them by
// name, the page takes them in place of its own work. A step without a
// recorded result is computed as usual, so nothing depends on the worker.
let tape = null, depth = 0

/** Runs `build` while every slow step is written down. Returns its result and the steps. */
export function record(build) {
  const steps = new Map(), previous = tape, level = depth
  tape = { steps, write: true }
  depth = 0
  try { return { result: build(), steps } }
  finally { tape = previous; depth = level }
}

/** Runs `build` with recorded steps. Each result is handed over once, in the order it was made. */
export function replay(steps, build) {
  const previous = tape, level = depth
  tape = { steps, write: false }
  depth = 0
  try { return build() }
  finally { tape = previous; depth = level }
}

export function take(name) {
  if (tape && !tape.write) return tape.steps.get(name)?.shift()
}

export function store(name, value) {
  if (!tape?.write || depth) return
  // A ground may go on writing into its arrays, so keep them as they are now.
  value = structuredClone(value)
  const list = tape.steps.get(name)
  if (list) list.push(value)
  else tape.steps.set(name, [value])
}

export function step(name, make) {
  const ready = take(name)
  if (ready !== undefined) return ready
  depth++
  let value
  try { value = make() } finally { depth-- }
  store(name, value)
  return value
}
