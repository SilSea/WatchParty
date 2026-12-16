const { Room, RoomEvent, Track, DisconnectReason } = LivekitClient

const $ = (id) => document.getElementById(id)
const code = location.pathname.split('/').filter(Boolean).pop()?.toUpperCase() ?? ''
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const video = $('video')
const player = $('player')

const { t } = WatchPartyI18n
const JOIN_ERRORS = { 403: 'errBanned', 404: 'errNotFound', 409: 'errFull', 429: 'errRateLimited', 502: 'errLivekit' }

// Random id for this browser, so a host's ban also covers reloads and other tabs (sent on join).
function viewerKey() {
  let key = localStorage.getItem('wp-viewer-key')
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key ?? '')) {
    const bytes = crypto.getRandomValues(new Uint8Array(18))
    key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem('wp-viewer-key', key)
  }
  return key
}
let moderation = null // 'kick' | 'ban', told by the server just before it removes us
/** Error whose text can be re-translated: err.i18n = { key, vars }. */
const i18nError = (key, vars) => Object.assign(new Error(t(key, vars)), { i18n: { key, vars } })
const joinError = (status) => (JOIN_ERRORS[status] ? i18nError(JOIN_ERRORS[status]) : i18nError('errJoin', { status }))
const ICONS = {
  volUp: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
  volDown: 'M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z',
  volOff: 'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z',
  fullscreen: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fullscreenExit: 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
}

let room = null

// =================== Language ===================
WatchPartyI18n.apply()
WatchPartyI18n.mountToggle($('lang'))
WatchPartyI18n.onChange(() => {
  // Re-translate everything rendered from code.
  if (joinErr) $('join-error').textContent = t(joinErr.key, joinErr.vars)
  renderWaiting()
  for (const li of $('messages').querySelectorAll('li.system')) if (li._i18n) li.textContent = t(li._i18n.key, li._i18n.vars)
  updateCount()
  updateHost()
  applyVolume()
  renderFullscreenTitle()
})

// =================== Join ===================
$('join-code').textContent = code
$('name').value = localStorage.getItem('wp-name') ?? ''

// Show the room title before joining (also tells us early if the room is gone).
fetch(`/api/rooms/${code}`)
  .then((r) => (r.ok ? r.json() : Promise.reject(i18nError(JOIN_ERRORS[r.status] ?? 'errNotFound'))))
  .then((info) => { $('join-title').textContent = info.title; document.title = `${info.title} · Watch Party` })
  .catch((err) => {
    showJoinError(err)
    $('join-form').querySelector('button').disabled = true
  })

$('join-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const name = $('name').value.trim()
  if (!name) return
  localStorage.setItem('wp-name', name)
  $('join-form').querySelector('button').disabled = true
  try {
    await join(name)
  } catch (err) {
    showJoinError(err)
    $('join-form').querySelector('button').disabled = false
  }
})

let joinErr = null // { key, vars } of the shown join error, for language switches
function showJoinError(err) {
  joinErr = err?.i18n ?? null
  $('join-error').textContent = err?.message ?? String(err)
  $('join-error').hidden = false
}

