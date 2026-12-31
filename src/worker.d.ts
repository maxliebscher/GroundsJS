// SPDX-License-Identifier: Apache-2.0
/** Results of the slow steps of one ground, by name. They can be used once. */
export type GroundSteps = Map<string, unknown[]>
type Ground = { dispose(): void }

/** Builds a ground, keeps the results of its slow steps and drops the rest. */
export function bakeGround<O>(create: (options: O) => Ground, options: O): GroundSteps
/** Builds a ground from the steps of `bakeGround`. */
export function buildGround<O, G extends Ground>(create: (options: O) => G, options: O, steps?: GroundSteps): G
/** Call this in a module worker. */
export function serveGround<O, I = unknown>(create: (options: O) => Ground, describe: (input: I) => O | Promise<O>,
  scope?: { onmessage: unknown, postMessage(message: unknown, options?: { transfer: ArrayBuffer[] }): void }): void

export interface LoadGroundOptions<I> {
  /** For example `() => new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module' })`. */
  createWorker(): Worker
  /** Plain data for `describe`, on the page and in the worker. */
  input?: I
  /** Called if the page has to do the work itself. */
  onFallback?(error: Error): void
}
/** Builds a ground on the page from steps worked out in a worker, or without it if the worker fails. */
export function loadGround<O, G extends Ground, I = unknown>(create: (options: O) => G,
  describe: (input: I) => O | Promise<O>, options: LoadGroundOptions<I>): Promise<G>
