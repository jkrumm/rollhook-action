import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failureMessage } from './failure.ts'

test('a failed job from an older server keeps the message it always had', () => {
  assert.equal(failureMessage({ error: 'Deployment failed' }), 'Deployment failed')
  assert.equal(failureMessage({ error: 'Job timed out' }), 'Job timed out')
  assert.equal(failureMessage({}), 'Deployment failed')
})

test('a job with a failure and a trace names the kind, the hint and the trace', () => {
  assert.equal(
    failureMessage({
      error: 'Deployment failed',
      failure: { kind: 'unhealthy', message: 'container did not become healthy', hint: 'Fix the health endpoint of the app.' },
      trace_id: '4bf92f3577b34da6a3ce929d0e0e4736',
    }),
    'Deployment failed\nkind: unhealthy\nhint: Fix the health endpoint of the app.\ntrace: 4bf92f3577b34da6a3ce929d0e0e4736',
  )
})

test('only the fields the server sent are named, in the same order', () => {
  assert.equal(
    failureMessage({ error: 'Deployment failed', failure: { kind: 'pull_failed' } }),
    'Deployment failed\nkind: pull_failed',
  )
  assert.equal(
    failureMessage({ error: 'Deployment failed', trace_id: 'abc' }),
    'Deployment failed\ntrace: abc',
  )
  assert.equal(
    failureMessage({ error: 'Deployment failed', failure: { kind: 'exited', hint: 'Read the container log.' } }),
    'Deployment failed\nkind: exited\nhint: Read the container log.',
  )
})

test('blank or non-text fields are treated as absent', () => {
  assert.equal(
    failureMessage({
      error: 'Deployment failed',
      failure: { kind: '  ', hint: '' },
      trace_id: '',
    }),
    'Deployment failed',
  )
})
