import { randomBytes, timingSafeEqual } from 'node:crypto'
import { isPublicIp } from './client-ip.ts'

// No 0/O/1/I to keep codes easy to read aloud. 32 chars -> unbiased with bytes % 32.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Who got a viewer token, so the host can kick/ban them by identity. Kept in memory for the room's life. */
export type Member = { name: string; viewerKey: string | null; ip: string; at: number }

/**
 * A room ban: future joins from the same browser (viewerKey) are refused, and from the same public IP
 * unless the browser was already in this room before the ban (housemates on one connection keep
 * watching). IP never leaves the server.
 */
export type Ban = { id: string; name: string; identities: Set<string>; viewerKey: string | null; ip: string | null; at: number }

export type Visibility = 'private' | 'public' // private = link only; public = also listed in the lobby

export type Room = {
  code: string
  hostKey: string
  title: string
  hostName: string
  creatorIp: string // per-IP open-room cap
  visibility: Visibility
  thumb: Buffer | null // lobby thumbnail (JPEG), public rooms only
  thumbAt: number // when it was set; versions the thumbnail URL
  createdAt: number
  members: Map<string, Member> // identity -> who joined
  bans: Map<string, Ban> // ban id -> ban
}

/** Public view of a ban for the host: no IP, no viewerKey. */
export const banInfo = (b: Ban) => ({ banId: b.id, name: b.name, at: b.at })

function makeCode(length = 6): string {
  const bytes = randomBytes(length)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return out
}

export class RoomStore {
  #rooms = new Map<string, Room>()
  #ttlMs: number

  constructor(ttlMs: number) {
    this.#ttlMs = ttlMs
    setInterval(() => this.#sweep(), 60_000).unref()
  }

  create(title: string, hostName: string, visibility: Visibility = 'private', creatorIp = ''): Room {
    let code = makeCode()
    while (this.#rooms.has(code)) code = makeCode()
    const room: Room = {
      code,
      hostKey: randomBytes(24).toString('base64url'),
      title,
      hostName,
      creatorIp,
      visibility,
      thumb: null,
      thumbAt: 0,
      createdAt: Date.now(),
      members: new Map(),
      bans: new Map(),
    }
    this.#rooms.set(code, room)
    return room
  }

  get size(): number {
    return this.#rooms.size
  }

  get(code: string): Room | undefined {
    return this.#rooms.get(code.toUpperCase())
  }

  isHost(room: Room, hostKey: string): boolean {
    const a = Buffer.from(room.hostKey)
    const b = Buffer.from(hostKey)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  setTitle(room: Room, title: string): void {
    room.title = title
  }

  /** Open rooms created from this IP (only public IPs are counted; see isPublicIp). */
  openRoomsFrom(ip: string): number {
    if (!isPublicIp(ip)) return 0
    let n = 0
    for (const r of this.#rooms.values()) if (r.creatorIp === ip) n++
    return n
  }

  publicRooms(): Room[] {
    return [...this.#rooms.values()].filter((r) => r.visibility === 'public')
  }

  recordJoin(room: Room, identity: string, member: Omit<Member, 'at'>): void {
    room.members.set(identity, { ...member, at: Date.now() })
  }

  /** Was this browser in the room before `time`? */
  #knownBefore(room: Room, viewerKey: string, time: number): boolean {
    for (const m of room.members.values()) if (m.viewerKey === viewerKey && m.at < time) return true
    return false
  }

  /**
   * Ban matching this join, if any: the banned browser, or a browser new to the room on the banned IP
   * (catches "clear storage and come back"; someone else on that connection who was already watching
   * is not affected).
   */
  findBan(room: Room, viewerKey: string | null, ip: string): Ban | undefined {
    for (const ban of room.bans.values()) {
      if (viewerKey && ban.viewerKey === viewerKey) return ban
      if (ban.ip && ban.ip === ip && !(viewerKey && this.#knownBefore(room, viewerKey, ban.at))) return ban
    }
    return undefined
  }

  /** Is this LiveKit identity covered by a ban (the identity itself, or its browser/IP)? */
  isBannedIdentity(room: Room, identity: string): boolean {
    for (const ban of room.bans.values()) if (ban.identities.has(identity)) return true
    const m = room.members.get(identity)
    return !!m && !!this.findBan(room, m.viewerKey, m.ip)
  }

  /**
   * Ban the viewer behind `identity`. Returns the ban and every identity it covers right now
   * (all tabs of the same browser), so the caller can remove them all from LiveKit.
   */
  ban(room: Room, identity: string): { ban: Ban; remove: string[] } | undefined {
    const m = room.members.get(identity)
    if (!m) return undefined
    const remove = [...room.members]
      .filter(([id, x]) => id === identity || (m.viewerKey && x.viewerKey === m.viewerKey))
      .map(([id]) => id)
    const ban: Ban = { id: randomBytes(9).toString('base64url'), name: m.name, identities: new Set(remove), viewerKey: m.viewerKey, ip: isPublicIp(m.ip) ? m.ip : null, at: Date.now() }
    room.bans.set(ban.id, ban)
    return { ban, remove }
  }

  unban(room: Room, banId: string): boolean {
    return room.bans.delete(banId)
  }

  delete(code: string): void {
    this.#rooms.delete(code.toUpperCase())
  }

  #sweep(): void {
    const now = Date.now()
    for (const [code, room] of this.#rooms) {
      if (now - room.createdAt > this.#ttlMs) this.#rooms.delete(code)
    }
  }
}
