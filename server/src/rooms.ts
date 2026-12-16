import { randomBytes, timingSafeEqual } from 'node:crypto'

// No 0/O/1/I to keep codes easy to read aloud. 32 chars -> unbiased with bytes % 32.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export type Room = {
  code: string
  hostKey: string
  title: string
  createdAt: number
}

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

  create(title: string): Room {
    let code = makeCode()
    while (this.#rooms.has(code)) code = makeCode()
    const room: Room = {
      code,
      hostKey: randomBytes(24).toString('base64url'),
      title,
      createdAt: Date.now(),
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
