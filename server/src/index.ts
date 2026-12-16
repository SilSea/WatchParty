import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import rateLimit from '@fastify/rate-limit'
import { config } from './config.ts'
import { clientIpFrom } from './client-ip.ts'
import { RoomStore, banInfo, type Visibility } from './rooms.ts'
import { countViewers, createLiveKitRoom, deleteLiveKitRoom, makeToken, removeViewer, roomStats, setLiveKitRoomTitle, webhookReceiver } from './livekit.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(here, '../../web')
const vendorDir = path.resolve(here, '../node_modules/livekit-client/dist')

const rooms = new RoomStore(config.roomTtlMs)
const app = Fastify({ logger: { level: 'info' }, bodyLimit: 16 * 1024 })

// The extension popup calls this API from a chrome-extension:// origin.
app.addHook('onRequest', async (req, reply) => {
  if (req.url.startsWith('/api/')) {
    reply.header('Access-Control-Allow-Origin', '*')
    reply.header('Access-Control-Allow-Headers', 'content-type')
    reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  }
})
app.options('/api/*', async (_req, reply) => reply.code(204).send())

// Rate limits, keyed by the real client IP: the socket address, or the header named by
// CLIENT_IP_HEADER when a trusted proxy sets it (see client-ip.ts).
// MAX_ROOMS and the per-room viewer cap are the hard limits on top.
const clientIp = (req: { headers: Record<string, string | string[] | undefined>; ip: string }) =>
  clientIpFrom(req.headers, req.ip, config.clientIpHeader)
app.log.info(`client IP for rate limits: ${config.clientIpHeader === 'none' ? 'socket address' : config.clientIpHeader}`)
await app.register(rateLimit, {
  global: true,
  max: config.rateLimit.global,
  timeWindow: '1 minute',
  keyGenerator: clientIp,
  errorResponseBuilder: (_req, ctx) => ({
    statusCode: 429,
    error: `Too many requests, try again in ${Math.ceil(ctx.ttl / 1000)} s`,
  }),
})
const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } })

const titleSchema = { type: 'string', maxLength: 200 }
const hostKeySchema = { type: 'string', maxLength: 100 }
const nameSchema = { type: 'string', minLength: 1, maxLength: 40, pattern: '\\S' } // not just spaces
// Random per-browser id from the viewer page (localStorage), so a ban covers reloads and other tabs.
const viewerKeySchema = { type: 'string', pattern: '^[A-Za-z0-9_-]{16,64}$' }
const identitySchema = { type: 'string', pattern: '^viewer-[0-9a-f-]{36}$' } // hosts can't be kicked
const visibilitySchema = { type: 'string', enum: ['private', 'public'] }
const codeParams = {
  type: 'object',
  required: ['code'],
  properties: { code: { type: 'string', pattern: '^[A-Za-z0-9]{6}$' } },
}

app.get('/api/health', async () => ({ ok: true }))

// Host creates a room -> gets a publish token + the link to share.
/** Public needs the lobby on and room under the public cap; returns an error reply body or null. */
function publicNotAllowed(except?: string): { status: number; error: string; reason: string } | null {
  if (!config.lobby) return { status: 403, error: 'Public rooms are turned off on this server', reason: 'lobby-off' }
  if (rooms.publicRooms().filter((r) => r.code !== except).length >= config.maxPublicRooms)
    return { status: 503, error: 'Too many public rooms right now', reason: 'public-full' }
  return null
}

