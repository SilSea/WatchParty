// Runs in the offscreen document: owns the captured MediaStream and the LiveKit connection.
// (Service workers cannot use getUserMedia or WebRTC.)

const { Room, RoomEvent, Track, AudioPresets } = LivekitClient
const Q = WatchPartyQuality
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const MAX_CHAT = 500
const STATS_EVERY_MS = 2000

let room = null
let stream = null
let audioCtx = null
let monitorGain = null // host's own speakers only; viewers always get full volume
let monitor = { volume: 1, muted: false }

let videoPub = null
let audioPub = null
let qualitySetting = 'auto' // 'auto' or a key of Q.PRESETS
let currentPreset = Q.AUTO_START
let autoState = Q.initialAutoState()
let statsTimer = null
let prevOut = null
let wasPaused = true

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
  if (msg.type === 'switch') {
    switchTab(msg.streamId).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err.message ?? String(err) }),
    )
    return true
  }
  if (msg.type === 'quality') {
    setQuality(msg.quality).then(() => sendResponse({ ok: true }), (err) => sendResponse({ ok: false, error: String(err) }))
    return true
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

async function start({ streamId, token, livekitUrl, monitor: initialMonitor, quality, codec }) {
  if (initialMonitor) monitor = { ...monitor, ...initialMonitor }
  qualitySetting = quality === 'auto' || Q.PRESETS[quality] ? quality : 'auto'
  currentPreset = qualitySetting === 'auto' ? Q.AUTO_START : qualitySetting
  autoState = Q.initialAutoState()

  stream = await captureTab(streamId)
  startMonitor(stream)
  const [videoTrack] = stream.getVideoTracks()
  const [audioTrack] = stream.getAudioTracks()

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
  // falls back to its screen-share preset (2.5 Mbps @ 15 fps). Single layer (no simulcast): the
  // host encodes once. H.264 by default so Windows/macOS can use the GPU's hardware encoder.
  const preset = Q.PRESETS[currentPreset]
  const encoding = { maxBitrate: preset.bitrate, maxFramerate: preset.fps }
  videoPub = await room.localParticipant.publishTrack(videoTrack, {
    name: 'tab-video',
    source: Track.Source.ScreenShare,
    simulcast: false,
    videoCodec: Q.pickCodec(codec, navigator.userAgentData?.platform ?? navigator.platform),
    screenShareEncoding: encoding,
    videoEncoding: encoding,
    degradationPreference: 'maintain-framerate',
  })
  await applyPreset(currentPreset)

  if (audioTrack) {
    audioPub = await room.localParticipant.publishTrack(audioTrack, {
      name: 'tab-audio',
      source: Track.Source.ScreenShareAudio,
      audioPreset: AudioPresets.musicHighQualityStereo,
      dtx: false, // DTX is for speech; it hurts music/movie audio
      red: true,
    })
  }

  reportMembers()
  prevOut = null
  wasPaused = true
  statsTimer = setInterval(() => collectStats().catch(() => {}), STATS_EVERY_MS)
}

// Capture at the ceiling (1080p60); the encoder is then limited per preset, so quality can
// change live without re-capturing.
async function captureTab(streamId) {
  const captured = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
        maxWidth: 1920,
        maxHeight: 1080,
        maxFrameRate: 60,
      },
    },
  })
  const [videoTrack] = captured.getVideoTracks()
  videoTrack.contentHint = 'motion' // favour smooth motion over sharp text
  // Only the live capture may end the party; tracks we stop ourselves (switch/stop) don't fire 'ended'.
  videoTrack.addEventListener('ended', () => {
    if (stream === captured) notify('ended', { reason: 'การจับภาพแท็บหยุดลง (แท็บถูกปิดหรือ browser หยุดให้)' })
  })
  return captured
}

// Tab capture mutes the tab for the host; route the audio back to the speakers through a gain
// node so the host can turn their own sound down/off. The published track is the raw capture,
// so viewers are unaffected.
function startMonitor(captured) {
  audioCtx?.close()
  audioCtx = new AudioContext()
  monitorGain = audioCtx.createGain()
  monitorGain.gain.value = 0
  if (captured.getAudioTracks().length) {
    audioCtx.createMediaStreamSource(captured).connect(monitorGain).connect(audioCtx.destination)
  }
  applyMonitor()
}

