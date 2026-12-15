const { Room, RoomEvent, Track } = LivekitClient

const $ = (id) => document.getElementById(id)
const code = location.pathname.split('/').filter(Boolean).pop()?.toUpperCase() ?? ''
const encoder = new TextEncoder()
const decoder = new TextDecoder()

let room = null

$('join-code').textContent = code
$('name').value = localStorage.getItem('wp-name') ?? ''

// Show the room title before joining (also tells us early if the room is gone).
fetch(`/api/rooms/${code}`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error('ไม่พบห้องนี้ หรือห้องปิดไปแล้ว'))))
  .then((info) => { $('join-title').textContent = info.title })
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
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'เข้าห้องไม่ได้')
  const info = await res.json()

  room = new Room({ adaptiveStream: true, dynacast: true })
  room
    .on(RoomEvent.TrackSubscribed, onTrackSubscribed)
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach()
      if (track.kind === Track.Kind.Video) $('waiting').hidden = false
    })
    .on(RoomEvent.ParticipantConnected, (p) => { system(`${p.name} เข้าห้อง`); updateCount() })
    .on(RoomEvent.ParticipantDisconnected, (p) => { system(`${p.name} ออกจากห้อง`); updateCount() })
    .on(RoomEvent.DataReceived, onData)
    .on(RoomEvent.AudioPlaybackStatusChanged, () => { $('unmute').hidden = room.canPlaybackAudio })
    .on(RoomEvent.Reconnecting, () => system('การเชื่อมต่อหลุด กำลังต่อใหม่…'))
    .on(RoomEvent.Reconnected, () => system('ต่อกลับมาแล้ว'))
    .on(RoomEvent.Disconnected, () => {
      $('waiting').hidden = false
      $('waiting').textContent = 'หลุดจากห้อง หรือ host ปิดห้องแล้ว'
    })

  await room.connect(info.livekitUrl, info.token)
  // We're inside the submit click, so this satisfies the autoplay policy.
  await room.startAudio().catch(() => {})

  $('title').textContent = info.title
  $('join').hidden = true
  $('party').hidden = false
  updateCount()
  system(`เข้าห้อง ${info.code} แล้ว`)

  // Tracks published before we joined.
  for (const p of room.remoteParticipants.values()) {
    for (const pub of p.trackPublications.values()) {
      if (pub.track) onTrackSubscribed(pub.track)
    }
  }
}

function onTrackSubscribed(track) {
  if (track.kind === Track.Kind.Video) {
    track.attach($('video'))
    $('waiting').hidden = true
  } else if (track.kind === Track.Kind.Audio) {
    track.attach($('video'))
    $('video').volume = Number($('volume').value)
  }
}

function updateCount() {
  if (!room) return
  const viewers = [...room.remoteParticipants.values()].filter((p) => !p.identity.startsWith('host-')).length + 1
  $('count').textContent = `${viewers} คนดูอยู่`
}

// ---- Chat over LiveKit data channel ----
function onData(payload, participant) {
  let msg
  try { msg = JSON.parse(decoder.decode(payload)) } catch { return }
  if (msg?.t === 'chat' && typeof msg.text === 'string') {
    addMessage(participant?.name ?? '?', msg.text.slice(0, 500))
  }
}

$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('chat-input').value.trim()
  if (!text || !room) return
  $('chat-input').value = ''
  await room.localParticipant.publishData(encoder.encode(JSON.stringify({ t: 'chat', text })), { reliable: true })
  addMessage(room.localParticipant.name ?? 'ฉัน', text)
})

function addMessage(who, text) {
  const li = document.createElement('li')
  const name = document.createElement('span')
  name.className = 'who'
  name.textContent = who
  li.append(name, document.createTextNode(text)) // textContent only: no HTML injection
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
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40
  list.append(li)
  while (list.children.length > 200) list.firstChild.remove()
  if (atBottom) list.scrollTop = list.scrollHeight
}

// ---- Player controls ----
$('volume').addEventListener('input', (e) => { $('video').volume = Number(e.target.value) })
$('fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.querySelector('.stage').requestFullscreen()
})
$('unmute').addEventListener('click', async () => {
  await room?.startAudio()
  $('unmute').hidden = room?.canPlaybackAudio ?? true
})
