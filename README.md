# RollHook Deploy Action

Deploy a Docker Compose service to your own server from GitHub Actions, no SSH key and no registry. Uses RollHook.

Builds your image, pushes it to your [RollHook](https://rollhook.com) server, rolls it out and streams the log into the job. The step fails when the deploy fails.

GitHub's own OIDC token signs the job in, so the repository holds no deploy secret. The image goes straight into the Docker of your host; there is no registry in between.

## Minimal example

```yaml
name: Deploy

on:
  push:
    branches: [main]

permissions:
  id-token: write   # required for OIDC
  contents: read

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: jkrumm/rollhook-action@v1
        with:
          url: ${{ vars.ROLLHOOK_URL }}
          image_name: myapp
```

**What you need in GitHub:**

| Where | What |
|-|-|
| Settings → Variables | `ROLLHOOK_URL` = `https://rollhook.example.com` |

No deploy secret and no SSH key. The Cloudflare purge, if you use it, needs its token.

## How it works

1. Exchanges the job's OIDC token (audience: your RollHook URL) for a push credential and a 30-minute deploy token, both bound to this repository's service, and masks them in the log. After a build it asks again, so a long build does not outlive them.
2. Builds the image, tags it with the commit SHA and pushes it to RollHook.
3. Starts the rolling deploy, streams its log and ends with its result.

The deploy carries its commit (hash, first line of the message, author name and link), so RollHook and the job summary can name what was deployed. A push takes it from the event, any other trigger from the checkout; without a checkout only hash and link are sent. A RollHook server too old for the commit gets the deploy without it.

RollHook decides who may deploy: it checks the token's repository and ref against the labels of the service.

To lose no request in a deploy, your app must handle SIGTERM when RollHook removes the old container ([how to shut down gracefully](https://rollhook.com/docs/graceful-shutdown)). The RollHook server holds the Docker socket.

## Allow your repository

The service needs a healthcheck and one label in its compose file on the server:

```yaml
services:
  myapp:
    image: rollhook.example.com/myapp:latest # RollHook swaps the tag at each deploy
    healthcheck:
      test: [CMD, curl, -f, http://localhost:3000/health]
    labels:
      - rollhook.allowed_repos=myorg/myapp
      # Optional, full refs; default: refs/heads/main,refs/heads/master
      # - rollhook.allowed_refs=refs/heads/main
```

The first deploy needs no container started by hand when the file lies in the server's apps directory. All of it: [compose file](https://rollhook.com/docs/compose-file) and [quickstart](https://rollhook.com/docs/quickstart).

## Inputs

| Input | Required | Default | Description |
|-|-|-|-|
| `url` | yes | — | RollHook server base URL |
| `image_name` | yes | — | Image name without host or tag, e.g. `myapp` |
| `image_tag` | no | — | Full reference of an image built elsewhere, e.g. `ghcr.io/myorg/myapp:9f2c1ab`. Skips build and push. The server pulls it without credentials, so it must be public |
| `dockerfile` | no | `Dockerfile` | Path to Dockerfile |
| `context` | no | `.` | Docker build context path |
| `build_args` | no | — | Multi-line `KEY=VALUE` pairs for `docker build`. They are baked into the image: no secrets |
| `timeout` | no | `600` | Max seconds to wait for deployment to complete |
| `cloudflare_purge_hosts` | no | — | Multi-line list of hostnames to purge from the Cloudflare edge cache after a successful deploy |
| `cloudflare_api_token` | no | — | Cloudflare API token with Zone:Read + Zone:Cache Purge permissions. Required when `cloudflare_purge_hosts` is set |

## Outputs

| Output | Description |
|-|-|
| `job_id` | RollHook job ID |
| `status` | Final deployment status (`success` or `failed`) |
| `purged_hosts` | Comma-separated list of hostnames whose Cloudflare edge cache was purged |

## Cloudflare cache purge

```yaml
      - uses: jkrumm/rollhook-action@v1
        with:
          url: https://rollhook.example.com
          image_name: my-site
          cloudflare_purge_hosts: |
            example.com
            www.example.com
          cloudflare_api_token: ${{ secrets.CLOUDFLARE_PURGE_TOKEN }}
```

**What happens.** Once RollHook reports the deploy as `success` (a failed deploy never touches the cache), the action resolves each host to its Cloudflare zone — walking `www.a.example.com` → `a.example.com` → `example.com` until one matches — groups hosts that share a zone into a single purge call, and purges by hostname rather than `purge_everything`. That's safe even on a zone that also serves other content (an image CDN, say) under a different hostname, and is available on every Cloudflare plan. A rate-limited request is retried automatically. The `purged_hosts` output lists everything that actually got purged.

**Host format.** One or more hostnames, newline- or comma-separated (or both). Blank lines and `#` comments are ignored. A scheme, path, port, or trailing dot is stripped automatically, so `https://example.com/` and `example.com` are equivalent. Wildcards, bare IPs, and anything without a dot are rejected — before the docker build even starts — with every bad entry listed at once.

**Token scope.** Scope `cloudflare_api_token` to `Zone:Read` + `Zone:Cache Purge` on just the zones you purge, keep it in repo secrets, and grant nothing broader. Required whenever `cloudflare_purge_hosts` is set; if it's set without any hosts, the action warns that the secret is unused rather than failing.

**One-time Cloudflare setup.** This pairs with an origin `Cloudflare-CDN-Cache-Control` header set to a long edge TTL, plus a Cache Rule making HTML eligible for edge caching (Cloudflare's HTML defaults to bypassing cache) — the purge step is what makes shipping that combination on every deploy safe. Set both once per zone in the Cloudflare dashboard for `example.com`; they're independent of anything this action does per deploy.

**Troubleshooting.** A purge failure never fails the deploy itself — it only fails this action run, since the deployment already succeeded and stale content may be live until the next purge:

| Verdict | Cause | Fix |
|-|-|-|
| Token lacks Zone:Read + Cache Purge on `<zone>` | The token doesn't have both permissions on the zone that owns the host | Re-scope `cloudflare_api_token` in the Cloudflare dashboard |
| Host isn't in any zone this token can see | Typo in the hostname, or the token is scoped to other zones | Check spelling; check the token's zone list |
| Rate limited, re-run later | Cloudflare rate-limited the request after 3 attempts with backoff | Re-run the job |

The job summary always includes a Host / Zone / Result table, plus the raw Cloudflare API errors underneath on failure.

## Licence

[MIT](LICENSE)
