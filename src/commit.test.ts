import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { readCommit, triggerDeploy } from './commit.ts'

const dirs: string[] = []
after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })))

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rollhook-commit-'))
  dirs.push(dir)
  return dir
}

/** The environment of a run whose event file holds `event`. */
function runEnv(eventName: string, event: unknown): NodeJS.ProcessEnv {
  const eventPath = join(tempDir(), 'event.json')
  writeFileSync(eventPath, typeof event === 'string' ? event : JSON.stringify(event))
  return {
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GITHUB_EVENT_NAME: eventName,
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_SHA: 'abc123',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'myorg/myapp',
  }
}

/** A repository with one commit, and that commit's hash. */
function checkout(env: NodeJS.ProcessEnv, message: string): { cwd: string, sha: string } {
  const cwd = tempDir()
  const git = (...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  git('init', '--quiet')
  git('-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '--quiet', '--allow-empty', '-m', message)
  return { cwd, sha: git('rev-parse', 'HEAD') }
}

test('a push event names the head commit by its first line', () => {
  const env = runEnv('push', {
    head_commit: {
      id: 'f00d',
      message: 'fix: the login button\n\nA longer story.',
      url: 'https://github.com/myorg/myapp/commit/f00d',
      author: { name: 'Ada', email: 'ada@example.com' },
    },
  })

  assert.deepEqual(readCommit(env, tempDir()), {
    sha: 'f00d',
    message: 'fix: the login button',
    author: 'Ada',
    url: 'https://github.com/myorg/myapp/commit/f00d',
  })
})

test('a workflow_dispatch with a checkout names the checked-out commit', () => {
  const env = runEnv('workflow_dispatch', { inputs: {} })
  const { cwd, sha } = checkout(env, 'feat: dark mode\n\nWith a body.')

  assert.deepEqual(readCommit(env, cwd), {
    sha,
    message: 'feat: dark mode',
    author: 'Ada',
    url: `https://github.com/myorg/myapp/commit/${sha}`,
  })
})

test('a workflow_dispatch without a checkout sends sha and url only', () => {
  const env = runEnv('workflow_dispatch', { inputs: {} })

  assert.deepEqual(readCommit(env, tempDir()), {
    sha: 'abc123',
    url: 'https://github.com/myorg/myapp/commit/abc123',
  })
})

test('a broken or missing event file means no commit', () => {
  for (const content of ['{ not json', 'null', '[]', '"push"'])
    assert.equal(readCommit(runEnv('push', content), tempDir()), undefined, content)

  const env = runEnv('push', {})
  assert.equal(readCommit({ ...env, GITHUB_EVENT_PATH: join(tempDir(), 'gone.json') }, tempDir()), undefined)
  assert.equal(readCommit({ ...env, GITHUB_EVENT_PATH: undefined }, tempDir()), undefined)
})

/** A server that answers the given statuses in turn and records each body. */
function fakeServer(...statuses: number[]): { fetchFn: typeof fetch, bodies: unknown[] } {
  const bodies: unknown[] = []
  const fetchFn = (async (_input: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)))
    return new Response('{}', { status: statuses[bodies.length - 1] })
  }) as typeof fetch
  return { fetchFn, bodies }
}

const deploy = { url: 'https://rollhook.example.com', headers: {}, imageTag: 'myapp:abc123' }
const commit = { sha: 'abc123', message: 'fix: it' }

test('a server that answers 422 takes the second try without the commit', async () => {
  const { fetchFn, bodies } = fakeServer(422, 200)

  const res = await triggerDeploy({ ...deploy, commit, fetchFn })

  assert.equal(res.status, 200)
  assert.deepEqual(bodies, [{ image_tag: 'myapp:abc123', commit }, { image_tag: 'myapp:abc123' }])
})

test('the deploy is sent once when the server takes it or fails for another reason', async () => {
  for (const status of [200, 403, 502]) {
    const { fetchFn, bodies } = fakeServer(status)
    assert.equal((await triggerDeploy({ ...deploy, commit, fetchFn })).status, status)
    assert.equal(bodies.length, 1)
  }

  const { fetchFn, bodies } = fakeServer(422)
  assert.equal((await triggerDeploy({ ...deploy, fetchFn })).status, 422)
  assert.equal(bodies.length, 1)
})
