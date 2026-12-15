// Runs in the offscreen document: owns the captured MediaStream and the LiveKit connection.
// (Service workers cannot use getUserMedia or WebRTC.)

const { Room, RoomEvent, Track, AudioPresets } = LivekitClient

let room = null
let stream = null
let audioCtx = null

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
})

async function start({ streamId, token, livekitUrl }) {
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

  // Tab capture mutes the tab for the host; route the audio back to the speakers.
  audioCtx = new AudioContext()
  audioCtx.createMediaStreamSource(stream).connect(audioCtx.destination)

  const [videoTrack] = stream.getVideoTracks()
  const [audioTrack] = stream.getAudioTracks()
  videoTrack.contentHint = 'motion' // favour smooth motion over sharp text
  videoTrack.addEventListener('ended', () => notify('ended', { reason: 'Tab capture stopped' }))

  room = new Room({ adaptiveStream: false, dynacast: true })
  room
    .on(RoomEvent.ParticipantConnected, reportViewers)
    .on(RoomEvent.ParticipantDisconnected, reportViewers)
    .on(RoomEvent.Disconnected, () => {
      if (room) notify('ended', { reason: 'Disconnected from LiveKit' })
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

  reportViewers()
}

function stop() {
  const r = room
  room = null // so the Disconnected handler doesn't report a failure
  r?.disconnect()
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  audioCtx?.close()
  audioCtx = null
}

function reportViewers() {
  if (!room) return
  notify('viewers', { count: room.remoteParticipants.size })
}

function notify(type, data = {}) {
  chrome.runtime.sendMessage({ target: 'background', type, ...data }).catch(() => {})
}