app.post<{ Body: { name: string; title?: string; visibility?: Visibility } }>(
  '/api/rooms',
  {
    config: limit(config.rateLimit.createRoom),
    schema: {
      body: {
        type: 'object',
        required: ['name'],
        properties: { name: nameSchema, title: titleSchema, visibility: visibilitySchema },
      },
    },
  },
  async (req, reply) => {
    if (rooms.size >= config.maxRooms) return reply.code(503).send({ error: 'Server busy: too many open rooms' })
    const ip = clientIp(req)
    if (rooms.openRoomsFrom(ip) >= config.maxRoomsPerIp)
      return reply.code(429).send({ error: 'Too many open rooms from your connection: close one first', reason: 'too-many-rooms' })
    const visibility = req.body.visibility ?? 'private'
    const denied = visibility === 'public' ? publicNotAllowed() : null
    if (denied) return reply.code(denied.status).send({ error: denied.error, reason: denied.reason })
    const room = rooms.create(req.body.title?.trim() || 'Watch Party', req.body.name.trim(), visibility, ip)
    try {
      await createLiveKitRoom(room.code, room.title)
    } catch (err) {
      rooms.delete(room.code)
      req.log.error(err, 'LiveKit createRoom failed')
      throw Object.assign(new Error('Cannot reach LiveKit server'), { statusCode: 502 })
    }
    return {
      code: room.code,
      hostKey: room.hostKey,
      title: room.title,
      visibility: room.visibility,
      token: (await makeToken(room.code, 'host', req.body.name)).token,
      livekitUrl: config.livekitHostUrl,
      viewerUrl: `${config.publicUrl}/r/${room.code}`,
    }
  },
)

app.get<{ Params: { code: string } }>('/api/rooms/:code', { config: limit(config.rateLimit.lookup), schema: { params: codeParams } }, async (req, reply) => {
  const room = rooms.get(req.params.code)
  if (!room) return reply.code(404).send({ error: 'Room not found' })
  return { code: room.code, title: room.title }
})

// Friend joins -> gets a subscribe-only token.
app.post<{ Params: { code: string }; Body: { name: string; viewerKey?: string } }>(
  '/api/rooms/:code/join',
  {
    config: limit(config.rateLimit.join),
    schema: {
      params: codeParams,
      body: { type: 'object', required: ['name'], properties: { name: nameSchema, viewerKey: viewerKeySchema } },
    },
  },
  async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room) return reply.code(404).send({ error: 'Room not found' })
    const ip = clientIp(req)
    const viewerKey = req.body.viewerKey ?? null
    if (rooms.findBan(room, viewerKey, ip)) return reply.code(403).send({ error: 'Banned from this room', reason: 'banned' })
    let viewers: number
    try {
      viewers = await countViewers(room.code)
    } catch (err) {
      req.log.error(err, 'LiveKit listParticipants failed')
      return reply.code(502).send({ error: 'Cannot reach LiveKit server' })
    }
    if (viewers >= config.maxViewers) return reply.code(409).send({ error: 'Room is full' })
    const { token, identity } = await makeToken(room.code, 'viewer', req.body.name)
    rooms.recordJoin(room, identity, { name: req.body.name, viewerKey, ip })
    return {
      code: room.code,
      title: room.title,
      token,
      livekitUrl: config.livekitUrl,
    }
  },
)

// ---- Public / private ----
// Host switches visibility while live. Private = link only (default); public = listed in the lobby.
app.post<{ Params: { code: string }; Body: { hostKey: string; visibility: Visibility } }>(
  '/api/rooms/:code/visibility',
  {
    config: limit(config.rateLimit.hostAction),
    schema: {
      params: codeParams,
      body: { type: 'object', required: ['hostKey', 'visibility'], properties: { hostKey: hostKeySchema, visibility: visibilitySchema } },
    },
  },
  async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room) return reply.code(404).send({ error: 'Room not found' })
    if (!rooms.isHost(room, req.body.hostKey)) return reply.code(403).send({ error: 'Not the host' })
    if (req.body.visibility === 'public') {
      const denied = publicNotAllowed(room.code)
      if (denied) return reply.code(denied.status).send({ error: denied.error, reason: denied.reason })
    }
    room.visibility = req.body.visibility
    if (room.visibility === 'private') room.thumb = null // never keep a picture of a private room
    lobbyCache = null // show/hide right away
    return { ok: true, visibility: room.visibility }
  },
)

