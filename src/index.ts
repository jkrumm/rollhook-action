import type { PurgeFailure } from './cloudflare.ts'
import * as core from '@actions/core'
import * as exec from '@actions/exec'
import { describeFailureHint, formatCloudflareErrors, parsePurgeHosts, purgeCloudflareCache } from './cloudflare.ts'
import { readCommit, triggerDeploy } from './commit.ts'
import { failureMessage } from './failure.ts'
import { followJob } from './follow.ts'
import { requestToken } from './restart.ts'

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
 * Pull the human-readable message out of a RollHook error response.
 * RollHook serves RFC 7807-shaped bodies ({ title, detail, status }); anything
 * else (plain text, proxy error pages) falls back to the raw body.
 */
function responseDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { detail?: unknown, error?: unknown, title?: unknown }
    for (const candidate of [parsed.detail, parsed.error, parsed.title]) {
      if (typeof candidate === 'string' && candidate.trim())
        return candidate.trim()
    }
  }
  catch {
    // Not JSON — fall through to the raw body.
  }
  return body.trim()
}

/**
 * Map a failed RollHook response to a one-line verdict that says who has to act.
 *
 * The status code decides the class; the detail string only refines the wording,
 * since it is prose and may be reworded upstream. Returns null when nothing is
 * recognised — the caller then reports status + body alone.
 */
function diagnoseFailure(status: number, detail: string): string | null {
  // 503 is not one class: /auth/token uses it for an unreachable Docker daemon,
  // /deploy uses it for ordinary queue backpressure. Only assert a host-side
  // fault when the response actually says so — a wrong verdict here points the
  // reader at a healthy socket proxy.
  if (status === 503) {
    if (/cannot reach the docker daemon/i.test(detail)) {
      return 'RollHook cannot reach the Docker daemon — this is a host-side fault on the deploy target, '
        + 'not a problem with this workflow. Check the Docker socket / socket proxy on the host.'
    }
    if (/server busy|try again later/i.test(detail))
      return 'RollHook is busy with another deploy — transient backpressure, not a fault. Re-run this job.'
    if (/request cancelled/i.test(detail))
      return 'RollHook cancelled the request — usually a restart or shutdown mid-deploy. Re-run this job.'
    return 'RollHook returned 503 — the server is unavailable or restarting.'
  }

  if (status === 403) {
    if (/service not found/i.test(detail)) {
      return 'RollHook has no running container matching this image — start the app on the host before '
        + 'deploying, and check its rollhook.allowed_repos label.'
    }
    // Other 403s already name the offending repo or ref; pass them through.
    return detail ? `RollHook denied authorization: ${detail}` : 'RollHook denied authorization for this workflow.'
  }

  // Older RollHook servers (before the 503 daemon contract) surface an
  // unreachable Docker daemon as a generic discovery failure.
  if (status === 500 && /service discovery failed/i.test(detail)) {
    return 'RollHook could not discover the running service — usually a host-side Docker fault. '
      + 'Check the Docker socket / socket proxy on the host.'
  }

  return null
}

/**
 * Fail the action with a diagnosed verdict on top and the raw status + body
 * underneath — in the annotation and in the job summary. The verdict is an
 * addition, never a replacement: the server's own response is always shown.
 */
async function failRequest(label: string, res: Response): Promise<void> {
  const body = await res.text()
  const verdict = diagnoseFailure(res.status, responseDetail(body))
  const raw = `${label} failed (${res.status}): ${body.trim() || '<empty response body>'}`

  core.setFailed(verdict ? `${verdict}\n\n${raw}` : raw)

  // Summary writes need GITHUB_STEP_SUMMARY; never let a missing one mask the failure.
  await core.summary
    .addHeading('RollHook Deployment Failed')
    .addRaw(verdict ?? `${label} returned HTTP ${res.status}.`, true)
    .addCodeBlock(raw)
    .write()
    .catch((err: Error) => core.debug(`Could not write job summary: ${err.message}`))
}

/**
 * Report the Cloudflare purge outcome: per-host/per-zone log lines, one job
 * summary table (Host | Zone | Result), and — on any failure — the existing
 * "deploy succeeded but cache wasn't purged" verdict with specific hints and
 * the raw Cloudflare errors underneath. The deploy itself already succeeded,
 * so a purge failure never fails it — only this action run.
 */
