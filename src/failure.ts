import { text } from './text.ts'

/** The failure a RollHook job carries when it ends `failed`. Absent on older servers. */
export interface JobFailure {
  kind?: string
  message?: string
  hint?: string
}

/** The job fields the failure message is built from. */
export interface FailedJob {
  error?: string
  failure?: JobFailure
  trace_id?: string
}

/**
 * The message of a failed deploy: the server's error as it always was, then the
 * failure's kind and hint and the trace id, each on its own line and only when
 * the server sent it. A server from before these fields gets the old message.
 */
export function failureMessage(job: FailedJob): string {
  const lines = [job.error ?? 'Deployment failed']
  const kind = text(job.failure?.kind)
  const hint = text(job.failure?.hint)
  const trace = text(job.trace_id)

  if (kind)
    lines.push(`kind: ${kind}`)
  if (hint)
    lines.push(`hint: ${hint}`)
  if (trace)
    lines.push(`trace: ${trace}`)

  return lines.join('\n')
}
