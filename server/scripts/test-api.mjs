// API smoke test. Needs LiveKit (docker compose up -d) and the server (npm start) running.
// Run: npm test
import { createHash } from 'node:crypto'
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk'

const BASE = process.env.API_BASE ?? 'http://localhost:3000'
const svc = new RoomServiceClient('http://localhost:7880', process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET)
let pass = 0, fail = 0

function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`PASS ${name}`) } else { fail++; console.log(`FAIL ${name} ${extra}`) }
}
async function req(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, headers: res.headers, json: await res.json().catch(() => null) }
}
const claims = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString())
const lkRooms = async () => (await svc.listRooms()).map((r) => r.name)

let r = await req('GET', '/api/health')
check('health', r.status === 200 && r.json?.ok === true)

r = await req('POST', '/api/rooms', { name: 'Host', title: 'Movie night' })
check('create 200', r.status === 200, JSON.stringify(r.json))
const room = r.json
check('create has 8-char code', /^[A-Z2-9]{8}$/.test(room.code))
check('create gives a public LiveKit URL for hosts on other PCs', typeof room.livekitPublicUrl === 'string' && /^wss?:\/\//.test(room.livekitPublicUrl))
const publicUrl = (process.env.PUBLIC_URL ?? 'http://localhost:3000').replace(/\/$/, '')
check('create has viewerUrl', room.viewerUrl === `${publicUrl}/r/${room.code}`, room.viewerUrl)
check('CORS header', r.headers.get('access-control-allow-origin') === '*')
const host = claims(room.token)
check('host token: room + canPublish', host.video.room === room.code && host.video.canPublish === true)
check('livekit room exists', (await lkRooms()).includes(room.code))

r = await req('GET', `/api/rooms/${room.code}`)
check('get room', r.status === 200 && r.json.title === 'Movie night')
r = await req('GET', `/api/rooms/${room.code.toLowerCase()}`)
check('get room (lowercase code)', r.status === 200)

r = await req('POST', `/api/rooms/${room.code}/join`, { name: 'Friend' })
const viewer = claims(r.json.token)
check('join 200', r.status === 200)
check('viewer token: no publish, can subscribe + data',
  viewer.video.canPublish === false && viewer.video.canSubscribe === true && viewer.video.canPublishData === true)
check('viewer name in token', viewer.name === 'Friend')

r = await req('POST', '/api/rooms/ZZZZZZZZ/join', { name: 'x' })
check('join unknown room -> 404', r.status === 404)
r = await req('POST', `/api/rooms/${room.code}/join`, {})
check('join without name -> 400', r.status === 400)
r = await req('POST', `/api/rooms/${room.code}/join`, { name: 'x'.repeat(41) })
check('join name too long -> 400', r.status === 400)
r = await req('POST', `/api/rooms/${room.code}/join`, { name: '   ' })
check('join blank name -> 400', r.status === 400)
r = await req('GET', '/api/rooms/bad!')
check('bad code -> 400', r.status === 400)
r = await req('OPTIONS', '/api/rooms')
check('preflight -> 204', r.status === 204)

// Live title
const meta = async () => JSON.parse((await svc.listRooms([room.code]))[0]?.metadata || '{}')
check('room metadata has initial title', (await meta()).title === 'Movie night')
r = await req('POST', `/api/rooms/${room.code}/title`, { hostKey: 'wrong', title: 'Hacked' })
check('title wrong key -> 403', r.status === 403)
r = await req('POST', `/api/rooms/${room.code}/title`, { hostKey: room.hostKey, title: '   ' })
check('title blank -> 400', r.status === 400)
r = await req('POST', `/api/rooms/${room.code}/title`, { hostKey: room.hostKey, title: 'x'.repeat(201) })
check('title too long -> 400', r.status === 400)
r = await req('POST', `/api/rooms/${room.code}/title`, { hostKey: room.hostKey, title: '  Episode 2  ' })
check('title ok (trimmed)', r.status === 200 && r.json.title === 'Episode 2', JSON.stringify(r.json))
r = await req('GET', `/api/rooms/${room.code}`)
check('get room shows new title', r.json?.title === 'Episode 2')
check('room metadata updated', (await meta()).title === 'Episode 2')
r = await req('POST', '/api/rooms/ZZZZZZZZ/title', { hostKey: room.hostKey, title: 'x' })
check('title unknown room -> 404', r.status === 404)

// Public / private + lobby (GET /api/rooms). Lobby only lists public rooms whose host is publishing;
// nobody publishes in this test, so we check the list stays free of private/unstreamed rooms.
{
  r = await req('POST', '/api/rooms', { name: 'Pub', title: 'Public one', visibility: 'public' })
  const pub = r.json
  check('create public 200', r.status === 200 && pub.visibility === 'public', JSON.stringify(r.json))
  check('default visibility private', room.visibility === 'private', room.visibility)
  r = await req('POST', '/api/rooms', { name: 'x', visibility: 'secret' })
  check('bad visibility -> 400', r.status === 400)
  r = await req('GET', '/api/rooms')
  check('lobby 200', r.status === 200 && Array.isArray(r.json?.rooms), JSON.stringify(r.json))
  check('lobby hides rooms with no stream', !r.json.rooms.some((x) => x.code === pub.code))
  check('lobby never lists private', !r.json.rooms.some((x) => x.code === room.code))
  check('lobby has cache header', /max-age=5/.test(r.headers.get('cache-control') ?? ''))
  check('lobby has no secrets', !/hostKey|token/.test(JSON.stringify(r.json)))
  r = await req('POST', `/api/rooms/${pub.code}/visibility`, { hostKey: 'wrong', visibility: 'private' })
  check('visibility wrong key -> 403', r.status === 403)
  r = await req('POST', `/api/rooms/${pub.code}/visibility`, { hostKey: pub.hostKey, visibility: 'nope' })
  check('visibility bad value -> 400', r.status === 400)
  r = await req('POST', `/api/rooms/${pub.code}/visibility`, { hostKey: pub.hostKey, visibility: 'private' })
  check('visibility -> private', r.status === 200 && r.json.visibility === 'private')
  r = await req('POST', `/api/rooms/${pub.code}/visibility`, { hostKey: pub.hostKey, visibility: 'public' })
  check('visibility -> public', r.status === 200 && r.json.visibility === 'public')
  r = await req('POST', '/api/rooms/ZZZZZZZZ/visibility', { hostKey: 'k', visibility: 'public' })
  check('visibility unknown room -> 404', r.status === 404)
  // Thumbnails (public rooms only, JPEG <= 50 KB)
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]).toString('base64')
  r = await req('POST', `/api/rooms/${pub.code}/thumb`, { hostKey: 'wrong', image: jpeg })
  check('thumb wrong key -> 403', r.status === 403)
  r = await req('POST', `/api/rooms/${pub.code}/thumb`, { hostKey: pub.hostKey, image: Buffer.from('<svg onload=alert(1)>').toString('base64') })
  check('thumb non-JPEG -> 400', r.status === 400)
  r = await req('POST', `/api/rooms/${pub.code}/thumb`, { hostKey: pub.hostKey, image: 'not base64!' })
  check('thumb bad base64 -> 400', r.status === 400)
  r = await req('POST', `/api/rooms/${pub.code}/thumb`, { hostKey: pub.hostKey, image: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(60 * 1024)]).toString('base64') })
  check('thumb too big -> 400/413', r.status === 400 || r.status === 413, r.status)
  r = await req('POST', `/api/rooms/${pub.code}/thumb`, { hostKey: pub.hostKey, image: jpeg })
  check('thumb ok', r.status === 200)
  let img = await fetch(`${BASE}/api/rooms/${pub.code}/thumb.jpg?v=1`)
  check('thumb served as jpeg + nosniff, private cache', img.headers.get('cache-control')?.startsWith('private') && img.status === 200 && img.headers.get('content-type') === 'image/jpeg' && img.headers.get('x-content-type-options') === 'nosniff')
  await req('POST', `/api/rooms/${pub.code}/visibility`, { hostKey: pub.hostKey, visibility: 'private' })
  img = await fetch(`${BASE}/api/rooms/${pub.code}/thumb.jpg?v=1`)
  check('private -> thumb gone', img.status === 404)
  r = await req('POST', `/api/rooms/${pub.code}/thumb`, { hostKey: pub.hostKey, image: jpeg })
  check('thumb on private room -> 409', r.status === 409)
  await req('POST', `/api/rooms/${pub.code}/visibility`, { hostKey: pub.hostKey, visibility: 'public' })
  img = await fetch(`${BASE}/api/rooms/${pub.code}/thumb.jpg?v=1`)
  check('back to public: old thumb not restored', img.status === 404)
  await req('POST', `/api/rooms/${pub.code}/close`, { hostKey: pub.hostKey })
}

