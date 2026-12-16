// Build + start LiveKit and the token server in Docker (from server/: npm run up).
// NODE_IP / NODE_IP_HOST are handled inside the LiveKit container (deploy/livekit-entry.sh),
// which also follows NODE_IP_HOST if its IP changes later.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const target = process.env.NODE_IP_HOST ? `${process.env.NODE_IP_HOST} (watched)` : process.env.NODE_IP ?? '127.0.0.1'
console.log(`LiveKit: node-ip ${target}, media udp ${process.env.RTC_UDP_PORT ?? 7882}`)

// --build: rebuild the token-server image so code changes are picked up; compose recreates
// only the containers whose image or settings changed.
const res = spawnSync('docker', ['compose', 'up', '-d', '--build'], { cwd: path.resolve(root), stdio: 'inherit' })
process.exit(res.status ?? 1)
