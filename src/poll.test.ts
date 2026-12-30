import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pollUntilDone } from './poll.ts'

type Answer = { status: number, body: unknown } | Error

/** Polls against the given answers, the last one repeating, on a fake clock that only sleeping moves. */
function poll(answers: Answer[], timeoutMs = 60_000) {
  let clock = 0
  let calls = 0
  const warnings: string[] = []
  const signals: unknown[] = []
  const result = pollUntilDone({
    baseUrl: 'https://rollhook.example.com',
    headers: {},
    jobId: 'job-1',
    timeoutMs,
    info: () => {},
    warning: message => warnings.push(message),
    now: () => clock,
    sleep: async (ms) => { clock += ms
      return false
    },
    fetchFn: (async (_input: string | URL | Request, init?: RequestInit) => {
      signals.push(init?.signal)
      const answer = answers[Math.min(calls++, answers.length - 1)]
      if (answer instanceof Error)
        throw answer
      const body = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)
      return new Response(body, { status: answer.status })
    }) as typeof fetch,
  })
  return { result, warnings, signals, calls: () => calls }
}

const job = (status: string): Answer => ({ status: 200, body: { id: 'job-1', status } })

test('returns a job that ends done, each request with its own time limit', async () => {
  const { result, signals } = poll([job('queued'), job('running'), job('success')])

  assert.equal((await result).status, 'success')
  assert.equal(signals.length, 3)
  assert.ok(signals.every(signal => signal instanceof AbortSignal))
  assert.equal(new Set(signals).size, 3)
})

test('returns a job that ends failed', async () => {
  const { result } = poll([job('running'), job('failed')])

  assert.equal((await result).status, 'failed')
})

test('retries a 404, a network error, another 403 and an unreadable body', async () => {
  const { result, warnings } = poll([
    { status: 404, body: '404 page not found' },
    new Error('fetch failed'),
    { status: 403, body: 'Forbidden by proxy' },
    { status: 200, body: '<html>' },
    job('success'),
  ])

  assert.equal((await result).status, 'success')
  assert.equal(warnings.length, 4)
  assert.match(warnings[0], /returned 404: 404 page not found/)
})

test('ends at once on an expired deploy token', async () => {
  const { result, calls } = poll([
    job('running'),
    { status: 403, body: { title: 'Forbidden', status: 403, detail: 'invalid or expired deploy token' } },
  ])

  await assert.rejects(result, /deploy token expired.*job job-1, last status: running, last error: GET \/jobs\/job-1 returned 403.*\n.*may still finish/)
  assert.equal(calls(), 2)
})

test('the timeout names the job, its last status and last error', async () => {
  const { result } = poll([job('running'), { status: 502, body: 'Bad Gateway' }], 6000)

  await assert.rejects(result, {
    message: 'Timed out after 6s (job job-1, last status: running, last error: GET /jobs/job-1 returned 502: Bad Gateway).\n'
      + 'The job may still finish on the server. No Cloudflare cache was purged.',
  })
})
