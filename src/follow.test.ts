import assert from 'node:assert/strict'
import { test } from 'node:test'
import { followJob } from './follow.ts'

/**
 * Follows a job that is running at the first status request and done at the
 * next. A tick of the fake clock is counted; `ticking: false` never lets one
 * pass, so only the end of the stream can bring the second request.
 */
async function follow(streams: string[], { ticking }: { ticking: boolean }) {
  const requests = { logs: 0, status: 0 }
  const printed: string[] = []
  let ticks = 0

  const job = await followJob({
    baseUrl: 'https://rollhook.example.com',
    headers: {},
    jobId: 'job-1',
    timeoutMs: 60_000,
    info: message => printed.push(message),
    warning: message => assert.fail(message),
    debug: () => {},
    now: () => 0,
    sleep: (_ms, wake) => {
      if (!ticking)
        return wake!.then(() => true)
      ticks++
      return Promise.resolve(false)
    },
    fetchFn: (async (input: string | URL | Request) => {
      if (String(input).endsWith('/logs'))
        return new Response(streams[requests.logs++])
      const status = requests.status++ === 0 ? 'running' : 'success'
      return new Response(JSON.stringify({ id: 'job-1', status }))
    }) as typeof fetch,
  })

  return { job, requests, ticks, printed: printed.filter(line => line.startsWith('[')) }
}

test('[DONE] ends the stream, is not printed and brings the next status request at once', async () => {
  const run = await follow(['data: [a]\n\n: keep-alive\n\ndata: [b]\n\ndata: [DONE]\n\n'], { ticking: false })

  assert.equal(run.job.status, 'success')
  assert.deepEqual(run.requests, { logs: 1, status: 2 })
  assert.equal(run.ticks, 0)
  assert.deepEqual(run.printed, ['[a]', '[b]'])
})

test('a stream cut before [DONE] is loaded once more, printing only what is new', async () => {
  const run = await follow(['data: [a]\n\n', 'data: [a]\n\ndata: [b]\n\ndata: [DONE]\n\n'], { ticking: true })

  assert.equal(run.job.status, 'success')
  assert.deepEqual(run.requests, { logs: 2, status: 2 })
  assert.equal(run.ticks, 1)
  assert.deepEqual(run.printed, ['[a]', '[b]'])
})
