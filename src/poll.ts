import type { JobFailure } from './failure.ts'
import { text } from './text.ts'

export interface Job {
  id: string
  app: string
  status: 'queued' | 'running' | 'success' | 'failed'
  image_tag: string
  error?: string
  failure?: JobFailure
  trace_id?: string
  created_at: string
  updated_at: string
}

const TERMINAL_STATES = new Set(['success', 'failed'])
const POLL_INTERVAL_MS = 3000
const REQUEST_TIMEOUT_MS = 10_000
const EXPIRED_TOKEN = 'invalid or expired deploy token'

/** Wait for ms, or less when wake resolves first; true then. The timer is cleared so it cannot hold the process open. */
function sleepUnlessWoken(ms: number, wake?: Promise<void>): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms, false)
    wake?.then(() => {
      clearTimeout(timer)
      resolve(true)
    })
  })
}

/**
 * Poll GET /jobs/:id until the job reaches a terminal state.
 *
 * A failed poll is retried until the deadline, to survive a restart of RollHook
 * or its proxy (which answers 404 meanwhile). Only an expired deploy token ends
 * it early: no later poll can succeed. Giving up says nothing about the job,
 * so the error names what is known about it.
 */
export async function pollUntilDone(params: {
  baseUrl: string
  headers: Record<string, string>
  jobId: string
  timeoutMs: number
  info: (message: string) => void
  warning: (message: string) => void
  fetchFn?: typeof fetch
  /** Resolves when the job has probably ended: the next poll does not wait for its tick. Counts once. */
  wake?: Promise<void>
  sleep?: (ms: number, wake?: Promise<void>) => Promise<boolean>
  now?: () => number
}): Promise<Job> {
  const {
    baseUrl,
    headers,
    jobId,
    timeoutMs,
    info,
    warning,
    fetchFn = fetch,
    sleep = sleepUnlessWoken,
    now = Date.now,
  } = params
  const deadline = now() + timeoutMs
  let wake = params.wake
  let lastStatus: string | null = null
  let lastError: string | null = null

  const giveUp = (reason: string): Error => new Error(
    `${reason} (job ${jobId}, last status: ${lastStatus ?? 'never read'}, last error: ${lastError ?? 'none'}).\n`
    + 'The job may still finish on the server. No Cloudflare cache was purged.',
  )

  while (true) {
    let job: Job | undefined
    let tokenExpired = false

    try {
      const res = await fetchFn(`${baseUrl}/jobs/${jobId}`, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      if (res.ok) {
        job = await res.json() as Job
      }
      else {
        const body = (await res.text()).trim()
        tokenExpired = res.status === 403 && body.includes(EXPIRED_TOKEN)
        // A proxy's error page can be long; the first line's start says enough.
        const detail = text(body.split('\n')[0]?.slice(0, 200))
        lastError = `GET /jobs/${jobId} returned ${res.status}${detail ? `: ${detail}` : ''}`
        warning(`Poll error: ${lastError}`)
      }
    }
    catch (err) {
      lastError = (err as Error).message
      warning(`Poll error: ${lastError}`)
    }

    if (tokenExpired)
      throw giveUp('The deploy token expired before the job ended')

    if (job) {
      if (job.status !== lastStatus) {
        lastStatus = job.status
        if (job.status === 'queued')
          info('Waiting in queue...')
        else if (job.status === 'running')
          info('Deployment running...')
      }
      if (TERMINAL_STATES.has(job.status))
        return job
    }

    if (now() > deadline)
      throw giveUp(`Timed out after ${Math.round(timeoutMs / 1000)}s`)

    if (await sleep(POLL_INTERVAL_MS, wake))
      wake = undefined
  }
}
