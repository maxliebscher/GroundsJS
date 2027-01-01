// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Exercise both sides of postMessage, including buffer detachment, in the
// same process. No browser, renderer, worker thread or local clock is used.
import { serveSoil } from '../../examples/soil-worker.js'

export function soilChannel(clock) {
  const scope = {
    postMessage(data,options) {
      const copy = structuredClone(data,options)
      channel.transfers = options?.transfer.length
      channel.detached = options?.transfer.every(buffer=>!buffer.byteLength)
      queueMicrotask(()=>channel.onmessage({data:copy}))
    }
  }
  const channel = {
    postMessage(data) {
      const copy = structuredClone(data)
      queueMicrotask(()=>scope.onmessage({data:copy}))
    },
    terminate() { channel.ended = true }
  }
  serveSoil(scope,clock)
  return channel
}