// Moderation: kick / ban / unban / bans (own room, so a ban doesn't block the rest of the run)
{
  const header = (process.env.CLIENT_IP_HEADER ?? '').trim().toLowerCase() || 'none'
  const ipHeaders = header === 'none' ? () => ({}) : (ip) => ({ [header]: ip })
  const post = async (path, body, ip = '203.0.113.10') => {
    const res = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...ipHeaders(ip) }, body: JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
  const mod = (await post('/api/rooms', { name: 'Mod', title: 'Moderation' })).json
  const keyA = 'A'.repeat(24), keyB = 'B'.repeat(24), keyC = 'C'.repeat(24)
  const join = (viewerKey, ip, name = 'Viewer') => post(`/api/rooms/${mod.code}/join`, viewerKey ? { name, viewerKey } : { name }, ip)
  const idOf = (res) => claims(res.json.token).sub

  r = await join(keyA, '203.0.113.21', 'Troll')
  check('join with viewerKey 200', r.status === 200)
  const troll = idOf(r)
  check('viewer token lives 5 min', (() => { const c = claims(r.json.token); return c.exp - c.nbf <= 300 })())
  const trollTab2 = idOf(await join(keyA, '203.0.113.21', 'Troll'))
  const keyD = 'D'.repeat(24)
  const sibling = idOf(await join(keyD, '203.0.113.21', 'Sibling')) // same connection, already watching
  r = await join(null, '203.0.113.30', 'Old page')
  check('join without viewerKey still works', r.status === 200)
  r = await post(`/api/rooms/${mod.code}/join`, { name: 'x', viewerKey: 'short' })
  check('bad viewerKey -> 400', r.status === 400)

  r = await post(`/api/rooms/${mod.code}/kick`, { hostKey: 'wrong', identity: troll })
  check('kick wrong key -> 403', r.status === 403)
  r = await post(`/api/rooms/${mod.code}/kick`, { hostKey: mod.hostKey, identity: claims(mod.token).sub })
  check('kick host identity -> 400', r.status === 400)
  r = await post(`/api/rooms/${mod.code}/kick`, { hostKey: mod.hostKey, identity: troll })
  check('kick (not connected) -> 200', r.status === 200, JSON.stringify(r.json))
  r = await join(keyA, '203.0.113.21', 'Troll')
  check('kicked viewer can rejoin', r.status === 200)

  r = await post(`/api/rooms/${mod.code}/ban`, { hostKey: mod.hostKey, identity: 'viewer-00000000-0000-0000-0000-000000000000' })
  check('ban unknown viewer -> 404', r.status === 404)
  r = await post(`/api/rooms/${mod.code}/ban`, { hostKey: 'wrong', identity: troll })
  check('ban wrong key -> 403', r.status === 403)
  r = await post(`/api/rooms/${mod.code}/ban`, { hostKey: mod.hostKey, identity: troll })
  check('ban 200 with banId + name', r.status === 200 && r.json.banId && r.json.name === 'Troll', JSON.stringify(r.json))
  const banId = r.json?.banId
  check('ban covers every join from that browser (2 tabs + rejoin after kick)', r.json?.removed === 3, JSON.stringify(r.json))
  check('ban response has no ip / viewerKey', !JSON.stringify(r.json).includes('203.0.113') && !JSON.stringify(r.json).includes(keyA))

  r = await join(keyA, '203.0.113.99')
  check('banned browser (new IP) -> 403', r.status === 403 && r.json?.reason === 'banned', JSON.stringify(r.json))
  r = await join(keyB, '203.0.113.21')
  check('banned IP (new browser) -> 403', r.status === 403)
  r = await join(keyD, '203.0.113.21', 'Sibling')
  check('same IP, browser already in the room before the ban -> 200', r.status === 200, JSON.stringify(r.json))
  void sibling
  if (header !== 'none') {
    r = await join(keyC, '203.0.113.50')
    check('other viewer still joins', r.status === 200)
  }
  r = await post(`/api/rooms/${mod.code}/bans`, { hostKey: mod.hostKey })
  check('bans list', r.status === 200 && r.json.bans.length === 1 && r.json.bans[0].banId === banId, JSON.stringify(r.json))
  check('bans list has no ip', !JSON.stringify(r.json).includes('203.0.113'))
  r = await post(`/api/rooms/${mod.code}/bans`, { hostKey: 'wrong' })
  check('bans wrong key -> 403', r.status === 403)

  r = await post(`/api/rooms/${mod.code}/unban`, { hostKey: mod.hostKey, banId: 'nope' })
  check('unban unknown -> 404', r.status === 404)
  r = await post(`/api/rooms/${mod.code}/unban`, { hostKey: mod.hostKey, banId })
  check('unban 200', r.status === 200)
  r = await join(keyA, '203.0.113.21', 'Troll')
  check('unbanned viewer joins again', r.status === 200)
  void trollTab2

  // LAN / proxy address: ban the browser only, never the address
  if (header !== 'none') {
    const lanTroll = idOf(await join('E'.repeat(24), '10.0.0.5', 'LAN troll'))
    r = await post(`/api/rooms/${mod.code}/ban`, { hostKey: mod.hostKey, identity: lanTroll })
    check('ban on LAN address 200', r.status === 200)
    r = await join('F'.repeat(24), '10.0.0.5', 'New LAN viewer')
    check('LAN address not banned (new browser joins)', r.status === 200, JSON.stringify(r.json))
    r = await join('E'.repeat(24), '10.0.0.9')
    check('LAN-banned browser still refused', r.status === 403)
  }

  // A ban is per room: another room is unaffected
  const other = (await post('/api/rooms', { name: 'H2', title: 'Other' })).json
  const t2 = idOf(await join(keyA, '203.0.113.21', 'Troll'))
  await post(`/api/rooms/${mod.code}/ban`, { hostKey: mod.hostKey, identity: t2 }) // banned in mod again
  r = await post(`/api/rooms/${other.code}/join`, { name: 'Troll', viewerKey: keyA }, '203.0.113.21')
  check('ban is per room', r.status === 200)

  await post(`/api/rooms/${mod.code}/close`, { hostKey: mod.hostKey })

  // Room-code guessing: 20 unknown codes per IP per 10 min, then 429 (other IPs unaffected)
  if (header !== 'none') {
    const guesser = '198.51.100.200'
    let last = null
    for (let i = 0; i < 21; i++) {
      const res = await fetch(`${BASE}/api/rooms/ZZZZZZ${String(i).padStart(2, '2').replace(/[01]/g, '9')}`, { headers: ipHeaders(guesser) })
      last = res.status
    }
    check('21st unknown code from one IP -> 429', last === 429, last)
    r = await post(`/api/rooms/${other.code}/join`, { name: 'G', viewerKey: 'G'.repeat(24) }, guesser)
    check('guesser blocked from joining too', r.status === 429 && r.json?.reason === 'too-many-misses')
    r = await post(`/api/rooms/${other.code}/join`, { name: 'Fine', viewerKey: 'H'.repeat(24) }, '198.51.100.201')
    check('other IP unaffected', r.status === 200)
  }
  r = await req('GET', '/api/rooms/ABC234')
  check('old 6-char code format -> 400', r.status === 400)

  // Names / titles: control + direction characters removed
  const bidi = (await post('/api/rooms', { name: 'Ev\u202Eil\u200B', title: 'T\u0007itle\u2066' }, '198.51.100.90')).json
  check('host name + title cleaned', bidi.title === 'Title', JSON.stringify(bidi.title))
  r = await post(`/api/rooms/${bidi.code}/join`, { name: '\u202E\u200F' }, '198.51.100.90')
  check('name of only invisible chars -> 400', r.status === 400)
  r = await post(`/api/rooms/${bidi.code}/join`, { name: 'Fam 👨\u200D👩', viewerKey: 'J'.repeat(24) }, '198.51.100.90')
  check('ZWJ emoji kept', r.status === 200 && claims(r.json.token).name === 'Fam 👨\u200D👩', claims(r.json.token ?? 'a.e30.b').name)
  r = await post(`/api/rooms/${bidi.code}/title`, { hostKey: bidi.hostKey, title: '\u202E' }, '198.51.100.90')
  check('title of only invisible chars -> 400', r.status === 400)
  await post(`/api/rooms/${bidi.code}/close`, { hostKey: bidi.hostKey }, '198.51.100.90')

  // Open rooms per public IP
  if (header !== 'none') {
    const capIp = '198.51.100.77'
    const made = []
    let refused = null
    for (let i = 0; i < 12 && !refused; i++) {
      const res = await post('/api/rooms', { name: 'Cap', title: `cap ${i}` }, capIp)
      if (res.status === 200) made.push(res.json)
      else refused = res
    }
    check('per-IP room cap -> 429 too-many-rooms', refused?.status === 429 && refused.json?.reason === 'too-many-rooms', JSON.stringify(refused?.json))
    r = await post('/api/rooms', { name: 'Other', title: 'other ip' }, '198.51.100.78')
    check('other IP still creates', r.status === 200)
    if (r.json?.code) made.push(r.json)
    await post(`/api/rooms/${made[0].code}/close`, { hostKey: made[0].hostKey }, capIp)
    r = await post('/api/rooms', { name: 'Cap', title: 'after close' }, capIp)
    check('closing a room frees a slot', r.status === 200)
    if (r.json?.code) made.push(r.json)
    for (const m of made.slice(1)) await post(`/api/rooms/${m.code}/close`, { hostKey: m.hostKey }, capIp)
  }

  // room_finished webhook frees the room (signed like LiveKit does)
  {
    const gone = (await post('/api/rooms', { name: 'Gone', title: 'finished' })).json
    const body = JSON.stringify({ event: 'room_finished', room: { name: gone.code, creationTime: String(Math.floor(Date.now() / 1000)) }, id: 'EV_test', createdAt: String(Math.floor(Date.now() / 1000)) })
    const at = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET)
    at.sha256 = createHash('sha256').update(body).digest('base64')
    const hook = (auth) => fetch(`${BASE}/api/livekit/webhook`, { method: 'POST', headers: { 'content-type': 'application/webhook+json', authorization: auth }, body })
    let res = await hook('Bearer nope')
    check('webhook bad signature -> 401', res.status === 401)
    res = await hook(await at.toJwt())
    check('webhook signed -> 200', res.status === 200, await res.text())
    r = await req('GET', `/api/rooms/${gone.code}`)
    check('room_finished removes the room', r.status === 404)
  }
  await post(`/api/rooms/${other.code}/close`, { hostKey: other.hostKey })
}

