/**
 * A restart of RollHook looks like this from outside: while it drains it answers
 * 503 with Retry-After, then its proxy answers 404 until the new container is
 * healthy. Neither answer comes from work that was started, so both requests
 * that open a deploy are sent again.
 */

const RESTART_STATUSES = new Set([404, 503])
const RESTART_WINDOW_MS = 60_000
const DEFAULT_WAIT_MS = 5000
const NETWORK_ATTEMPTS = 3
const NETWORK_BACKOFF_MS = 1000

export interface Clock {
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  info?: (message: string) => void
}

const realSleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Repeat a request answered with 503 or 404, after its Retry-After or 5 s, for
 * at most 60 s. The last answer is returned as it came. A thrown error is not
 * caught: after a cut connection the server may have acted already.
 */
export async function whileRestarting(request: () => Promise<Response>, clock: Clock = {}): Promise<Response> {
  const { sleep = realSleep, now = Date.now, info = () => {} } = clock
  const deadline = now() + RESTART_WINDOW_MS

  while (true) {
    const res = await request()
    if (!RESTART_STATUSES.has(res.status))
      return res

    const retryAfter = Number(res.headers.get('retry-after'))
    const waitMs = retryAfter > 0 ? retryAfter * 1000 : DEFAULT_WAIT_MS
    if (now() + waitMs > deadline)
      return res

    info(`RollHook answered ${res.status}, it may be restarting. Asking again in ${waitMs / 1000} s...`)
    await res.body?.cancel()
    await sleep(waitMs)
  }
}

/**
 * POST /auth/token. Asking twice only mints a second credential, so a network
 * error is repeated as well.
 */
export function requestToken(params: Clock & {
  url: string
  oidcToken: string
  imageName: string
  fetchFn?: typeof fetch
}): Promise<Response> {
  const { url, oidcToken, imageName, fetchFn = fetch, ...clock } = params
  const sleep = clock.sleep ?? realSleep

  const post = async (): Promise<Response> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fetchFn(`${url}/auth/token`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${oidcToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_name: imageName }),
        })
      }
      catch (err) {
        if (attempt === NETWORK_ATTEMPTS)
          throw err
        await sleep(NETWORK_BACKOFF_MS)
      }
    }
  }

  return whileRestarting(post, clock)
}