// Lobby list: public rooms whose host is streaming. One LiveKit call per LOBBY_CACHE_MS however many
// people have the lobby open. Never includes private rooms, host keys or tokens.
type LobbyRoom = { code: string; title: string; hostName: string; viewers: number; createdAt: number; thumb: string | null }
const LOBBY_CACHE_MS = 5000
let lobbyCache: { at: number; rooms: LobbyRoom[] } | null = null
let lobbyLoading: Promise<LobbyRoom[]> | null = null

async function loadLobby(): Promise<LobbyRoom[]> {
  const listed = rooms.publicRooms()
  const stats = await roomStats(listed.map((r) => r.code))
  return listed
    .map((r) => ({ r, s: stats.get(r.code) }))
    .filter(({ s }) => s && s.publishers > 0) // host is streaming
    .map(({ r, s }) => ({
      code: r.code,
      title: r.title,
      hostName: r.hostName,
      viewers: Math.max(0, s!.participants - 1),
      createdAt: r.createdAt,
      thumb: r.thumb ? `/api/rooms/${r.code}/thumb.jpg?v=${r.thumbAt}` : null,
    }))
    .sort((a, b) => b.viewers - a.viewers || b.createdAt - a.createdAt)
}

app.get('/api/rooms', { config: limit(config.rateLimit.lobby) }, async (req, reply) => {
  if (!config.lobby) return reply.code(404).send({ error: 'Lobby is turned off on this server' })
  if (!lobbyCache || Date.now() - lobbyCache.at > LOBBY_CACHE_MS) {
    lobbyLoading ??= loadLobby().finally(() => { lobbyLoading = null })
    try {
      lobbyCache = { at: Date.now(), rooms: await lobbyLoading }
    } catch (err) {
      req.log.error(err, 'LiveKit listRooms failed')
      return reply.code(502).send({ error: 'Cannot reach LiveKit server' })
    }
  }
  reply.header('Cache-Control', 'public, max-age=5')
  return { rooms: lobbyCache.rooms }
})

// Lobby thumbnail: the host's extension posts a small JPEG about once a minute while public.
// Kept in memory (one per room), dropped when the room goes private or closes.
const THUMB_MAX_BYTES = 50 * 1024
app.post<{ Params: { code: string }; Body: { hostKey: string; image: string } }>(
  '/api/rooms/:code/thumb',
  {
    bodyLimit: 100 * 1024, // base64 of THUMB_MAX_BYTES + JSON
    config: limit(config.rateLimit.hostAction),
    schema: {
      params: codeParams,
      body: {
        type: 'object',
        required: ['hostKey', 'image'],
        properties: { hostKey: hostKeySchema, image: { type: 'string', maxLength: 70_000, pattern: '^[A-Za-z0-9+/]+={0,2}$' } },
      },
    },
  },
  async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room) return reply.code(404).send({ error: 'Room not found' })
    if (!rooms.isHost(room, req.body.hostKey)) return reply.code(403).send({ error: 'Not the host' })
    if (room.visibility !== 'public') return reply.code(409).send({ error: 'Only public rooms have a thumbnail' })
    const jpeg = Buffer.from(req.body.image, 'base64')
    const isJpeg = jpeg.length > 4 && jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff
    if (!isJpeg || jpeg.length > THUMB_MAX_BYTES) return reply.code(400).send({ error: 'Thumbnail must be a JPEG up to 50 KB' })
    room.thumb = jpeg
    room.thumbAt = Date.now()
    lobbyCache = null
    return { ok: true }
  },
)

app.get<{ Params: { code: string } }>('/api/rooms/:code/thumb.jpg', { schema: { params: codeParams } }, async (req, reply) => {
  const room = rooms.get(req.params.code)
  if (!room || room.visibility !== 'public' || !room.thumb) return reply.code(404).send({ error: 'No thumbnail' })
  // The URL carries ?v=<time>, so each new picture gets a new URL and old ones can be cached.
  return reply
    .type('image/jpeg')
    .header('Cache-Control', 'public, max-age=300')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'")
    .send(room.thumb)
})