async function reportCloudflarePurge(params: {
  hosts: string[]
  resolutions: { host: string, zone: { name: string } | null }[]
  succeeded: { zone: { id: string, name: string }, hosts: string[] }[]
  failures: PurgeFailure[]
}): Promise<void> {
  for (const { host, zone } of params.resolutions) {
    if (zone)
      core.info(`Resolved ${host} → zone ${zone.name}`)
  }
  for (const group of params.succeeded)
    core.info(`Purged ${group.hosts.length} host(s) in zone ${group.zone.name}: ${group.hosts.join(', ')}`)

  const zoneNameByHost = new Map<string, string>()
  for (const { host, zone } of params.resolutions) {
    if (zone)
      zoneNameByHost.set(host, zone.name)
  }

  const resultByHost = new Map<string, string>()
  for (const group of params.succeeded) {
    for (const host of group.hosts)
      resultByHost.set(host, 'Purged')
  }
  for (const failure of params.failures) {
    const hint = describeFailureHint(failure) ?? formatCloudflareErrors(failure.errors)
    for (const host of failure.hosts)
      resultByHost.set(host, `Failed: ${hint}`)
  }

  const rows: [string, string, string][] = params.hosts.map(host => [
    host,
    zoneNameByHost.get(host) ?? '—',
    resultByHost.get(host) ?? '—',
  ])

  const summary = core.summary
    .addHeading('Cloudflare Cache Purge')
    .addTable([
      [{ data: 'Host', header: true }, { data: 'Zone', header: true }, { data: 'Result', header: true }],
      ...rows,
    ])

  if (params.failures.length > 0) {
    const headline = 'Deployment succeeded, but the Cloudflare edge cache was not purged — stale content may be live.'
    const blocks = params.failures.map((failure) => {
      const hint = describeFailureHint(failure)
      const raw = `${failure.reason}: ${formatCloudflareErrors(failure.errors)}`
      return hint ? `${hint}\n\n${raw}` : raw
    })

    core.setFailed(`${headline}\n\n${blocks.join('\n\n')}`)
    summary.addRaw(headline, true).addCodeBlock(blocks.join('\n\n'))
  }

  await summary.write().catch((err: Error) => core.debug(`Could not write job summary: ${err.message}`))
}

/**
 * Exchange a fresh OIDC token for a registry credential and a deploy token
 * (field `secret`). They expire 15 and 30 minutes after this call, so it runs
 * again after a build. Returns null once it has failed the action.
 */
async function authenticate(url: string, imageName: string): Promise<{ registryToken: string, secret: string } | null> {
  // The audience is the RollHook server URL so the server can verify it.
  // Requires `permissions: id-token: write` in the calling workflow.
  let oidcToken: string
  try {
    oidcToken = await core.getIDToken(url)
  }
  catch (e) {
    core.setFailed(
      `Failed to get OIDC token. Ensure your workflow has:\n  permissions:\n    id-token: write\n\nError: ${(e as Error).message}`,
    )
    return null
  }

  core.info('Authenticating with RollHook...')
  const tokenRes = await requestToken({ url, oidcToken, imageName, info: core.info })
  if (!tokenRes.ok) {
    await failRequest('POST /auth/token', tokenRes)
    return null
  }
  const authBody = await tokenRes.json() as { token?: string, secret?: string }
  // Both are live credentials: mask them before anything else can print them.
  if (authBody.token)
    core.setSecret(authBody.token)
  if (authBody.secret)
    core.setSecret(authBody.secret)
  if (!authBody.token || !authBody.secret) {
    core.setFailed(`POST /auth/token returned incomplete response (missing token or secret)`)
    return null
  }
  return { registryToken: authBody.token, secret: authBody.secret }
}

