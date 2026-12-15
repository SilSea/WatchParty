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
  roomTtlMs: 12 * 60 * 60 * 1000,
}
