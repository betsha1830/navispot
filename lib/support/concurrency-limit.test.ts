import { describe, expect, it } from 'vitest'
import { createConcurrencyLimiter } from './concurrency-limit'

interface Deferred {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
}

const createDeferred = (): Deferred => {
  let resolve: () => void = () => undefined
  let reject: (error: Error) => void = () => undefined
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })

  return { promise, resolve, reject }
}

const flushMicrotasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('createConcurrencyLimiter', () => {
  it('never runs more tasks at once than the limit', async () => {
    const limit = createConcurrencyLimiter(6)
    const deferreds = Array.from({ length: 20 }, createDeferred)
    let running = 0
    let highestRunning = 0

    const tasks = deferreds.map((deferred) =>
      limit(async (): Promise<void> => {
        running += 1
        highestRunning = Math.max(highestRunning, running)
        await deferred.promise
        running -= 1
      }),
    )
    for (const deferred of deferreds) {
      await flushMicrotasks()
      deferred.resolve()
    }
    await Promise.all(tasks)

    expect(highestRunning).toBe(6)
  })

  it('starts a waiting task when a running one finishes', async () => {
    const limit = createConcurrencyLimiter(1)
    const first = createDeferred()
    const started: string[] = []

    void limit(async (): Promise<void> => {
      started.push('first')
      await first.promise
    })
    const second = limit(async (): Promise<void> => void started.push('second'))
    await flushMicrotasks()
    const startedBeforeFirstFinished = [...started]
    first.resolve()
    await second

    expect([startedBeforeFirstFinished, started]).toEqual([['first'], ['first', 'second']])
  })

  it('frees the slot of a task that rejects', async () => {
    const limit = createConcurrencyLimiter(1)

    await expect(limit(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')

    await expect(limit(async (): Promise<string> => 'ran')).resolves.toBe('ran')
  })

  it('returns the value of the task', async () => {
    const limit = createConcurrencyLimiter(2)

    await expect(limit(async (): Promise<number> => 42)).resolves.toBe(42)
  })
})
