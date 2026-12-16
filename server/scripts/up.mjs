// Build + start everything in Docker (from server/: npm run up).
// - LiveKit + token server always.
// - Caddy (HTTPS) when TLS_MODE is cloudflare or direct; checks its settings/files first.
// NODE_IP / NODE_IP_HOST are handled inside the LiveKit container (deploy/livekit-entry.sh),
// which also follows NODE_IP_HOST if its IP changes later.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const env = process.env
const MODES = ['cloudflare', 'direct']

function fail(msg) {
  console.error(`\n${msg}\n`)
  process.exit(1)
}
function compose(...args) {
  const res = spawnSync('docker', ['compose', ...args], { cwd: root, stdio: 'inherit' })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

const mode = (env.TLS_MODE ?? '').trim().toLowerCase()
if (mode && !MODES.includes(mode)) fail(`TLS_MODE must be empty, ${MODES.join(' or ')} (got "${env.TLS_MODE}")`)

if (mode) {
  const missing = ['WATCH_HOST', 'LK_HOST'].filter((k) => !env[k]?.trim())
  if (missing.length) fail(`TLS_MODE=${mode} needs ${missing.join(' and ')} in .env`)
  if (mode === 'cloudflare') {
    const files = ['origin.pem', 'origin.key', 'origin-pull-ca.pem'].filter(
      (f) => !existsSync(path.join(root, 'deploy/certs', f)),
    )
    if (files.length) fail(`TLS_MODE=cloudflare: missing deploy/certs/${files.join(', deploy/certs/')} (see deploy/certs/README.md)`)
  }
  const want = { cloudflare: 'cf-connecting-ip', direct: 'x-forwarded-for' }[mode]
  const have = (env.CLIENT_IP_HEADER ?? '').trim().toLowerCase() || 'none'
  if (have !== want) console.warn(`warning: TLS_MODE=${mode} usually goes with CLIENT_IP_HEADER=${want} (now ${have})`)
}

const target = env.NODE_IP_HOST ? `${env.NODE_IP_HOST} (watched)` : (env.NODE_IP ?? '127.0.0.1')
console.log(`LiveKit: node-ip ${target}, media udp ${env.RTC_UDP_PORT ?? 7882}`)
console.log(`HTTPS proxy: ${mode ? `caddy-${mode}` : 'none (local only)'}`)

// Stop the Caddy of a mode that is no longer selected.
const unused = MODES.filter((m) => m !== mode).map((m) => `caddy-${m}`)
compose(...MODES.flatMap((m) => ['--profile', m]), 'rm', '--stop', '--force', ...unused)
// --build: rebuild the token-server image so code changes are picked up; compose recreates
// only the containers whose image or settings changed.
compose(...(mode ? ['--profile', mode] : []), 'up', '-d', '--build')
