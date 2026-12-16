import { randomUUID } from 'node:crypto'
import { AccessToken, DataPacket_Kind, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk'
import { config } from './config.ts'

const svc = new RoomServiceClient(config.livekitApiUrl, config.livekitApiKey, config.livekitApiSecret)

/** Verifies LiveKit's signed webhook (Authorization JWT carries a hash of the raw body). */
export const webhookReceiver = new WebhookReceiver(config.livekitApiKey, config.livekitApiSecret)

export async function createLiveKitRoom(name: string, title: string): Promise<void> {
  await svc.createRoom({
    name,
    emptyTimeout: 10 * 60,
    maxParticipants: config.maxViewers + 1, // + host
    metadata: JSON.stringify({ title }),
  })
}

/** Viewers currently in the room (everyone except the host). */
export async function countViewers(name: string): Promise<number> {
  const participants = await svc.listParticipants(name)
  return participants.filter((p) => !p.identity.startsWith('host-')).length
}

/** Participants / publishers per room, in one API call (for the lobby). */
export async function roomStats(names: string[]): Promise<Map<string, { participants: number; publishers: number }>> {
  if (!names.length) return new Map()
  const list = await svc.listRooms(names)
  return new Map(list.map((r) => [r.name, { participants: r.numParticipants, publishers: r.numPublishers }]))
}

/** Room metadata reaches every participant live (RoomMetadataChanged) and late joiners on connect. */
export async function setLiveKitRoomTitle(name: string, title: string): Promise<void> {
  await svc.updateRoomMetadata(name, JSON.stringify({ title }))
}

export async function deleteLiveKitRoom(name: string): Promise<void> {
  try {
    await svc.deleteRoom(name)
  } catch {
    // Already gone (empty timeout) - nothing to do.
  }
}

const MODERATION_NOTICE_MS = 400

/**
 * Kick: tell the viewer why (topic "moderation"), then remove them. Already gone -> no error.
 * The viewer page shows the reason; LiveKit closes their connection.
 */
export async function removeViewer(room: string, identity: string, action: 'kick' | 'ban'): Promise<void> {
  const data = new TextEncoder().encode(JSON.stringify({ type: 'moderation', action }))
  await svc.sendData(room, data, DataPacket_Kind.RELIABLE, { destinationIdentities: [identity], topic: 'moderation' }).catch(() => {})
  // sendData returns before the packet reaches the viewer; removing right away would drop it.
  await new Promise((r) => setTimeout(r, MODERATION_NOTICE_MS))
  try {
    await svc.removeParticipant(room, identity)
  } catch (err) {
    if (!/not found|does not exist/i.test(String((err as Error)?.message ?? err))) throw err
  }
}

/**
 * Tokens can't be revoked, so viewer tokens are short-lived: they're only needed to connect,
 * and LiveKit refreshes them for the open session. A banned viewer can't come back with an old one later.
 */
const TOKEN_TTL = { host: '8h', viewer: '5m' } as const

export async function makeToken(room: string, role: 'host' | 'viewer', displayName: string): Promise<{ token: string; identity: string }> {
  const identity = `${role}-${randomUUID()}`
  const at = new AccessToken(config.livekitApiKey, config.livekitApiSecret, {
    identity,
    name: displayName,
    ttl: TOKEN_TTL[role],
    metadata: JSON.stringify({ role }),
  })
  at.addGrant({
    room,
    roomJoin: true,
    canPublish: role === 'host', // only the host sends video/audio
    canSubscribe: true,
    canPublishData: true, // chat for everyone
  })
  return { token: await at.toJwt(), identity }
}
