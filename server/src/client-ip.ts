import { isIP } from 'node:net'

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
