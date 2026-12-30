import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { Clock } from './restart.ts'
import { whileRestarting } from './restart.ts'
import { text } from './text.ts'

/** The `commit` object of POST /deploy. */
export interface Commit {
  sha: string
  message?: string
  author?: string
  url?: string
}

interface PushEvent {
  head_commit?: {
    id?: unknown
    message?: unknown
    url?: unknown
    author?: { name?: unknown } | null
  } | null
}

function firstLine(value: unknown): string | undefined {
  return text(text(value)?.split(/[\r\n]/)[0])
}

function commitUrl(env: NodeJS.ProcessEnv, sha: string): string | undefined {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository } = env
  return server && repository ? `${server}/${repository}/commit/${sha}` : undefined
}

function checkedOutCommit(env: NodeJS.ProcessEnv, cwd: string): Commit | undefined {
  let output: string
  try {
    output = execFileSync('git', ['log', '-1', '--no-show-signature', '--format=%H%x00%an%x00%B'], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    })
  }
  catch {
    // No git or no checkout: the caller names the commit from the GITHUB_ variables.
    return undefined
  }
  const [sha, author, message] = output.split('\0')
  return { sha, message: firstLine(message), author: text(author), url: commitUrl(env, sha) }
}

/**
 * The commit this run deploys, for RollHook to show with the job. It only
 * describes the deploy, so it never throws: without a readable event file
 * there is no commit.
 */
export function readCommit(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Commit | undefined {
  let event: PushEvent
  try {
    event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? '', 'utf8'))
  }
  catch {
    return undefined
  }
  if (typeof event !== 'object' || event === null || Array.isArray(event))
    return undefined

  const head = env.GITHUB_EVENT_NAME === 'push' ? event.head_commit : undefined
  const headSha = text(head?.id)
  if (head && headSha)
    return { sha: headSha, message: firstLine(head.message), author: text(head.author?.name), url: text(head.url) }

  const checkedOut = checkedOutCommit(env, cwd)
  if (checkedOut)
    return checkedOut

  const sha = text(env.GITHUB_SHA)
  return sha ? { sha, url: commitUrl(env, sha) } : undefined
}

/**
 * POST /deploy with the commit, again while RollHook restarts. A server from before the field answers 422 to
 * an unknown body field and creates no job, so the deploy is sent once more
 * without it.
 */
export async function triggerDeploy(params: Clock & {
  url: string
  headers: Record<string, string>
  imageTag: string
  commit?: Commit
  fetchFn?: typeof fetch
}): Promise<Response> {
  const { url, headers, imageTag, commit, fetchFn = fetch, ...clock } = params
  const post = (body: { image_tag: string, commit?: Commit }): Promise<Response> =>
    whileRestarting(() => fetchFn(`${url}/deploy?async=true`, { method: 'POST', headers, body: JSON.stringify(body) }), clock)

  const res = await post({ image_tag: imageTag, commit })
  if (res.status !== 422 || !commit)
    return res
  return post({ image_tag: imageTag })
}
