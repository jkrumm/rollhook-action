import assert from 'node:assert/strict'
import { test } from 'node:test'
import { triggerDeploy } from './commit.ts'
import { requestToken } from './restart.ts'

/** Answers the statuses in order, the last one repeating, on a fake clock that only sleeping moves. */
function fakeServer(answers: (number | Error)[], retryAfter?: string) {
  let time = 0
  let calls = 0
  const fetchFn = (async () => {
    const answer = answers[Math.min(calls++, answers.length - 1)]
    if (answer instanceof Error)
      throw answer
    const headers: Record<string, string> = answer === 503 && retryAfter ? { 'Retry-After': retryAfter } : {}
    const body = answer === 200 ? '{"job_id":"job-1","secret":"s"}' : 'server is shutting down, try again shortly'
    return new Response(body, { status: answer, headers })
  }) as typeof fetch
  const clock = { sleep: async (ms: number) => { time += ms }, now: () => time }
  return { fetchFn, clock, calls: () => calls, time: () => time }
}

const deploy = { url: 'https://rollhook.example.com', headers: {}, imageTag: 'myapp:abc123' }
const auth = { url: 'https://rollhook.example.com', oidcToken: 'oidc', imageName: 'myapp' }

test('a 503 and a 404 are asked again, after Retry-After or 5 s', async () => {
  const forDeploy = fakeServer([503, 404, 200], '10')
  const deployed = await triggerDeploy({ ...deploy, fetchFn: forDeploy.fetchFn, ...forDeploy.clock })
  assert.deepEqual(await deployed.json(), { job_id: 'job-1', secret: 's' })
  assert.equal(forDeploy.calls(), 3)
  assert.equal(forDeploy.time(), 15_000)

  const forToken = fakeServer([503, 404, 200])
  const token = await requestToken({ ...auth, fetchFn: forToken.fetchFn, ...forToken.clock })
  assert.equal(token.status, 200)
  assert.equal(forToken.calls(), 3)
})

test('after 60 s of 503 the server\'s answer is returned', async () => {
  const server = fakeServer([503], '10')
  const res = await triggerDeploy({ ...deploy, fetchFn: server.fetchFn, ...server.clock })

  assert.equal(res.status, 503)
  assert.equal(await res.text(), 'server is shutting down, try again shortly')
  assert.equal(server.time(), 60_000)
  assert.equal(server.calls(), 7)
})

test('a network error is not repeated on /deploy, and is on /auth/token', async () => {
  const forDeploy = fakeServer([new Error('socket hang up')])
  await assert.rejects(triggerDeploy({ ...deploy, fetchFn: forDeploy.fetchFn, ...forDeploy.clock }), /socket hang up/)
  assert.equal(forDeploy.calls(), 1)

  const forToken = fakeServer([new Error('fetch failed')])
  await assert.rejects(requestToken({ ...auth, fetchFn: forToken.fetchFn, ...forToken.clock }), /fetch failed/)
  assert.equal(forToken.calls(), 3)
})
