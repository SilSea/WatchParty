import { randomUUID } from 'node:crypto'
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk'
import { config } from './config.ts'

const svc = new RoomServiceClient(config.livekitApiUrl, config.livekitApiKey, config.livekitApiSecret)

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

export async function makeToken(room: string, role: 'host' | 'viewer', displayName: string): Promise<string> {
  const at = new AccessToken(config.livekitApiKey, config.livekitApiSecret, {
    identity: `${role}-${randomUUID()}`,
    name: displayName,
    ttl: '8h',
    metadata: JSON.stringify({ role }),
  })
  at.addGrant({
    room,
    roomJoin: true,
    canPublish: role === 'host', // only the host sends video/audio
    canSubscribe: true,
    canPublishData: true, // chat for everyone
  })
  return at.toJwt()
}
