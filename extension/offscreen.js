// Runs in the offscreen document: owns the captured MediaStream and the LiveKit connection.
// (Service workers cannot use getUserMedia or WebRTC.)

const { Room, RoomEvent, Track, AudioPresets } = LivekitClient
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const MAX_CHAT = 500

let room = null
let stream = null
let audioCtx = null
let monitorGain = null // host's own speakers only; viewers always get full volume
let monitor = { volume: 1, muted: false }

function applyMonitor() {
  if (!monitorGain || !audioCtx) return
  const level = monitor.muted ? 0 : Math.min(1, Math.max(0, Number(monitor.volume) || 0))
  monitorGain.gain.setTargetAtTime(level, audioCtx.currentTime, 0.02) // short ramp, no clicks
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return
  if (msg.type === 'start') {
    start(msg).then(
      () => sendResponse({ ok: true }),
      (err) => { stop(); sendResponse({ ok: false, error: err.message ?? String(err) }) },
    )
    return true
  }
  if (msg.type === 'stop') {
    stop()
    sendResponse({ ok: true })
  }
  if (msg.type === 'monitor') {
    monitor = { ...monitor, ...msg.monitor }
    applyMonitor()
    sendResponse({ ok: true })
  }
  if (msg.type === 'chat-send') {
    sendChat(msg.text).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err.message ?? String(err) }),
    )
    return true
  }
})

async function sendChat(text) {
  if (!room) throw new Error('Not connected')
  const payload = encoder.encode(JSON.stringify({ t: 'chat', text: String(text).slice(0, MAX_CHAT) }))
  await room.localParticipant.publishData(payload, { reliable: true })
}

function onData(payload, participant) {
  let msg
  try { msg = JSON.parse(decoder.decode(payload)) } catch { return }
  if (msg?.t !== 'chat' || typeof msg.text !== 'string') return
  notify('chat-in', { from: participant?.name || participant?.identity || '?', text: msg.text.slice(0, MAX_CHAT), ts: Date.now() })
}

async function start({ streamId, token, livekitUrl, monitor: initialMonitor }) {
  if (initialMonitor) monitor = { ...monitor, ...initialMonitor }
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
        maxWidth: 1920,
        maxHeight: 1080,
        maxFrameRate: 30,
      },
    },
  })

  // Tab capture mutes the tab for the host; route the audio back to the speakers through a gain
  // node so the host can turn their own sound down/off. The published track is the raw capture,
  // so viewers are unaffected.
  audioCtx = new AudioContext()
  monitorGain = audioCtx.createGain()
  audioCtx.createMediaStreamSource(stream).connect(monitorGain).connect(audioCtx.destination)
  monitorGain.gain.value = 0
  applyMonitor()

  const [videoTrack] = stream.getVideoTracks()
  const [audioTrack] = stream.getAudioTracks()
  videoTrack.contentHint = 'motion' // favour smooth motion over sharp text
  videoTrack.addEventListener('ended', () => notify('ended', { reason: 'การจับภาพแท็บหยุดลง (แท็บถูกปิดหรือ browser หยุดให้)' }))

  room = new Room({ adaptiveStream: false, dynacast: true })
  room
    .on(RoomEvent.ParticipantConnected, reportMembers)
    .on(RoomEvent.ParticipantDisconnected, reportMembers)
    .on(RoomEvent.DataReceived, onData)
    .on(RoomEvent.Reconnecting, () => notify('connection', { state: 'reconnecting' }))
    .on(RoomEvent.Reconnected, () => notify('connection', { state: 'connected' }))
    .on(RoomEvent.Disconnected, () => {
      if (room) notify('ended', { reason: 'หลุดจาก LiveKit และต่อกลับไม่ได้' })
    })

  await room.connect(livekitUrl, token, { autoSubscribe: false })

  // ScreenShare tracks read `screenShareEncoding`, NOT `videoEncoding`; without it livekit-client
  // falls back to its screen-share preset (2.5 Mbps @ 15 fps), which looks blurry and choppy for video.
  // Single layer (no simulcast): small friend groups all want full quality, and the host
  // only has to encode once, which keeps CPU free for 30 fps.
  const encoding = { maxBitrate: 6_000_000, maxFramerate: 30 }
  await room.localParticipant.publishTrack(videoTrack, {
    name: 'tab-video',
    source: Track.Source.ScreenShare,
    simulcast: false,
    screenShareEncoding: encoding,
    videoEncoding: encoding,
    degradationPreference: 'maintain-framerate',
  })

  if (audioTrack) {
    await room.localParticipant.publishTrack(audioTrack, {
      name: 'tab-audio',
      source: Track.Source.ScreenShareAudio,
      audioPreset: AudioPresets.musicHighQualityStereo,
      dtx: false, // DTX is for speech; it hurts music/movie audio
      red: true,
    })
  }

  reportMembers()
}

function stop() {
  const r = room
  room = null // so the Disconnected handler doesn't report a failure
  r?.disconnect()
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  audioCtx?.close()
  audioCtx = null
  monitorGain = null
}

function reportMembers() {
  if (!room) return
  const members = [...room.remoteParticipants.values()].map((p) => ({ identity: p.identity, name: p.name || p.identity }))
  notify('members', { members })
}

function notify(type, data = {}) {
  chrome.runtime.sendMessage({ target: 'background', type, ...data }).catch(() => {})
}