// Rate limits. Keyed by the header in CLIENT_IP_HEADER (same .env as the server).
{
  const header = (process.env.CLIENT_IP_HEADER ?? '').trim().toLowerCase() || 'none'
  const ip = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}`
  if (header === 'none') {
    // Server trusts no header: forged client IPs must NOT get fresh limits.
    const statuses = []
    for (let i = 0; i < 61; i++) {
      const res = await fetch(`${BASE}/api/rooms/${room.code}`, { headers: { 'cf-connecting-ip': ip(), 'x-forwarded-for': ip() } })
      statuses.push(res.status)
    }
    check('forged IP headers ignored (61st -> 429)', statuses.at(-1) === 429, statuses.join(','))
    console.log('(header mode none: later lookups in this run may be rate limited)')
  } else {
    const a = ip()
    let b = ip()
    while (b === a) b = ip()
    // x-forwarded-for: the server takes the last entry, so a forged first entry must not matter
    const value = (who) => (header === 'x-forwarded-for' ? `6.6.6.6, ${who}` : who)
    const get = (who) => fetch(`${BASE}/api/rooms/${room.code}`, { headers: { [header]: value(who) } })
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await get(a)).status)
    check('lookup: 60/min allowed', statuses.slice(0, 60).every((s) => s === 200), statuses.join(','))
    const last = await get(a)
    check('lookup: 61st -> 429', statuses[60] === 429 && last.status === 429)
    check('429 has message', /Too many requests/.test((await last.json()).error ?? ''))
    check('429 has retry header', last.headers.get('retry-after') !== null)
    check('other IP not limited', (await get(b)).status === 200)
    const bad = await fetch(`${BASE}/api/rooms/${room.code}`, { headers: { [header]: 'not-an-ip' } })
    check('invalid header falls back to socket IP', bad.status === 200)
  }
}

r = await req('POST', `/api/rooms/${room.code}/close`, { hostKey: 'wrong' })
check('close wrong key -> 403', r.status === 403)
r = await req('POST', `/api/rooms/${room.code}/close`, { hostKey: room.hostKey })
check('close ok', r.status === 200)
r = await req('GET', `/api/rooms/${room.code}`)
const limitedRun = ((process.env.CLIENT_IP_HEADER ?? '').trim() || 'none') === 'none' // lookups used up above
check('room gone after close', r.status === 404 || (limitedRun && r.status === 429), r.status)
check('livekit room deleted', !(await lkRooms()).includes(room.code))

// Security headers
{
  const page = await fetch(`${BASE}/`)
  const csp = page.headers.get('content-security-policy') ?? ''
  check('lobby page CSP', csp.includes("script-src 'self'") && csp.includes("frame-ancestors 'none'"), csp)
  check('page X-Frame-Options DENY', page.headers.get('x-frame-options') === 'DENY')
  const roomPage = await fetch(`${BASE}/r/ABCD2345`)
  check('room page CSP allows LiveKit', /connect-src 'self' wss?:\/\//.test(roomPage.headers.get('content-security-policy') ?? ''))
  const raw = await fetch(`${BASE}/room.html`)
  check('static html also gets CSP', !!raw.headers.get('content-security-policy'))
  const api = await fetch(`${BASE}/api/health`)
  check('api nosniff + referrer policy', api.headers.get('x-content-type-options') === 'nosniff' && api.headers.get('referrer-policy') === 'same-origin')
  check('api json has no CSP (pages only)', !api.headers.get('content-security-policy'))
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
