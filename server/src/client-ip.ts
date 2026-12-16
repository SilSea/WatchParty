import { BlockList, isIP } from 'node:net'

// Which request header holds the real client IP. Only trust a header that the proxy in
// front of this server always sets (and that clients can't reach around):
//   none              no proxy: use the socket address (default)
//   cf-connecting-ip  behind Cloudflare, with direct access to the origin blocked (mTLS)
//   x-forwarded-for   behind a reverse proxy (e.g. Caddy) that appends the client IP
//   x-real-ip         behind a reverse proxy that sets X-Real-IP
export const CLIENT_IP_HEADERS = ['none', 'cf-connecting-ip', 'x-forwarded-for', 'x-real-ip'] as const
export type ClientIpHeader = (typeof CLIENT_IP_HEADERS)[number]

export function parseClientIpHeader(value: string | undefined): ClientIpHeader {
  const v = (value ?? '').trim().toLowerCase() || 'none'
  if (!(CLIENT_IP_HEADERS as readonly string[]).includes(v)) {
    throw new Error(`CLIENT_IP_HEADER must be one of: ${CLIENT_IP_HEADERS.join(', ')} (got "${value}")`)
  }
  return v as ClientIpHeader
}

type Headers = Record<string, string | string[] | undefined>

// Client IP for rate limiting. Falls back to the socket address when the header is
// missing or not a valid IP.
export function clientIpFrom(headers: Headers, socketIp: string, header: ClientIpHeader): string {
  if (header === 'none') return socketIp
  const raw = headers[header]
  const value = Array.isArray(raw) ? raw.join(',') : raw
  if (!value) return socketIp
  // X-Forwarded-For is "client, proxy1, ...": earlier entries come from the client and can be
  // forged; the last one is what the proxy directly in front of us saw.
  const ip = header === 'x-forwarded-for' ? value.split(',').at(-1)!.trim() : value.trim()
  return isIP(ip) ? ip : socketIp
}

// Addresses that never identify one person on the internet: loopback, LAN, link-local, carrier NAT,
// and the proxy's own address when CLIENT_IP_HEADER is missing. Per-IP rules (room cap, IP bans)
// skip them, so one proxy/LAN address can't lock everyone out.
const NOT_PUBLIC = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const)
  NOT_PUBLIC.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]] as const) NOT_PUBLIC.addSubnet(net, bits, 'ipv6')

export function isPublicIp(ip: string): boolean {
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1] // IPv4-mapped IPv6
  const addr = v4 ?? ip
  const type = isIP(addr)
  if (!type) return false
  return !NOT_PUBLIC.check(addr, type === 4 ? 'ipv4' : 'ipv6')
}
