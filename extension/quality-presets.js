// Video quality presets + auto-adjust logic. Shared by offscreen (encoder control),
// popup and side panel (labels). Pure functions only, so it can be unit-tested in Node.
;(function (root) {
  const PRESETS = {
    '1080p60': { label: '1080p 60fps', height: 1080, fps: 60, bitrate: 10_000_000 },
    '1080p30': { label: '1080p 30fps', height: 1080, fps: 30, bitrate: 6_000_000 },
    '720p60': { label: '720p 60fps', height: 720, fps: 60, bitrate: 5_000_000 },
    '720p30': { label: '720p 30fps', height: 720, fps: 30, bitrate: 3_000_000 },
    '480p30': { label: '480p 30fps', height: 480, fps: 30, bitrate: 1_200_000 },
  }

  // Auto mode walks this ladder (best first). It starts at AUTO_START and only climbs to
  // 60 fps when the captured content itself runs at ~60 fps.
  const AUTO_LADDER = ['1080p60', '1080p30', '720p30', '480p30']
  const AUTO_START = '1080p30'
  const DOWN_AFTER = 3 // struggling samples in a row (2 s each) before stepping down
  const UP_AFTER = 15 // healthy samples in a row before trying one step up
  const SETTLE = 2 // samples ignored right after a change while the encoder adapts
  // The first seconds after every (re)start are noisy (encoder warm-up, bandwidth ramp-up): ignore 10 s.
  const START_SETTLE = 5

  /**
   * The encoder can't keep up: CPU limited, or sending well below what the tab produces.
   * A `bandwidth` limit alone doesn't count: with maintain-framerate WebRTC already lowers the
   * resolution to fit (and reports `bandwidth` all through its ramp-up after start); a lower preset
   * only helps once the frame rate itself suffers, which the fps check catches.
   */
  function isStruggling(sample, preset) {
    if (sample.limit === 'cpu') return true
    const expected = Math.min(preset.fps, sample.sourceFps || preset.fps)
    if (expected < 15) return false // static page / paused video: nothing to judge
    return sample.sendFps < expected * 0.8
  }

  function initialAutoState() {
    return { preset: AUTO_START, bad: 0, good: 0, settle: START_SETTLE, upNeeded: UP_AFTER }
  }

  /**
   * One auto-adjust tick. `sample` = { sendFps, sourceFps, limit }.
   * Returns the next state; `state.preset` changes when quality should move.
   */
  function autoStep(state, sample) {
    const s = { ...state }
    if (s.settle > 0) { s.settle--; return s }
    const idx = AUTO_LADDER.indexOf(s.preset)
    if (idx < 0) return initialAutoState()

    if (isStruggling(sample, PRESETS[s.preset])) { s.bad++; s.good = 0 } else { s.good++; s.bad = 0 }

    if (s.bad >= DOWN_AFTER && idx < AUTO_LADDER.length - 1) {
      // Each failed climb makes the next climb wait longer (anti-flapping), capped at 2 min.
      return { preset: AUTO_LADDER[idx + 1], bad: 0, good: 0, settle: SETTLE, upNeeded: Math.min(s.upNeeded * 2, 60) }
    }
    if (s.good >= s.upNeeded && idx > 0) {
      const next = AUTO_LADDER[idx - 1]
      if (PRESETS[next].fps > 30 && !(sample.sourceFps > 45)) return { ...s, good: 0 } // content isn't 60 fps
      return { preset: next, bad: 0, good: 0, settle: SETTLE, upNeeded: s.upNeeded }
    }
    return s
  }

  /** Encoding restarted (e.g. first viewer joined after a pause): wait for bandwidth estimation again. */
  function resumeAuto(state) {
    return { ...state, bad: 0, good: 0, settle: START_SETTLE }
  }

  /**
   * 'auto' -> VP8 everywhere. Measured through LiveKit: Chrome/Edge often encode H.264 with
   * OpenH264 (software), which inserts a keyframe at every scene cut; at a capped bitrate the
   * frames around those keyframes get dropped, so fast-cutting videos stutter. VP8 stays smooth.
   */
  function pickCodec(setting) {
    return setting && setting !== 'auto' ? setting : 'vp8'
  }

  /** scaleResolutionDownBy so the encoded height is at most the preset height. */
  function scaleFor(sourceHeight, preset) {
    return sourceHeight > preset.height ? sourceHeight / preset.height : 1
  }

  root.WatchPartyQuality = { PRESETS, AUTO_LADDER, AUTO_START, isStruggling, initialAutoState, autoStep, resumeAuto, pickCodec, scaleFor }
})(globalThis)