// ---- Host moderation: kick (can come back) / ban (this room only, until it closes) ----
type HostBody = { hostKey: string }
const hostRoute = (extra: Record<string, unknown>, required: string[]) => ({
  config: limit(config.rateLimit.hostAction),
  schema: {
    params: codeParams,
    body: { type: 'object', required: ['hostKey', ...required], properties: { hostKey: hostKeySchema, ...extra } },
  },
})
/** Room + host check shared by the moderation routes; sends the error reply itself. */
function hostRoom(req: { params: { code: string }; body: HostBody }, reply: { code: (n: number) => { send: (b: unknown) => unknown } }) {
  const room = rooms.get(req.params.code)
  if (!room) return void reply.code(404).send({ error: 'Room not found' })
  if (!rooms.isHost(room, req.body.hostKey)) return void reply.code(403).send({ error: 'Not the host' })
  return room
}
const liveKitDown = (req: { log: { error: (e: unknown, m: string) => void } }, err: unknown) => {
  req.log.error(err, 'LiveKit moderation call failed')
  return Object.assign(new Error('Cannot reach LiveKit server'), { statusCode: 502 })
}

app.post<{ Params: { code: string }; Body: HostBody & { identity: string } }>(
  '/api/rooms/:code/kick',
  hostRoute({ identity: identitySchema }, ['identity']),
  async (req, reply) => {
    const room = hostRoom(req, reply)
    if (!room) return reply
    try {
      await removeViewer(room.code, req.body.identity, 'kick')
    } catch (err) {
      throw liveKitDown(req, err)
    }
    return { ok: true }
  },
)

app.post<{ Params: { code: string }; Body: HostBody & { identity: string } }>(
  '/api/rooms/:code/ban',
  hostRoute({ identity: identitySchema }, ['identity']),
  async (req, reply) => {
    const room = hostRoom(req, reply)
    if (!room) return reply
    const result = rooms.ban(room, req.body.identity)
    if (!result) return reply.code(404).send({ error: 'No such viewer in this room' })
    try {
      await Promise.all(result.remove.map((id) => removeViewer(room.code, id, 'ban')))
    } catch (err) {
      throw liveKitDown(req, err) // ban is recorded anyway: they can't rejoin
    }
    return { ok: true, ...banInfo(result.ban), removed: result.remove.length }
  },
)

app.post<{ Params: { code: string }; Body: HostBody & { banId: string } }>(
  '/api/rooms/:code/unban',
  hostRoute({ banId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,32}$' } }, ['banId']),
  async (req, reply) => {
    const room = hostRoom(req, reply)
    if (!room) return reply
    if (!rooms.unban(room, req.body.banId)) return reply.code(404).send({ error: 'No such ban' })
    return { ok: true }
  },
)

// LiveKit room events (internal network; Caddy refuses this path from outside).
// A banned viewer could reconnect with a token they got before the ban (until LiveKit stops
// refreshing it): remove them again the moment they join.
app.addContentTypeParser('application/webhook+json', { parseAs: 'string' }, (_req, body, done) => done(null, body))
app.post<{ Body: string }>('/api/livekit/webhook', { config: { rateLimit: false } }, async (req, reply) => {
  let event
  try {
    event = await webhookReceiver.receive(req.body, req.headers.authorization)
  } catch {
    return reply.code(401).send({ error: 'Bad webhook signature' })
  }
  const identity = event.participant?.identity
  const room = event.room?.name ? rooms.get(event.room.name) : undefined
  // LiveKit closed the room (nobody in it for empty_timeout, or deleted): free its slot right away
  // instead of holding it until the TTL. Older events for an earlier room with the same code are ignored.
  if (event.event === 'room_finished' && room && Number(event.room?.creationTime ?? 0) * 1000 >= room.createdAt - 60_000) {
    req.log.info({ room: room.code }, 'LiveKit room finished: removing')
    rooms.delete(room.code)
    lobbyCache = null
    return { ok: true }
  }
  if (event.event === 'participant_joined' && room && identity?.startsWith('viewer-') && rooms.isBannedIdentity(room, identity)) {
    req.log.info({ room: room.code }, 'banned viewer rejoined: removing')
    await removeViewer(room.code, identity, 'ban').catch((err) => req.log.error(err, 'remove banned viewer failed'))
  }
  return { ok: true }
})

// POST so the hostKey stays out of URLs and logs.
app.post<{ Params: { code: string }; Body: HostBody }>('/api/rooms/:code/bans', hostRoute({}, []), async (req, reply) => {
  const room = hostRoom(req, reply)
  if (!room) return reply
  return { bans: [...room.bans.values()].map(banInfo) }
})

// Host renames the party (manually, or the extension follows the YouTube video title).
app.post<{ Params: { code: string }; Body: { hostKey: string; title: string } }>(
  '/api/rooms/:code/title',
  {
    config: limit(config.rateLimit.hostAction),
    schema: {
      params: codeParams,
      body: {
        type: 'object',
        required: ['hostKey', 'title'],
        properties: { hostKey: hostKeySchema, title: { ...titleSchema, minLength: 1, pattern: '\\S' } },
      },
    },
  },
  async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room) return reply.code(404).send({ error: 'Room not found' })
    if (!rooms.isHost(room, req.body.hostKey)) return reply.code(403).send({ error: 'Not the host' })
    const title = req.body.title.trim()
    try {
      await setLiveKitRoomTitle(room.code, title)
    } catch (err) {
      req.log.error(err, 'LiveKit updateRoomMetadata failed')
      return reply.code(502).send({ error: 'Cannot reach LiveKit server' })
    }
    rooms.setTitle(room, title)
    return { ok: true, title }
  },
)

