import type { Job } from './poll.ts'
import { pollUntilDone } from './poll.ts'

const DONE = '[DONE]'
const CATCHUP_IDLE_MS = 10_000

interface LogParams {
  baseUrl: string
  headers: Record<string, string>
  jobId: string
  info: (message: string) => void
  warning: (message: string) => void
  debug: (message: string) => void
  fetchFn?: typeof fetch
}

/** Read an SSE body and hand over each data line until it ends. True when it ended with [DONE]. */
async function readData(body: ReadableStream<Uint8Array>, onData: (data: string) => void, onChunk?: () => void): Promise<boolean> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done)
        return false
      onChunk?.()
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data: '))
          continue
        const data = line.slice(6).replace(/\r$/, '')
        if (data === DONE)
          return true
        onData(data)
      }
    }
  }
  finally {
    reader.cancel().catch(() => {})
  }
}

/**
 * Print the job's log. RollHook streams it until the job ends and then sends
 * [DONE]. A stream that ends without it (cut connection, restart, job not yet
 * visible) leaves lines unread: once the poll has ended (signal), the log is
 * loaded once more and the lines not yet shown are printed.
 */
async function streamLog(params: LogParams & { signal: AbortSignal, onDone: () => void }): Promise<void> {
  const { baseUrl, headers, jobId, signal, onDone, info, warning, debug, fetchFn = fetch } = params
  const url = `${baseUrl}/jobs/${jobId}/logs`
  let linesShown = 0

  try {
    const res = await fetchFn(url, { headers, signal })
    if (res.ok && res.body) {
      const complete = await readData(res.body, (data) => {
        info(data)
        linesShown++
      })
      if (complete) {
        onDone()
        return
      }
    }
    else {
      debug(`SSE stream returned ${res.status}`)
    }
  }
  catch (err) {
    // AbortError: the poll ended first. No log error ever fails the action.
    if ((err as Error).name !== 'AbortError')
      warning(`SSE stream error: ${(err as Error).message}`)
  }

  // The log is complete only once the job has ended, which the poll says.
  if (!signal.aborted)
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))

  // A job that has not ended (the poll gave up) keeps its stream open: stop when it falls silent.
  const catchup = new AbortController()
  let idle = setTimeout(() => catchup.abort(), CATCHUP_IDLE_MS)

  try {
    const res = await fetchFn(url, { headers, signal: catchup.signal })
    if (!res.ok || !res.body) {
      // A job can fail before it has a log file.
      debug(`Catchup fetch returned ${res.status}`)
      return
    }

    // The log file is append-only, so the position of a line identifies it.
    let index = 0
    await readData(
      res.body,
      (data) => {
        if (index++ >= linesShown)
          info(data)
      },
      () => {
        clearTimeout(idle)
        idle = setTimeout(() => catchup.abort(), CATCHUP_IDLE_MS)
      },
    )
  }
  catch (err) {
    if ((err as Error).name !== 'AbortError')
      warning(`Catchup fetch error: ${(err as Error).message}`)
  }
  finally {
    clearTimeout(idle)
  }
}

/**
 * Print the job's log and wait for the job to end. The end of the stream makes
 * the poll ask at once, but only the job's status says how it ended.
 */
export async function followJob(params: LogParams & {
  timeoutMs: number
  sleep?: (ms: number, wake?: Promise<void>) => Promise<boolean>
  now?: () => number
}): Promise<Job> {
  const ended = new AbortController()
  let onDone = (): void => {}
  const wake = new Promise<void>((resolve) => { onDone = resolve })

  const log = streamLog({ ...params, signal: ended.signal, onDone })
  try {
    return await pollUntilDone({ ...params, wake })
  }
  finally {
    ended.abort()
    await log
  }
}
