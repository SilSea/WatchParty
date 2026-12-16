// Thai / English UI strings + a tiny translator, shared by popup, side panel, background and offscreen.
// Language setting lives in chrome.storage.local `lang`: 'auto' (browser language) | 'th' | 'en'.
// HTML: data-i18n="key" (text), data-i18n-placeholder, data-i18n-title, data-i18n-aria (aria-label).
// Strings may contain {name} placeholders: t('viewers', { n: 3 }).
;(function (root) {
  const STRINGS = {
    th: {
      // popup: start
      yourName: 'ชื่อของคุณ',
      namePlaceholder: 'Host',
      titleLabel: 'ชื่อเรื่อง (ไม่ใส่ = ชื่อคลิป YouTube / ชื่อแท็บ)',
      advanced: 'ขั้นสูง',
      serverUrl: 'Server URL',
      codecLabel: 'Codec (มีผลตอนเริ่ม stream)',
      start: 'เริ่ม stream แท็บนี้',
      starting: 'กำลังเริ่ม…',
      cancel: 'ยกเลิก',
      // popup: live
      liveRoom: 'กำลัง stream · ห้อง {code}',
      copy: 'Copy',
      copied: 'Copied',
      viewersWatching: '{n} คนกำลังดู',
      switchTab: 'ย้าย stream มาแท็บนี้',
      switching: 'กำลังย้าย…',
      openChat: 'เปิดแชท',
      stop: 'หยุด stream',
      shortcutHint: 'ทางลัด: Alt+Shift+S = stream / ย้ายมาแท็บนี้',
      // live title (popup + side panel)
      partyTitle: 'ชื่อเรื่องที่เพื่อนเห็น',
      saveTitle: 'ตั้ง',
      useYouTubeTitle: 'ใช้ชื่อคลิป YouTube',
      titleModeAuto: 'อัตโนมัติ: เปิด YouTube แล้วชื่อคลิปจะขึ้นให้เพื่อนเห็นเอง',
      titleModeManual: 'ตั้งเอง',
      streamTab: 'แท็บที่ stream: {title}',
      // quality / codec
      quality: 'คุณภาพภาพ',
      qualityAuto: 'อัตโนมัติ (แนะนำ)',
      codecAuto: 'อัตโนมัติ (VP8, แนะนำ)',
      codecH264: 'H.264 — อาจกระตุกตอนฉากเปลี่ยนเร็ว',
      codecVp8: 'VP8 — ลื่นสุด',
      codecVp9: 'VP9 — ภาพดีกว่าที่ bitrate เท่ากัน แต่หนัก CPU',
      // my sound
      monitorTitle: 'เสียงฝั่งฉัน',
      monitorHint: 'ปรับแค่ที่คุณได้ยิน เพื่อนยังได้ยินเต็ม · เปิด volume ของ player ในเว็บไว้ 100% แล้วปรับที่นี่แทน',
      monitorHintShort: 'ปรับแค่ที่คุณได้ยิน เพื่อนยังได้ยินเต็ม',
      monitorMute: 'ปิดเสียงฝั่งฉัน (เพื่อนยังได้ยิน)',
      monitorUnmute: 'เปิดเสียงฝั่งฉัน',
      monitorOff: 'ปิดเสียงฝั่งฉัน',
      // side panel
      statusReconnecting: 'การเชื่อมต่อหลุด กำลังต่อใหม่…',
      statusLive: 'กำลัง stream · ห้อง {code} · {n} คนดู',
      statusIdle: 'ยังไม่ได้เริ่ม stream — เริ่มจากปุ่มใน popup',
      statsPaused: 'ยังไม่มีคนดู — พักการ encode ไว้',
      statsSend: 'ส่ง {h}p · {fps} fps (ต้นทาง {src})',
      statsAuto: 'อัตโนมัติ: {preset}',
      encHardware: 'hardware',
      encSoftware: 'software (CPU)',
      warnCpu: 'เครื่องทำงานไม่ทัน (CPU) — ลองลดคุณภาพ',
      warnBandwidth: 'เน็ตขาออกไม่พอ — ลองลดคุณภาพ',
      warnSource: 'browser จับภาพแท็บได้น้อย — ให้แท็บที่ stream มองเห็นได้ อย่าย่อหรือให้หน้าต่างอื่นบัง',
      statsOk: 'ลื่นดี',
      chatPlaceholder: 'พิมพ์ข้อความ…',
      send: 'ส่ง',
      // errors (background / offscreen)
      errServerDown: 'ต่อ server ไม่ได้ ({server}) — เปิด server อยู่ไหม และ URL ถูกไหม',
      errLivekit: 'Server ต่อ LiveKit ไม่ได้ — เปิด docker compose อยู่ไหม',
      errRateLimited: 'เรียก server ถี่เกินไป รอสักครู่แล้วลองใหม่',
      errServerFull: 'Server มีห้องเปิดอยู่เต็มแล้ว (MAX_ROOMS) — ปิดห้องเก่าก่อน',
      errServer: 'Server error {status}',
      errCaptureActive: 'แท็บนี้ถูกจับภาพอยู่แล้ว — หยุดของเดิมก่อน หรือปิดแล้วเปิดแท็บใหม่',
      errCaptureInvoke: 'ให้กด icon Watch Party บนแท็บที่จะ stream แล้วกดเริ่มใหม่',
      errCaptureBrowserPage: 'หน้านี้จับภาพไม่ได้ (หน้าของ browser เอง) — เปิดเว็บวิดีโอก่อน',
      errCaptureFailed: 'จับภาพแท็บไม่สำเร็จ',
      errAlreadyLive: 'กำลัง stream อยู่แล้ว',
      errNotLive: 'ยังไม่ได้ stream',
      errNotStarted: 'ยังไม่ได้เริ่ม stream',
      errSwitchFailed: 'ย้ายแท็บไม่สำเร็จ',
      errEmptyTitle: 'ชื่อว่างไม่ได้',
      errSendFailed: 'ส่งไม่สำเร็จ',
      endedLivekit: 'หลุดจาก LiveKit และต่อกลับไม่ได้',
      endedCapture: 'การจับภาพแท็บหยุดลง (แท็บถูกปิดหรือ browser หยุดให้)',
      // chat system messages
      sysSwitched: 'ย้าย stream มาแท็บใหม่แล้ว',
      sysNowPlaying: 'กำลังเล่น: {title}',
      sysJoined: '{name} เข้าห้อง',
      sysLeft: '{name} ออกจากห้อง',
      langLabel: 'ภาษา',
    },
    en: {
      yourName: 'Your name',
      namePlaceholder: 'Host',
      titleLabel: 'Title (empty = YouTube video / tab title)',
      advanced: 'Advanced',
      serverUrl: 'Server URL',
      codecLabel: 'Codec (applies when you start)',
      start: 'Stream this tab',
      starting: 'Starting…',
      cancel: 'Cancel',
      liveRoom: 'Live · Room {code}',
      copy: 'Copy',
      copied: 'Copied',
      viewersWatching: '{n} watching',
      switchTab: 'Move the stream to this tab',
      switching: 'Moving…',
      openChat: 'Open chat',
      stop: 'Stop stream',
      shortcutHint: 'Shortcut: Alt+Shift+S = stream / move here',
      partyTitle: 'Title your friends see',
      saveTitle: 'Set',
      useYouTubeTitle: 'Use the YouTube title',
      titleModeAuto: 'Auto: the YouTube video title shows up for your friends',
      titleModeManual: 'Set by you',
      streamTab: 'Streaming tab: {title}',
      quality: 'Video quality',
      qualityAuto: 'Auto (recommended)',
      codecAuto: 'Auto (VP8, recommended)',
      codecH264: 'H.264 — may stutter on fast scene cuts',
      codecVp8: 'VP8 — smoothest',
      codecVp9: 'VP9 — sharper at the same bitrate, heavier on CPU',
      monitorTitle: 'My sound',
      monitorHint: 'Only changes what you hear; friends always get full volume · keep the video player at 100% and adjust here',
      monitorHintShort: 'Only changes what you hear; friends always get full volume',
      monitorMute: 'Mute my sound (friends still hear it)',
      monitorUnmute: 'Unmute my sound',
      monitorOff: 'My sound off',
      statusReconnecting: 'Connection lost, reconnecting…',
      statusLive: 'Live · Room {code} · {n} watching',
      statusIdle: 'Not streaming. Start from the popup',
      statsPaused: 'No viewers. Encoding paused',
      statsSend: 'Sending {h}p · {fps} fps (source {src})',
      statsAuto: 'Auto: {preset}',
      encHardware: 'hardware',
      encSoftware: 'software (CPU)',
      warnCpu: 'Your computer can’t keep up (CPU). Try a lower quality',
      warnBandwidth: 'Upload speed too low. Try a lower quality',
      warnSource: 'The browser captures few frames. Keep the streamed tab visible: don’t minimize or cover it',
      statsOk: 'Smooth',
      chatPlaceholder: 'Type a message…',
      send: 'Send',
      errServerDown: 'Can’t reach the server ({server}). Is it running, and is the URL right?',
      errLivekit: 'The server can’t reach LiveKit. Is docker compose running?',
      errRateLimited: 'Too many requests. Wait a moment and try again',
      errServerFull: 'The server has too many open rooms (MAX_ROOMS). Close an old one first',
      errServer: 'Server error {status}',
      errCaptureActive: 'This tab is already being captured. Stop that first, or close and reopen the tab',
      errCaptureInvoke: 'Click the Watch Party icon on the tab you want to stream, then start again',
      errCaptureBrowserPage: 'Browser pages can’t be captured. Open a video site first',
      errCaptureFailed: 'Couldn’t capture the tab',
      errAlreadyLive: 'Already streaming',
      errNotLive: 'Not streaming',
      errNotStarted: 'Not streaming yet',
      errSwitchFailed: 'Couldn’t move to this tab',
      errEmptyTitle: 'The title can’t be empty',
      errSendFailed: 'Couldn’t send',
      endedLivekit: 'Lost the connection to LiveKit and couldn’t reconnect',
      endedCapture: 'Tab capture stopped (the tab was closed or the browser stopped it)',
      sysSwitched: 'The stream moved to another tab',
      sysNowPlaying: 'Now playing: {title}',
      sysJoined: '{name} joined',
      sysLeft: '{name} left',
      langLabel: 'Language',
    },
  }

  const LANGS = ['th', 'en']
  const listeners = new Set()

  function detect() {
    const ui = String(root.chrome?.i18n?.getUILanguage?.() ?? root.navigator?.language ?? '').toLowerCase()
    return ui.startsWith('th') ? 'th' : 'en'
  }
  function resolve(setting) {
    return LANGS.includes(setting) ? setting : detect()
  }

  let lang = detect()

  function t(key, vars = {}) {
    const s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '').toString())
  }

  // Translate static markup.
  function apply(scope = root.document) {
    if (!scope?.querySelectorAll) return
    for (const el of scope.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n)
    for (const el of scope.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder)
    for (const el of scope.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle)
    for (const el of scope.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria))
    if (root.document?.documentElement) root.document.documentElement.lang = lang
  }

  function setLang(next) {
    lang = LANGS.includes(next) ? next : detect()
    apply()
    for (const fn of listeners) fn(lang)
  }

  /** Load the saved setting and follow changes made in any extension page. */
  async function init() {
    const storage = root.chrome?.storage?.local
    if (!storage) return setLang(detect())
    const { lang: saved } = await storage.get('lang')
    setLang(resolve(saved))
    storage.onChanged?.addListener((changes) => {
      if (changes.lang) setLang(resolve(changes.lang.newValue))
    })
  }

  /** TH | EN switch; saves to storage (every open page follows). */
  function mountToggle(container) {
    if (!container) return
    const buttons = LANGS.map((code) => {
      const b = root.document.createElement('button')
      b.type = 'button'
      b.className = 'lang-btn'
      b.textContent = code.toUpperCase()
      b.addEventListener('click', () => root.chrome?.storage?.local?.set({ lang: code }))
      return b
    })
    container.classList.add('lang-toggle')
    container.setAttribute('role', 'group')
    container.replaceChildren(...buttons)
    const render = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(LANGS[i] === lang)))
    container.setAttribute('aria-label', t('langLabel'))
    render()
    listeners.add(() => { render(); container.setAttribute('aria-label', t('langLabel')) })
  }

  /** Error carrying a translation key, so pages can re-translate it later. */
  function i18nError(key, vars) {
    const err = new Error(t(key, vars))
    err.i18n = { key, vars }
    return err
  }

  /** Text for a stored message/error: {key, vars} if present, else plain text. */
  function text(item, fallback = '') {
    if (!item) return fallback
    if (typeof item === 'string') return item
    if (item.key) return t(item.key, item.vars)
    return item.text ?? fallback
  }

  root.WatchPartyI18n = {
    STRINGS, LANGS, t, apply, setLang, init, resolve, detect, mountToggle, i18nError, text,
    onChange: (fn) => listeners.add(fn),
    get lang() { return lang },
  }
})(globalThis)
