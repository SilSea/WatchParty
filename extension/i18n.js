// Thai / English UI strings + a tiny translator, shared by popup, side panel, background and offscreen.
// Language setting lives in chrome.storage.local `lang`: 'auto' (browser language) | 'th' | 'en'.
// HTML: data-i18n="key" (text), data-i18n-placeholder, data-i18n-title, data-i18n-aria (aria-label).
// Strings may contain {name} placeholders: t('viewers', { n: 3 }).
;(function (root) {
  const STRINGS = {
    th: {
      // popup: start
      yourName: 'ชื่อที่เพื่อนเห็น',
      namePlaceholder: 'Host',
      titleLabel: 'ชื่อเรื่อง (ไม่บังคับ)',
      advanced: 'ขั้นสูง',
      serverUrl: 'Server URL',
      codecLabel: 'Codec (เปลี่ยนแล้วมีผลตอนเริ่มสตรีมครั้งหน้า)',
      start: '▶ เริ่มสตรีมแท็บนี้',
      starting: 'กำลังเริ่ม…',
      cancel: 'ยกเลิก',
      // popup: live
      liveRoom: 'กำลังสตรีม · ห้อง {code}',
      copy: 'คัดลอกลิงก์',
      copied: 'คัดลอกแล้ว ✓',
      viewersWatching: '{n} คนกำลังดู',
      switchTab: 'สตรีมแท็บนี้แทน',
      switching: 'กำลังย้าย…',
      openChat: 'เปิดแชทและสถานะภาพ',
      stop: '■ หยุดสตรีม',
      shortcutHint: 'ทางลัด Alt+Shift+S: เริ่มสตรีม หรือย้ายสตรีมมาแท็บที่เปิดอยู่',
      // live title (popup + side panel)
      partyTitle: 'ชื่อเรื่องที่เพื่อนเห็น',
      saveTitle: 'บันทึก',
      useYouTubeTitle: 'กลับไปใช้ชื่อคลิป YouTube',
      titleModeAuto: 'ตามชื่อคลิป YouTube อัตโนมัติ',
      titleModeManual: 'ตั้งเอง',
      streamTab: 'แท็บที่สตรีม: {title}',
      // quality / codec
      quality: 'คุณภาพภาพ',
      qualityAuto: 'อัตโนมัติ (แนะนำ)',
      codecAuto: 'อัตโนมัติ (VP8, แนะนำ)',
      codecH264: 'H.264 — อาจกระตุกตอนฉากเปลี่ยนเร็ว',
      codecVp8: 'VP8 — ลื่นสุด',
      codecVp9: 'VP9 — ภาพดีกว่าที่ bitrate เท่ากัน แต่หนัก CPU',
      // my sound
      monitorTitle: 'เสียงที่ฉันได้ยิน',
      monitorHint: 'ปรับแค่ลำโพงของคุณ เพื่อนได้ยินเต็มเสมอ · ตั้ง volume ของวิดีโอไว้ 100% แล้วมาปรับตรงนี้',
      monitorHintShort: 'ปรับแค่ลำโพงของคุณ เพื่อนได้ยินเต็มเสมอ',
      monitorMute: 'ปิดเสียงฝั่งฉัน (เพื่อนยังได้ยิน)',
      monitorUnmute: 'เปิดเสียงฝั่งฉัน',
      monitorOff: 'ปิดอยู่',
      // side panel
      statusReconnecting: 'การเชื่อมต่อหลุด กำลังต่อใหม่…',
      statusLive: 'กำลังสตรีม · ห้อง {code} · {n} คนดู',
      statusIdle: 'ยังไม่ได้สตรีม — กด ▶ ใน popup ของ Watch Party เพื่อเริ่ม',
      statsPaused: 'ยังไม่มีคนดู หยุดส่งภาพไว้ก่อนเพื่อประหยัดเน็ต',
      statsAuto: 'คุณภาพอัตโนมัติ: {preset}',
      encHardware: 'hardware',
      encSoftware: 'software (CPU)',
      warnCpu: '⚠ เครื่องทำงานไม่ทัน — ลดคุณภาพลง',
      warnBandwidth: '⚠ เน็ตขาออกไม่พอ — ลดคุณภาพลง',
      warnSource: '⚠ จับภาพแท็บได้น้อย — อย่าย่อหน้าต่าง หรือให้หน้าต่างอื่นบังแท็บที่สตรีม',
      statsOk: '✓ ภาพลื่น',
      chatPlaceholder: 'พิมพ์ข้อความ…',
      send: 'ส่ง',
      // errors (background / offscreen)
      errServerDown: 'ต่อเซิร์ฟเวอร์ไม่ได้ ({server}) ตรวจว่าเซิร์ฟเวอร์เปิดอยู่ และ Server URL ใน "ขั้นสูง" ถูกต้อง',
      errLivekit: 'เซิร์ฟเวอร์ต่อ LiveKit ไม่ได้ — ตรวจว่า docker compose เปิดอยู่',
      errRateLimited: 'เรียก server ถี่เกินไป รอสักครู่แล้วลองใหม่',
      errTooManyRooms: 'เน็ตนี้เปิดห้องค้างไว้หลายห้องแล้ว ปิดห้องเก่าก่อน (ห้องที่ไม่มีใครอยู่จะปิดเองใน 10 นาที)',
      errServerFull: 'เซิร์ฟเวอร์มีห้องเปิดเต็มแล้ว (MAX_ROOMS) — ปิดห้องเก่าก่อน',
      errServer: 'เซิร์ฟเวอร์ error {status}',
      errCaptureActive: 'แท็บนี้ถูกจับภาพอยู่แล้ว — หยุดอันเดิมก่อน หรือปิดแล้วเปิดแท็บใหม่',
      errCaptureInvoke: 'กดไอคอน Watch Party บนแท็บที่จะสตรีม แล้วกดเริ่มใหม่',
      errCaptureBrowserPage: 'หน้านี้จับภาพไม่ได้ (เป็นหน้าของ browser เอง) — เปิดเว็บวิดีโอก่อน',
      errCaptureFailed: 'จับภาพแท็บไม่สำเร็จ',
      errOffscreenNotReady: 'ส่วนจับภาพของ extension เปิดไม่ขึ้น ลอง reload extension ที่ edge://extensions ถ้ายังไม่ได้ ไฟล์ extension อาจไม่ครบ (ต้องมี vendor/livekit-client.umd.js) ให้ใช้ไฟล์ zip ที่ build แล้ว',
      errAlreadyLive: 'กำลังสตรีมอยู่แล้ว',
      errNotLive: 'ยังไม่ได้สตรีม',
      errNotStarted: 'ยังไม่ได้เริ่มสตรีม',
      errSwitchFailed: 'ย้ายสตรีมมาแท็บนี้ไม่สำเร็จ',
      errEmptyTitle: 'ชื่อว่างไม่ได้',
      errSendFailed: 'ส่งไม่สำเร็จ',
      endedLivekit: 'หลุดจาก LiveKit และต่อกลับไม่ได้ — กดเริ่มใหม่',
      endedCapture: 'การจับภาพแท็บหยุด (แท็บถูกปิด หรือ browser หยุดให้)',
      // chat system messages
      sysSwitched: 'ย้ายสตรีมไปแท็บใหม่แล้ว',
      sysNowPlaying: 'กำลังเล่น: {title}',
      sysJoined: '{name} เข้าห้อง',
      sysLeft: '{name} ออกจากห้อง',
      titleHint: 'เว้นว่าง = ใช้ชื่อคลิป YouTube หรือชื่อแท็บ',
      noViewers: 'ยังไม่มีคนดู ส่งลิงก์ให้เพื่อนได้เลย',
      statsMeasuring: 'กำลังวัด…',
      statsLine: '{h}p · {fps} เฟรม/วินาที',
      statsDetails: 'รายละเอียด',
      statsSource: 'ต้นทาง (แท็บ): {fps} เฟรม/วินาที',
      statsEncoder: 'Encoder: {enc}',
      membersTitle: 'คนในห้อง ({n})',
      memberMenu: 'จัดการ {name}',
      kick: 'เตะออก (เข้าใหม่ได้)',
      ban: 'แบนจากห้องนี้…',
      banConfirm: 'แบน {name}? เข้าห้องนี้ไม่ได้อีกจนกว่าจะปิดห้อง',
      banYes: 'แบน',
      bansTitle: 'แบนแล้ว ({n})',
      unban: 'ยกเลิกแบน',
      sysKicked: 'เตะ {name} ออกแล้ว',
      sysChatFlood: '{name} ส่งแชทรัวเกินไป ซ่อนข้อความบางส่วน (เตะหรือแบนได้ที่รายชื่อคนดู)',
      sysBanned: 'แบน {name} แล้ว',
      sysUnbanned: 'ยกเลิกแบน {name} แล้ว',
      errViewerGone: 'คนนี้ออกจากห้องไปแล้ว',
      visibilityLabel: 'ใครดูได้',
      visPrivate: '🔒 ส่วนตัว',
      visPrivateHint: 'เฉพาะคนที่มีลิงก์',
      visPublic: '🌐 สาธารณะ',
      visPublicHint: 'ขึ้นในหน้ารวมห้อง ใครก็เข้าดูได้',
      makePublic: 'เปิดเป็นสาธารณะ',
      makePrivate: 'เปลี่ยนเป็นส่วนตัว',
      publicWarn: 'คนแปลกหน้าเห็นห้องนี้ได้',
      errLobbyOff: 'เซิร์ฟเวอร์นี้ปิดห้องสาธารณะไว้',
      errPublicFull: 'ห้องสาธารณะเต็มแล้ว ลองใหม่ทีหลัง หรือใช้แบบส่วนตัว',
      errRoomGone: 'เซิร์ฟเวอร์ไม่รู้จักห้องนี้แล้ว (อาจรีสตาร์ท) — หยุดแล้วเริ่มสตรีมใหม่',
      langLabel: 'ภาษา',
    },
    en: {
      yourName: 'Your name',
      namePlaceholder: 'Host',
      titleLabel: 'Title (optional)',
      advanced: 'Advanced',
      serverUrl: 'Server URL',
      codecLabel: 'Codec (applies next time you start)',
      start: '▶ Stream this tab',
      starting: 'Starting…',
      cancel: 'Cancel',
      liveRoom: 'Live · Room {code}',
      copy: 'Copy link',
      copied: 'Copied ✓',
      viewersWatching: '{n} watching',
      switchTab: 'Stream this tab instead',
      switching: 'Moving…',
      openChat: 'Open chat & stream status',
      stop: '■ Stop streaming',
      shortcutHint: 'Shortcut Alt+Shift+S: start, or move the stream to the current tab',
      partyTitle: 'Title your friends see',
      saveTitle: 'Save',
      useYouTubeTitle: 'Use the YouTube title again',
      titleModeAuto: 'Follows the YouTube video title',
      titleModeManual: 'Set by you',
      streamTab: 'Streaming: {title}',
      quality: 'Video quality',
      qualityAuto: 'Auto (recommended)',
      codecAuto: 'Auto (VP8, recommended)',
      codecH264: 'H.264 — may stutter on fast scene cuts',
      codecVp8: 'VP8 — smoothest',
      codecVp9: 'VP9 — sharper at the same bitrate, heavier on CPU',
      monitorTitle: 'What I hear',
      monitorHint: 'Only your speakers; friends always get full volume · keep the video at 100% and adjust here',
      monitorHintShort: 'Only your speakers; friends always get full volume',
      monitorMute: 'Mute my sound (friends still hear it)',
      monitorUnmute: 'Unmute my sound',
      monitorOff: 'Off',
      statusReconnecting: 'Connection lost, reconnecting…',
      statusLive: 'Live · Room {code} · {n} watching',
      statusIdle: 'Not streaming. Press ▶ in the Watch Party popup to start',
      statsPaused: 'No viewers yet. Video paused to save bandwidth',
      statsAuto: 'Auto quality: {preset}',
      encHardware: 'hardware',
      encSoftware: 'software (CPU)',
      warnCpu: '⚠ Your computer can’t keep up. Lower the quality',
      warnBandwidth: '⚠ Upload too slow. Lower the quality',
      warnSource: '⚠ Few frames captured. Don’t minimize or cover the streamed tab',
      statsOk: '✓ Smooth',
      chatPlaceholder: 'Type a message…',
      send: 'Send',
      errServerDown: 'Can’t reach the server ({server}). Check it’s running and the Server URL under "Advanced" is right',
      errLivekit: 'The server can’t reach LiveKit. Is docker compose running?',
      errRateLimited: 'Too many requests. Wait a moment and try again',
      errTooManyRooms: 'This connection already has several rooms open. Close an old one first (empty rooms close by themselves after 10 minutes)',
      errServerFull: 'The server has too many open rooms (MAX_ROOMS). Close an old one first',
      errServer: 'Server error {status}',
      errCaptureActive: 'This tab is already being captured. Stop that first, or close and reopen the tab',
      errCaptureInvoke: 'Click the Watch Party icon on the tab you want to stream, then start again',
      errCaptureBrowserPage: 'Browser pages can’t be captured. Open a video site first',
      errCaptureFailed: 'Couldn’t capture the tab',
      errOffscreenNotReady: 'The extension’s capture page didn’t start. Reload the extension in edge://extensions (or chrome://extensions). If it still fails, the extension files are incomplete (vendor/livekit-client.umd.js is needed): use the built zip',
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
      titleHint: 'Leave empty to use the YouTube video or tab title',
      noViewers: 'No one yet. Send the link to your friends',
      statsMeasuring: 'Measuring…',
      statsLine: '{h}p · {fps} fps',
      statsDetails: 'Details',
      statsSource: 'Source (tab): {fps} fps',
      statsEncoder: 'Encoder: {enc}',
      membersTitle: 'In the room ({n})',
      memberMenu: 'Manage {name}',
      kick: 'Kick (can come back)',
      ban: 'Ban from this room…',
      banConfirm: 'Ban {name}? They can’t come back until the room closes',
      banYes: 'Ban',
      bansTitle: 'Banned ({n})',
      unban: 'Unban',
      sysKicked: 'You kicked {name}',
      sysChatFlood: '{name} is sending messages too fast; some are hidden (kick or ban them from the viewer list)',
      sysBanned: 'You banned {name}',
      sysUnbanned: 'You unbanned {name}',
      errViewerGone: 'That viewer already left',
      visibilityLabel: 'Who can watch',
      visPrivate: '🔒 Private',
      visPrivateHint: 'Only people with the link',
      visPublic: '🌐 Public',
      visPublicHint: 'Listed on the home page; anyone can watch',
      makePublic: 'Make public',
      makePrivate: 'Make private',
      publicWarn: 'Strangers can see this room',
      errLobbyOff: 'This server has public rooms turned off',
      errPublicFull: 'Too many public rooms right now. Try later, or keep it private',
      errRoomGone: 'The server no longer knows this room (it may have restarted). Stop and start again',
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
