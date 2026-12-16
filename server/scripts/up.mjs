// Start/refresh LiveKit + token server (Docker) with the right NODE_IP.
// If NODE_IP_HOST is set (e.g. your-ddns-host.example.net), resolve it to the IPv4 viewers must send
// media to (the relay / public IP) and pass it to docker compose as NODE_IP.
// Usage (from server/): npm run up
import { lookup } from 'node:dns/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const env = { ...process.env }

if (env.NODE_IP_HOST) {
  const { address } = await lookup(env.NODE_IP_HOST, { family: 4 })
  env.NODE_IP = address
  console.log(`NODE_IP_HOST ${env.NODE_IP_HOST} -> ${address}`)
}
console.log(`LiveKit: node-ip ${env.NODE_IP ?? '127.0.0.1'}, media udp ${env.RTC_UDP_PORT ?? 7882}`)

// --build: rebuild the token-server image so code changes are picked up; compose recreates
// only the containers whose image or settings changed.
const res = spawnSync('docker', ['compose', 'up', '-d', '--build'], { cwd: root, env, stdio: 'inherit' })
process.exit(res.status ?? 1)