/**
 * Stream a different tab without leaving the room: swap the source of the published tracks
 * (replaceTrack), so viewers keep their subscription. On failure the old tab keeps streaming.
 */
async function switchTab(streamId) {
  if (!room || !videoPub?.track) throw new Error('ยังไม่ได้ stream')
  const next = await captureTab(streamId) // throws -> nothing changed yet
  const [videoTrack] = next.getVideoTracks()
  const [audioTrack] = next.getAudioTracks()
  try {
    await videoPub.track.replaceTrack(videoTrack, { userProvidedTrack: true, stopProcessor: false })
    if (audioTrack && audioPub?.track) await audioPub.track.replaceTrack(audioTrack, { userProvidedTrack: true })
  } catch (err) {
    next.getTracks().forEach((t) => t.stop())
    throw err
  }
  const old = stream
  stream = next
  startMonitor(next)
  old?.getTracks().forEach((t) => t.stop()) // releases the old tab (its sound comes back)
  prevOut = null
  await applyPreset(currentPreset) // keep the quality cap (scale depends on the new tab's size)
  if (qualitySetting === 'auto') autoState = Q.resumeAuto(autoState)
}

/** Limit the encoder to a preset (resolution, fps, bitrate) without touching the capture. */
async function applyPreset(name) {
  const preset = Q.PRESETS[name]
  const sender = videoPub?.track?.sender
  if (!preset || !sender) return
  currentPreset = name
  const params = sender.getParameters()
  if (!params.encodings?.length) return
  const sourceHeight = videoPub.track.mediaStreamTrack.getSettings().height ?? preset.height
  const enc = params.encodings[0] // keep `active` as LiveKit (dynacast) set it
  enc.maxBitrate = preset.bitrate
  enc.maxFramerate = preset.fps
  enc.scaleResolutionDownBy = Q.scaleFor(sourceHeight, preset)
  await sender.setParameters(params)
}

async function setQuality(quality) {
  if (quality === 'auto') {
    qualitySetting = 'auto'
    autoState = { ...Q.initialAutoState(), preset: Q.AUTO_LADDER.includes(currentPreset) ? currentPreset : Q.AUTO_START }
    await applyPreset(autoState.preset)
  } else if (Q.PRESETS[quality]) {
    qualitySetting = quality
    await applyPreset(quality)
  }
}

async function collectStats() {
  const sender = videoPub?.track?.sender
  if (!room || !sender) return
  const report = await sender.getStats()
  let out, source
  report.forEach((s) => {
    if (s.type === 'outbound-rtp' && s.kind === 'video') out = s
    if (s.type === 'media-source' && s.kind === 'video') source = s
  })
  if (!out) return
  const codec = out.codecId ? report.get(out.codecId) : null
  const kbps = prevOut ? Math.round(((out.bytesSent - prevOut.bytesSent) * 8) / (out.timestamp - prevOut.timestamp)) : null
  prevOut = out

  // With no viewers LiveKit pauses encoding (dynacast): nothing to measure.
  const paused = out.active === false || room.remoteParticipants.size === 0
  const sample = {
    sendFps: Math.round(out.framesPerSecond ?? 0),
    sourceFps: Math.round(source?.framesPerSecond ?? 0),
    width: out.frameWidth ?? 0,
    height: out.frameHeight ?? 0,
    kbps,
    limit: out.qualityLimitationReason ?? 'none',
    codec: codec?.mimeType?.split('/')[1] ?? '',
    encoder: out.encoderImplementation ?? '',
    hardware: typeof out.powerEfficientEncoder === 'boolean' ? out.powerEfficientEncoder : null,
  }

  if (paused) wasPaused = true
  else if (wasPaused) { wasPaused = false; autoState = Q.resumeAuto(autoState) }
  if (qualitySetting === 'auto' && !paused) {
    autoState = Q.autoStep(autoState, sample)
    if (autoState.preset !== currentPreset) await applyPreset(autoState.preset)
  }
  notify('stats', { stats: { ...sample, paused, preset: currentPreset, auto: qualitySetting === 'auto' } })
}

function stop() {
  clearInterval(statsTimer)
  statsTimer = null
  videoPub = null
  audioPub = null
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