// Host ends the party.
app.post<{ Params: { code: string }; Body: { hostKey: string } }>(
  '/api/rooms/:code/close',
  {
    config: limit(config.rateLimit.hostAction),
    schema: {
      params: codeParams,
      body: { type: 'object', required: ['hostKey'], properties: { hostKey: hostKeySchema } },
    },
  },
  async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room) return reply.code(404).send({ error: 'Room not found' })
    if (!rooms.isHost(room, req.body.hostKey)) return reply.code(403).send({ error: 'Not the host' })
    rooms.delete(room.code)
    lobbyCache = null
    await deleteLiveKitRoom(room.code)
    return { ok: true }
  },
)

// Static assets for the lobby (/) and the viewer page (/r/CODE).
// no-cache = always revalidate (ETag). index: false: "/" is the lobby route below, not a file.
await app.register(fastifyStatic, {
  root: webDir,
  prefix: '/',
  index: false,
  cacheControl: false,
  setHeaders: (reply) => reply.header('Cache-Control', 'no-cache'), // @fastify/static 11 passes the FastifyReply
})
await app.register(fastifyStatic, { root: vendorDir, prefix: '/vendor/', decorateReply: false })

// Pages with versioned asset URLs (/viewer.js?v=<content hash>). Proxies such as Cloudflare may cache
// .js/.css for hours whatever we send; a new URL per content means a new page never runs old code.
function versionedPage(file: string): string {
  return readFileSync(path.join(webDir, file), 'utf8').replace(
    /(src|href)="\/((?:vendor\/)?[\w.-]+\.(?:js|css))"/g,
    (_m, attr: string, asset: string) => {
      const onDisk = asset.startsWith('vendor/') ? path.join(vendorDir, asset.slice('vendor/'.length)) : path.join(webDir, asset)
      const hash = createHash('sha256').update(readFileSync(onDisk)).digest('hex').slice(0, 12)
      return `${attr}="/${asset}?v=${hash}"`
    },
  )
}
const roomPage = versionedPage('room.html')
const lobbyPage = versionedPage('lobby.html')
const sendPage = (html: string) => (_req: unknown, reply: { type: (t: string) => { header: (k: string, v: string) => { send: (b: string) => unknown } } }) =>
  reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-cache').send(html)
app.get('/', sendPage(lobbyPage)) // join by code always works; the room list hides itself when LOBBY=off
app.get('/r/:code', sendPage(roomPage))

await app.listen({ port: config.port, host: config.host })
app.log.info(`Viewer links look like ${config.publicUrl}/r/ABC123`)
