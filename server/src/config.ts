import { parseClientIpHeader } from './client-ip.ts'
function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing env ${name} (see .env.example)`)
  return value
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  // Base URL friends open, used to build the viewer link.
  publicUrl: (process.env.PUBLIC_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
  // URL browsers use to reach LiveKit (ws:// or wss://).
  livekitUrl: process.env.LIVEKIT_URL ?? 'ws://localhost:7880',
  // The host runs on the same PC as LiveKit: connect locally (no Cloudflare / NAT hairpin).
  livekitHostUrl: process.env.LIVEKIT_HOST_URL ?? process.env.LIVEKIT_URL ?? 'ws://localhost:7880',
  // URL this server uses to reach the LiveKit API (http:// or https://).
  livekitApiUrl: process.env.LIVEKIT_API_URL ?? 'http://localhost:7880',
  livekitApiKey: required('LIVEKIT_API_KEY'),
  livekitApiSecret: required('LIVEKIT_API_SECRET'),
  maxViewers: Number(process.env.MAX_VIEWERS ?? 10),
  // Abuse limits. Rates are per client IP per minute (real IP from Cloudflare's CF-Connecting-IP).
  maxRooms: Number(process.env.MAX_ROOMS ?? 20), // open rooms at once (each can cost a lot of bandwidth)
  maxRoomsPerIp: Number(process.env.MAX_ROOMS_PER_IP ?? 3), // open rooms one public IP may hold
  // Lobby: the public room list at / (GET /api/rooms). off = no list; every room is link-only.
  lobby: !/^(off|false|0|no)$/i.test(process.env.LOBBY ?? 'on'),
  maxPublicRooms: Number(process.env.MAX_PUBLIC_ROOMS ?? 20),
  // Header with the real client IP (see client-ip.ts). Default none = socket address.
  clientIpHeader: parseClientIpHeader(process.env.CLIENT_IP_HEADER),
  rateLimit: {
    global: Number(process.env.RATE_LIMIT_PER_MIN ?? 600), // every request, incl. viewer page assets
    createRoom: Number(process.env.RATE_LIMIT_CREATE_PER_MIN ?? 20),
    join: Number(process.env.RATE_LIMIT_JOIN_PER_MIN ?? 30),
    lookup: Number(process.env.RATE_LIMIT_LOOKUP_PER_MIN ?? 60), // GET /api/rooms/:code (code guessing)
    hostAction: Number(process.env.RATE_LIMIT_HOST_PER_MIN ?? 60), // title / close (wrong hostKey guessing)
    lobby: Number(process.env.RATE_LIMIT_LOBBY_PER_MIN ?? 60), // GET /api/rooms (the page refreshes every 15 s)
  },
  // A room ends when LiveKit closes it (nobody in it for 10 min) or the host ends it; this is only the
  // upper bound for one that never ends (e.g. left streaming for days).
  roomMaxAgeMs: Number(process.env.ROOM_MAX_HOURS ?? 24) * 60 * 60 * 1000,
}
