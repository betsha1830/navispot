export type ConcurrencyLimiter = <T>(task: () => Promise<T>) => Promise<T>

/**
 * Creates a limiter that runs at most `limit` tasks at once. Further tasks wait in arrival
 * order and start as earlier ones settle, whether they resolve or reject.
 */
export const createConcurrencyLimiter = (limit: number): ConcurrencyLimiter => {
  const waiting: (() => void)[] = []
  let running = 0

  const release = (): void => {
    running -= 1
    waiting.shift()?.()
  }

  const acquire = (): Promise<void> => {
    if (running < limit) {
      running += 1

      return Promise.resolve()
    }

    return new Promise((resolve) => {
      waiting.push((): void => {
        running += 1
        resolve()
      })
    })
  }

  return async <T>(task: () => Promise<T>): Promise<T> => {
    await acquire()
    try {
      return await task()
    } finally {
      release()
    }
  }
}