async function join(name) {
  const res = await fetch(`/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, viewerKey: viewerKey() }),
  })
  if (!res.ok) throw joinError(res.status)
  const info = await res.json()

  room = new Room({ adaptiveStream: true, dynacast: true })
  room
    .on(RoomEvent.TrackSubscribed, onTrackSubscribed)
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach()
      if (track.kind === Track.Kind.Video) showWaiting('waitingHost')
    })
    .on(RoomEvent.ParticipantConnected, (p) => {
      system('sysJoined', { name: displayName(p) })
      updateCount()
      updateHost()
    })
    .on(RoomEvent.ParticipantDisconnected, (p) => {
      system('sysLeft', { name: displayName(p) })
      updateCount()
      updateHost()
      if (isHost(p)) showWaiting('hostLeftWaiting')
    })
    .on(RoomEvent.DataReceived, onData)
    .on(RoomEvent.RoomMetadataChanged, (metadata) => {
      const title = titleFromMetadata(metadata)
      if (!title || title === $('title').textContent) return
      setTitle(title)
      system('sysNowPlaying', { title })
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, updateUnmute)
    .on(RoomEvent.VideoPlaybackStatusChanged, updateUnmute)
    .on(RoomEvent.Reconnecting, () => system('sysReconnecting'))
    .on(RoomEvent.Reconnected, () => system('sysReconnected'))
    .on(RoomEvent.Disconnected, (reason) => {
      // Removed by the host: the server says kick or ban first; without that note, treat it as a kick
      // (joining again then shows "banned" if it was a ban).
      const removed = reason === DisconnectReason.PARTICIPANT_REMOVED
      const key = reason === DisconnectReason.ROOM_DELETED ? 'hostClosed'
        : removed ? (moderation === 'ban' ? 'banned' : 'kicked')
        : 'disconnected'
      showWaiting(key, { spinner: false, action: key === 'kicked' })
      system(key)
      $('chat-input').disabled = true
      $('chat-form').querySelector('button').disabled = true
    })

  try {
    await room.connect(info.livekitUrl, info.token)
  } catch (err) {
    throw i18nError('errConnect', { detail: err.message ?? err })
  }
  setTitle(titleFromMetadata(room.metadata) ?? info.title)
  $('room-code').textContent = info.code
  setAvatar($('me-avatar'), name)
  $('join').hidden = true
  $('party').hidden = false
  updateCount()
  updateHost()
  system('sysYouJoined', { code: info.code })
  showControls()

  // Unlock audio without awaiting: if the browser's autoplay policy doesn't allow sound yet,
  // startAudio() can stay pending forever (AudioContext.resume() waits for a gesture), which used
  // to freeze the join here. If playback stays blocked, the unmute button is the fallback.
  room.startAudio().catch(() => {}).finally(updateUnmute)
  setTimeout(updateUnmute, 1500)

  // Tracks published before we joined.
  for (const p of room.remoteParticipants.values()) {
    for (const pub of p.trackPublications.values()) {
      if (pub.track) onTrackSubscribed(pub.track)
    }
  }
}

// The host can rename the party live; the server keeps the title in LiveKit room metadata.
function titleFromMetadata(metadata) {
  try {
    const title = JSON.parse(metadata || '{}').title
    return typeof title === 'string' && title.trim() ? title.slice(0, 200) : null
  } catch {
    return null
  }
}

function setTitle(title) {
  $('title').textContent = title
  document.title = `${title} · Watch Party`
}

function onTrackSubscribed(track) {
  track.attach(video) // audio + video share the <video> element
  if (track.kind === Track.Kind.Video) {
    $('waiting').hidden = true
    waitingKey = 'waitingHost'
    renderWaiting()
  }
  applyVolume()
}

let waitingKey = 'waitingHost'
function renderWaiting() {
  $('waiting-text').textContent = t(waitingKey)
}
function showWaiting(key, { spinner = true, action = false } = {}) {
  waitingKey = key
  renderWaiting()
  $('waiting-action').hidden = !action
  $('waiting').querySelector('.spinner').hidden = !spinner
  $('waiting').hidden = false
  showControls()
}

// =================== People ===================
const isHost = (p) => p?.identity?.startsWith('host-') ?? false
const displayName = (p) => `${p?.name || '?'}${isHost(p) ? ` ${t('hostTag')}` : ''}`

function updateCount() {
  if (!room) return
  const viewers = [...room.remoteParticipants.values()].filter((p) => !isHost(p)).length + 1
  $('count').textContent = t('watching', { n: viewers })
}

function updateHost() {
  const host = room && [...room.remoteParticipants.values()].find(isHost)
  $('host-name').textContent = host ? host.name || 'Host' : t('hostAbsent')
  setAvatar($('host-avatar'), host?.name || '?')
}

// First letter/digit (skips Thai leading vowels/marks), coloured by name.
function initial(name) {
  const m = String(name ?? '').match(/[\p{L}\p{N}]/u)
  return m ? m[0].toUpperCase() : '?'
}
function colorFor(name) {
  let h = 0
  for (const ch of String(name ?? '')) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return `hsl(${h % 360} 45% 42%)`
}
function setAvatar(el, name) {
  el.textContent = initial(name)
  el.style.background = colorFor(name)
}

// =================== Chat ===================
// Anyone in the room can send data: a sender gets a small burst, then about one message a second;
// the rest is dropped. The same limit applies to what we send.
const MAX_PACKET = 4096
const CHAT_BURST = 5
const CHAT_PER_SEC = 1
const chatBuckets = new Map() // identity -> { tokens, at }
function allowChat(identity) {
  const now = Date.now()
  const b = chatBuckets.get(identity) ?? { tokens: CHAT_BURST, at: now }
  b.tokens = Math.min(CHAT_BURST, b.tokens + ((now - b.at) / 1000) * CHAT_PER_SEC)
  b.at = now
  chatBuckets.set(identity, b)
  if (b.tokens < 1) return false
  b.tokens -= 1
  return true
}

function onData(payload, participant, _kind, topic) {
  if (payload.byteLength > MAX_PACKET) return
  let msg
  try { msg = JSON.parse(decoder.decode(payload)) } catch { return }
  // Only the server (no participant) may say we're being kicked/banned; viewers can send data too.
  if (topic === 'moderation' && !participant && msg?.type === 'moderation') {
    if (msg.action === 'kick' || msg.action === 'ban') moderation = msg.action
    return
  }
  if (msg?.t === 'chat' && typeof msg.text === 'string' && participant && allowChat(participant.identity)) {
    addMessage(participant?.name || '?', msg.text.slice(0, 500), { host: isHost(participant) })
  }
}

$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('chat-input').value.trim().slice(0, 500)
  if (!text || !room) return
  if (!allowChat(room.localParticipant.identity)) return system('sysSlowDown') // others would drop it anyway
  $('chat-input').value = ''
  try {
    await room.localParticipant.publishData(encoder.encode(JSON.stringify({ t: 'chat', text })), { reliable: true })
    addMessage(room.localParticipant.name || t('me'), text, { self: true })
  } catch {
    $('chat-input').value = text
    system('sysSendFailed')
  }
})

function addMessage(name, text, { host = false, self = false } = {}) {
  const li = document.createElement('li')
  li.className = 'msg'
  const avatar = document.createElement('div')
  avatar.className = 'avatar sm'
  setAvatar(avatar, name)
  const body = document.createElement('div')
  body.className = 'msg-body'
  const who = document.createElement('span')
  who.className = `msg-name${host ? ' host' : ''}${self ? ' self' : ''}`
  who.textContent = name
  const said = document.createElement('span')
  said.className = 'msg-text'
  said.textContent = text // textContent only: no HTML injection
  body.append(who, said)
  li.append(avatar, body)
  appendLi(li)
}

/** System line in the chat; keeps its key so a language switch re-translates it. */
function system(key, vars) {
  const li = document.createElement('li')
  li.className = 'system'
  li._i18n = { key, vars }
  li.textContent = t(key, vars)
  appendLi(li)
}

function appendLi(li) {
  const list = $('messages')
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60
  list.append(li)
  while (list.children.length > 200) list.firstChild.remove()
  if (atBottom) list.scrollTop = list.scrollHeight
}

// =================== Player controls ===================
let volume = Number(localStorage.getItem('wp-volume') ?? 1)
if (!(volume >= 0 && volume <= 1)) volume = 1
let muted = false

function applyVolume() {
  video.volume = volume
  video.muted = muted
  $('volume').value = String(muted ? 0 : volume)
  const off = muted || volume === 0
  $('mute-icon').setAttribute('d', off ? ICONS.volOff : volume < 0.5 ? ICONS.volDown : ICONS.volUp)
  $('mute-btn').title = off ? t('unmute') : t('mute')
}
function setVolume(v) {
  volume = Math.min(1, Math.max(0, v))
  muted = volume === 0
  localStorage.setItem('wp-volume', String(volume))
  applyVolume()
}
function toggleMute() {
  if (muted && volume === 0) volume = 0.5
  muted = !muted
  applyVolume()
}
$('volume').addEventListener('input', (e) => setVolume(Number(e.target.value)))
$('mute-btn').addEventListener('click', toggleMute)
applyVolume()

function toggleTheater() {
  const on = document.body.classList.toggle('theater')
  localStorage.setItem('wp-theater', on ? '1' : '0')
}
if (localStorage.getItem('wp-theater') === '1') document.body.classList.add('theater')
$('theater-btn').addEventListener('click', toggleTheater)

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else player.requestFullscreen().catch(() => {})
}
$('fullscreen-btn').addEventListener('click', toggleFullscreen)
video.addEventListener('dblclick', toggleFullscreen)
function renderFullscreenTitle() {
  $('fullscreen-btn').title = document.fullscreenElement === player ? t('fullscreenExit') : t('fullscreen')
}
renderFullscreenTitle()
document.addEventListener('fullscreenchange', () => {
  const fs = document.fullscreenElement === player
  $('fullscreen-icon').setAttribute('d', fs ? ICONS.fullscreenExit : ICONS.fullscreen)
  renderFullscreenTitle()
})

if (!document.pictureInPictureEnabled) $('pip-btn').hidden = true
$('pip-btn').addEventListener('click', async () => {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture()
    else await video.requestPictureInPicture()
  } catch { /* no video yet */ }
})

// Show the "click to play" button while the browser blocks audio or the video element is stuck paused.
function updateUnmute() {
  if (!room) return
  const videoStuck = !!video.srcObject && video.paused
  $('unmute').hidden = room.canPlaybackAudio && room.canPlaybackVideo && !videoStuck
}

$('unmute').addEventListener('click', async () => {
  // This click is a fresh user gesture: everything below is allowed now.
  await Promise.allSettled([room?.startAudio(), room?.startVideo?.(), video.play()])
  updateUnmute()
})

// Auto-hide controls + cursor after 3s without mouse movement (stay visible while waiting).
let idleTimer = null
function showControls() {
  player.classList.remove('idle')
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if ($('waiting').hidden && !$('controls').matches(':hover')) player.classList.add('idle')
  }, 3000)
}
player.addEventListener('mousemove', showControls)
player.addEventListener('mouseleave', () => { if ($('waiting').hidden) player.classList.add('idle') })
player.addEventListener('focusin', showControls)

// Keyboard shortcuts (ignored while typing).
document.addEventListener('keydown', (e) => {
  if ($('party').hidden || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  const actions = {
    f: toggleFullscreen,
    m: toggleMute,
    t: toggleTheater,
    ArrowUp: () => setVolume(volume + 0.05),
    ArrowDown: () => setVolume(volume - 0.05),
  }
  const act = actions[e.key] ?? actions[e.key.toLowerCase()]
  if (!act) return
  e.preventDefault()
  act()
  showControls()
})

// After a kick: back to the join card (same name), a fresh join.
$('waiting-action').addEventListener('click', () => location.reload())

let copyTimer = null
$('copy-link').addEventListener('click', async () => {
  await navigator.clipboard.writeText(`${location.origin}/r/${code}`).catch(() => {})
  const label = $('copy-label')
  label.textContent = t('copied')
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => { label.textContent = t('copyLink') }, 1500)
})
