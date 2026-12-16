const { Room, RoomEvent, Track, DisconnectReason } = LivekitClient

const $ = (id) => document.getElementById(id)
const code = location.pathname.split('/').filter(Boolean).pop()?.toUpperCase() ?? ''
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const video = $('video')
const player = $('player')

const WAITING_TEXT = 'รอ host เริ่ม stream…'
const JOIN_ERRORS = {
  404: 'ไม่พบห้องนี้ หรือห้องปิดไปแล้ว',
  409: 'ห้องเต็มแล้ว',
  429: 'ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่',
  502: 'Server มีปัญหา (ต่อ LiveKit ไม่ได้) ลองใหม่อีกครั้ง',
}
const ICONS = {
  volUp: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
  volDown: 'M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z',
  volOff: 'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z',
  fullscreen: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fullscreenExit: 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
}

let room = null

// =================== Join ===================
$('join-code').textContent = code
$('name').value = localStorage.getItem('wp-name') ?? ''

// Show the room title before joining (also tells us early if the room is gone).
fetch(`/api/rooms/${code}`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(JOIN_ERRORS[r.status] ?? JOIN_ERRORS[404]))))
  .then((info) => { $('join-title').textContent = info.title; document.title = `${info.title} · Watch Party` })
  .catch((err) => {
    showJoinError(err.message)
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
    showJoinError(err.message ?? String(err))
    $('join-form').querySelector('button').disabled = false
  }
})

function showJoinError(msg) {
  $('join-error').textContent = msg
  $('join-error').hidden = false
}

async function join(name) {
  const res = await fetch(`/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!res.ok) throw new Error(JOIN_ERRORS[res.status] ?? `เข้าห้องไม่ได้ (${res.status})`)
  const info = await res.json()

  room = new Room({ adaptiveStream: true, dynacast: true })
  room
    .on(RoomEvent.TrackSubscribed, onTrackSubscribed)
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach()
      if (track.kind === Track.Kind.Video) showWaiting(WAITING_TEXT)
    })
    .on(RoomEvent.ParticipantConnected, (p) => {
      system(`${displayName(p)} เข้าห้อง`)
      updateCount()
      updateHost()
    })
    .on(RoomEvent.ParticipantDisconnected, (p) => {
      system(`${displayName(p)} ออกจากห้อง`)
      updateCount()
      updateHost()
      if (isHost(p)) showWaiting('host หลุดออกจากห้อง รอ host กลับมา…')
    })
    .on(RoomEvent.DataReceived, onData)
    .on(RoomEvent.RoomMetadataChanged, (metadata) => {
      const title = titleFromMetadata(metadata)
      if (!title || title === $('title').textContent) return
      setTitle(title)
      system(`กำลังเล่น: ${title}`)
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, updateUnmute)
    .on(RoomEvent.VideoPlaybackStatusChanged, updateUnmute)
    .on(RoomEvent.Reconnecting, () => system('การเชื่อมต่อหลุด กำลังต่อใหม่…'))
    .on(RoomEvent.Reconnected, () => system('ต่อกลับมาแล้ว'))
    .on(RoomEvent.Disconnected, (reason) => {
      const text = reason === DisconnectReason.ROOM_DELETED
        ? 'host ปิดห้องแล้ว'
        : 'หลุดจากห้อง — โหลดหน้าใหม่เพื่อเข้าอีกครั้ง'
      showWaiting(text, { spinner: false })
      system(text)
      $('chat-input').disabled = true
      $('chat-form').querySelector('button').disabled = true
    })

  try {
    await room.connect(info.livekitUrl, info.token)
  } catch (err) {
    throw new Error(`เชื่อมต่อห้องไม่สำเร็จ (${err.message ?? err})`)
  }
  setTitle(titleFromMetadata(room.metadata) ?? info.title)
  $('room-code').textContent = info.code
  setAvatar($('me-avatar'), name)
  $('join').hidden = true
  $('party').hidden = false
  updateCount()
  updateHost()
  system(`เข้าห้อง ${info.code} แล้ว`)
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
    $('waiting-text').textContent = WAITING_TEXT
  }
  applyVolume()
}

function showWaiting(text, { spinner = true } = {}) {
  $('waiting-text').textContent = text
  $('waiting').querySelector('.spinner').hidden = !spinner
  $('waiting').hidden = false
  showControls()
}

// =================== People ===================
const isHost = (p) => p?.identity?.startsWith('host-') ?? false
const displayName = (p) => `${p?.name || '?'}${isHost(p) ? ' (host)' : ''}`

function updateCount() {
  if (!room) return
  const viewers = [...room.remoteParticipants.values()].filter((p) => !isHost(p)).length + 1
  $('count').textContent = `กำลังดู ${viewers} คน`
}

function updateHost() {
  const host = room && [...room.remoteParticipants.values()].find(isHost)
  $('host-name').textContent = host ? host.name || 'Host' : 'host ยังไม่อยู่ในห้อง'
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
function onData(payload, participant) {
  let msg
  try { msg = JSON.parse(decoder.decode(payload)) } catch { return }
  if (msg?.t === 'chat' && typeof msg.text === 'string') {
    addMessage(participant?.name || '?', msg.text.slice(0, 500), { host: isHost(participant) })
  }
}

$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('chat-input').value.trim().slice(0, 500)
  if (!text || !room) return
  $('chat-input').value = ''
  try {
    await room.localParticipant.publishData(encoder.encode(JSON.stringify({ t: 'chat', text })), { reliable: true })
    addMessage(room.localParticipant.name || 'ฉัน', text, { self: true })
  } catch {
    $('chat-input').value = text
    system('ส่งข้อความไม่สำเร็จ')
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

function system(text) {
  const li = document.createElement('li')
  li.className = 'system'
  li.textContent = text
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
  $('mute-btn').title = off ? 'เปิดเสียง (m)' : 'ปิดเสียง (m)'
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
document.addEventListener('fullscreenchange', () => {
  const fs = document.fullscreenElement === player
  $('fullscreen-icon').setAttribute('d', fs ? ICONS.fullscreenExit : ICONS.fullscreen)
  $('fullscreen-btn').title = fs ? 'ออกจากเต็มจอ (f)' : 'เต็มจอ (f)'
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

$('copy-link').addEventListener('click', async () => {
  await navigator.clipboard.writeText(`${location.origin}/r/${code}`).catch(() => {})
  const label = $('copy-link').querySelector('span')
  label.textContent = 'คัดลอกแล้ว'
  setTimeout(() => { label.textContent = 'คัดลอกลิงก์' }, 1500)
})
