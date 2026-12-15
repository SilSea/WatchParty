import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { config } from './config.ts'
import { RoomStore } from './rooms.ts'
import { countViewers, createLiveKitRoom, deleteLiveKitRoom, makeToken, setLiveKitRoomTitle } from './livekit.ts'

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

const titleSchema = { type: 'string', maxLength: 200 }
const hostKeySchema = { type: 'string', maxLength: 100 }
const nameSchema = { type: 'string', minLength: 1, maxLength: 40, pattern: '\\S' } // not just spaces
const codeParams = {
  type: 'object',
  required: ['code'],
  properties: { code: { type: 'string', pattern: '^[A-Za-z0-9]{6}$' } },
}

app.get('/api/health', async () => ({ ok: true }))

// Host creates a room -> gets a publish token + the link to share.
app.post<{ Body: { name: string; title?: string } }>(
  '/api/rooms',
  {
    schema: {
      body: {
        type: 'object',
        required: ['name'],
        properties: { name: nameSchema, title: titleSchema },
      },
    },
  },
  async (req) => {
    const room = rooms.create(req.body.title?.trim() || 'Watch Party')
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
      token: await makeToken(room.code, 'host', req.body.name),
      livekitUrl: config.livekitHostUrl,
      viewerUrl: `${config.publicUrl}/r/${room.code}`,
    }
  },
)

app.get<{ Params: { code: string } }>('/api/rooms/:code', { schema: { params: codeParams } }, async (req, reply) => {
  const room = rooms.get(req.params.code)
  if (!room) return reply.code(404).send({ error: 'Room not found' })
  return { code: room.code, title: room.title }
})

// Friend joins -> gets a subscribe-only token.
app.post<{ Params: { code: string }; Body: { name: string } }>(
  '/api/rooms/:code/join',
  {
    schema: {
      params: codeParams,
      body: { type: 'object', required: ['name'], properties: { name: nameSchema } },
    },
  },
  async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room) return reply.code(404).send({ error: 'Room not found' })
    let viewers: number
    try {
      viewers = await countViewers(room.code)
    } catch (err) {
      req.log.error(err, 'LiveKit listParticipants failed')
      return reply.code(502).send({ error: 'Cannot reach LiveKit server' })
    }
    if (viewers >= config.maxViewers) return reply.code(409).send({ error: 'Room is full' })
    return {
      code: room.code,
      title: room.title,
      token: await makeToken(room.code, 'viewer', req.body.name),
      livekitUrl: config.livekitUrl,
    }
  },
)

// Host renames the party (manually, or the extension follows the YouTube video title).
app.post<{ Params: { code: string }; Body: { hostKey: string; title: string } }>(
  '/api/rooms/:code/title',
  {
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
    await deleteLiveKitRoom(room.code)
    return { ok: true }
  },
)

// Viewer page + its assets.
// no-cache = always revalidate (ETag), so friends never run a stale viewer.js after an update.
await app.register(fastifyStatic, {
  root: webDir,
  prefix: '/',
  cacheControl: false,
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
})
await app.register(fastifyStatic, { root: vendorDir, prefix: '/vendor/', decorateReply: false })
app.get('/r/:code', (_req, reply) => reply.sendFile('index.html'))

await app.listen({ port: config.port, host: config.host })
app.log.info(`Viewer links look like ${config.publicUrl}/r/ABC123`)