async function run(): Promise<void> {
  const rawUrl = core.getInput('url', { required: true }).trim()
  const url = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`).origin
  const imageName = core.getInput('image_name', { required: true })
  const externalImageTag = core.getInput('image_tag')
  const dockerfile = core.getInput('dockerfile') || 'Dockerfile'
  const buildContext = core.getInput('context') || '.'
  const sha = process.env.GITHUB_SHA ?? 'latest'
  const timeoutMs = (Number.parseInt(core.getInput('timeout') || '600', 10) || 600) * 1000
  // Multiline KEY=VALUE pairs forwarded as --build-arg to docker build. Blank
  // lines and # comments are ignored. Values may contain '=' (only the first
  // '=' splits key from value).
  const buildArgFlags = core
    .getMultilineInput('build_args')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .flatMap((line) => {
      const eq = line.indexOf('=')
      if (eq < 1) {
        core.warning(`Ignoring malformed build_args line (expected KEY=VALUE): ${line}`)
        return []
      }
      return ['--build-arg', line]
    })

  // Optional post-deploy edge-cache purge. Newline AND comma separated;
  // blank lines and # comments are ignored. Invalid entries fail the run
  // before the docker build even starts.
  const { hosts: cloudflarePurgeHosts, invalid: invalidPurgeHosts } = parsePurgeHosts(
    core.getMultilineInput('cloudflare_purge_hosts'),
  )
  const cloudflareApiToken = core.getInput('cloudflare_api_token')
  if (cloudflareApiToken)
    core.setSecret(cloudflareApiToken)

  if (invalidPurgeHosts.length > 0) {
    core.setFailed(
      `cloudflare_purge_hosts has invalid entries:\n${
        invalidPurgeHosts.map(({ entry, reason }) => `  - ${entry}: ${reason}`).join('\n')}`,
    )
    return
  }

  if (cloudflarePurgeHosts.length > 0 && !cloudflareApiToken) {
    core.setFailed(
      'cloudflare_purge_hosts was set without cloudflare_api_token — provide a Cloudflare API '
      + 'token with Zone:Read + Zone:Cache Purge permissions to purge the edge cache after deploy.',
    )
    return
  }

  if (cloudflarePurgeHosts.length === 0 && cloudflareApiToken)
    core.warning('cloudflare_api_token was set but cloudflare_purge_hosts is empty — the token is unused.')

  // Determine the image tag: use external if provided, otherwise build to RollHook registry.
  const registryHost = url.replace(/^https?:\/\//, '')
  const imageTag = externalImageTag || `${registryHost}/${imageName}:${sha}`

  // 1. Authenticate before the build, so a refused repository fails in seconds.
  let credentials = await authenticate(url, imageName)
  if (!credentials)
    return

  // 2. Build + push to RollHook's built-in registry (skipped when image_tag is provided).
  if (!externalImageTag) {
    // docker build
    core.info(`Building ${imageTag}...`)
    try {
      await exec.exec('docker', [
        'build',
        '-t', imageTag,
        '-f', dockerfile,
        ...buildArgFlags,
        buildContext,
      ])
    }
    catch (e) {
      core.setFailed(`docker build failed: ${(e as Error).message}`)
      return
    }

    // A long build outlives the credentials taken before it.
    credentials = await authenticate(url, imageName)
    if (!credentials)
      return

    // docker push (uses the scoped registry token, not the deploy token)
    core.info(`Pushing ${imageTag}...`)
    try {
      await exec.exec('docker', ['login', registryHost, '-u', 'rollhook', '--password-stdin'], {
        input: Buffer.from(credentials.registryToken),
      })
      await exec.exec('docker', ['push', imageTag])
    }
    catch (e) {
      core.setFailed(`Image push failed: ${(e as Error).message}`)
      return
    }
  }
  else {
    core.info(`Using pre-built image: ${imageTag}`)
  }

  // 3. Trigger deploy. All further API calls use the deploy token.
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${credentials.secret}`,
    'Content-Type': 'application/json',
  }
  core.info(`Triggering deployment: ${imageName} → ${imageTag}`)
  const commit = readCommit()
  const triggerRes = await triggerDeploy({ url, headers, imageTag, commit, info: core.info })
  if (!triggerRes.ok) {
    await failRequest('Deploy trigger', triggerRes)
    return
  }

  const { job_id: jobId } = await triggerRes.json() as { job_id: string }
  core.info(`Job queued: ${jobId}`)
  core.setOutput('job_id', jobId)

  // 4. Stream the log and poll the status until the job ends.
  const job = await followJob({
    baseUrl: url,
    headers,
    jobId,
    timeoutMs,
    info: core.info,
    warning: core.warning,
    debug: core.debug,
  })

  core.setOutput('status', job.status)

  if (job.status === 'success') {
    core.info('Deployment succeeded')
    await core.summary
      .addHeading('RollHook Deployment')
      .addTable([
        [{ data: 'Field', header: true }, { data: 'Value', header: true }],
        ['App', job.app],
        ['Image', job.image_tag],
        // Table cells are HTML, and a commit message is free text.
        ...(commit?.message ? [['Commit', escapeHtml(commit.message)]] : []),
        ['Job ID', job.id],
        ['Status', '✓ success'],
      ])
      .write()
      .catch((err: Error) => core.debug(`Could not write job summary: ${err.message}`))

    if (cloudflarePurgeHosts.length > 0) {
      const result = await purgeCloudflareCache({ hosts: cloudflarePurgeHosts, token: cloudflareApiToken })
      const purgedHosts = result.succeeded.flatMap(group => group.hosts)
      if (purgedHosts.length > 0)
        core.setOutput('purged_hosts', purgedHosts.join(','))

      await reportCloudflarePurge({ hosts: cloudflarePurgeHosts, ...result })
    }
  }
  else {
    core.setFailed(failureMessage(job))
  }
}

run().catch((err: Error) => {
  core.setFailed(err.message)
})
