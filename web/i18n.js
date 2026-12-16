// Thai / English strings for the viewer page + a tiny translator.
// Language: localStorage `wp-lang` = 'th' | 'en'; otherwise the browser language (Thai -> th, else en).
// HTML: data-i18n="key" (text), data-i18n-placeholder, data-i18n-title, data-i18n-aria (aria-label).
;(function (root) {
  const STRINGS = {
    th: {
      room: 'ห้อง',
      nameLabel: 'ชื่อที่เพื่อนจะเห็น',
      namePlaceholder: 'ชื่อของคุณ',
      join: 'เข้าห้อง',
      waitingHost: 'รอ host เริ่ม stream…',
      hostLeftWaiting: 'host หลุดออกจากห้อง รอ host กลับมา…',
      hostClosed: 'host ปิดห้องแล้ว',
      disconnected: 'หลุดจากห้อง — โหลดหน้าใหม่เพื่อเข้าอีกครั้ง',
      clickUnmute: 'คลิกเพื่อเปิดเสียง',
      mute: 'ปิดเสียง (m)',
      unmute: 'เปิดเสียง (m)',
      muteAria: 'ปิดเสียง',
      volume: 'ระดับเสียง',
      theater: 'โหมดโรงภาพยนตร์ (t)',
      theaterAria: 'โหมดโรงภาพยนตร์',
      pip: 'ภาพซ้อนภาพ',
      fullscreen: 'เต็มจอ (f)',
      fullscreenExit: 'ออกจากเต็มจอ (f)',
      fullscreenAria: 'เต็มจอ',
      copyLink: 'คัดลอกลิงก์',
      copied: 'คัดลอกแล้ว',
      liveChat: 'แชทสด',
      chatPlaceholder: 'แชท…',
      send: 'ส่ง',
      watching: 'กำลังดู {n} คน',
      hostAbsent: 'host ยังไม่อยู่ในห้อง',
      me: 'ฉัน',
      errNotFound: 'ไม่พบห้องนี้ หรือห้องปิดไปแล้ว',
      errFull: 'ห้องเต็มแล้ว',
      errRateLimited: 'ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่',
      errLivekit: 'Server มีปัญหา (ต่อ LiveKit ไม่ได้) ลองใหม่อีกครั้ง',
      errJoin: 'เข้าห้องไม่ได้ ({status})',
      errConnect: 'เชื่อมต่อห้องไม่สำเร็จ ({detail})',
      sysJoined: '{name} เข้าห้อง',
      sysLeft: '{name} ออกจากห้อง',
      sysNowPlaying: 'กำลังเล่น: {title}',
      sysReconnecting: 'การเชื่อมต่อหลุด กำลังต่อใหม่…',
      sysReconnected: 'ต่อกลับมาแล้ว',
      sysYouJoined: 'เข้าห้อง {code} แล้ว',
      sysSendFailed: 'ส่งข้อความไม่สำเร็จ',
      sysSlowDown: 'ส่งเร็วเกินไป รอสักครู่แล้วส่งใหม่',
      hostTag: '(host)',
      kicked: 'Host เชิญคุณออกจากห้อง',
      banned: 'คุณถูกแบนจากห้องนี้',
      rejoin: 'เข้าห้องอีกครั้ง',
      errBanned: 'คุณถูกแบนจากห้องนี้',
      codeLabel: 'มีรหัสห้องหรือลิงก์จากเพื่อน?',
      codePlaceholder: 'รหัส 8 ตัว หรือวางลิงก์',
      badCode: 'ใส่รหัส 8 ตัว (เช่น K7QX2PMA) หรือวางลิงก์ห้อง',
      liveNow: 'กำลังสตรีม ({n})',
      searchPlaceholder: 'ค้นหาชื่อเรื่องหรือ host',
      loadingRooms: 'กำลังโหลดห้อง…',
      roomsError: 'โหลดรายการห้องไม่ได้ จะลองใหม่อัตโนมัติ',
      noRooms: 'ยังไม่มีห้องสาธารณะตอนนี้',
      noRoomsHint: 'ห้องส่วนตัวไม่แสดงที่นี่ ใช้ลิงก์จากเพื่อนเพื่อเข้าดู',
      noMatch: 'ไม่เจอห้องที่ตรงกับคำค้น',
      cardViewers: '{n} คนดู',
      cardStarted: 'เริ่ม {when}',
      publicDisclaimer: 'ห้องสาธารณะสร้างโดยผู้ใช้ เจ้าของห้องรับผิดชอบเนื้อหาที่ตัวเองสตรีม',
      langLabel: 'ภาษา',
    },
    en: {
      room: 'Room',
      nameLabel: 'Name your friends will see',
      namePlaceholder: 'Your name',
      join: 'Join',
      waitingHost: 'Waiting for the host to start…',
      hostLeftWaiting: 'The host dropped out. Waiting for them to come back…',
      hostClosed: 'The host closed the room',
      disconnected: 'Disconnected. Reload the page to join again',
      clickUnmute: 'Click to turn on sound',
      mute: 'Mute (m)',
      unmute: 'Unmute (m)',
      muteAria: 'Mute',
      volume: 'Volume',
      theater: 'Theater mode (t)',
      theaterAria: 'Theater mode',
      pip: 'Picture-in-picture',
      fullscreen: 'Full screen (f)',
      fullscreenExit: 'Exit full screen (f)',
      fullscreenAria: 'Full screen',
      copyLink: 'Copy link',
      copied: 'Copied',
      liveChat: 'Live chat',
      chatPlaceholder: 'Chat…',
      send: 'Send',
      watching: '{n} watching',
      hostAbsent: 'The host isn’t here yet',
      me: 'Me',
      errNotFound: 'Room not found, or it has closed',
      errFull: 'The room is full',
      errRateLimited: 'Too many tries. Wait a moment and try again',
      errLivekit: 'Server problem (can’t reach LiveKit). Try again',
      errJoin: 'Couldn’t join ({status})',
      errConnect: 'Couldn’t connect to the room ({detail})',
      sysJoined: '{name} joined',
      sysLeft: '{name} left',
      sysNowPlaying: 'Now playing: {title}',
      sysReconnecting: 'Connection lost, reconnecting…',
      sysReconnected: 'Reconnected',
      sysYouJoined: 'Joined room {code}',
      sysSendFailed: 'Message not sent',
      sysSlowDown: 'Slow down: wait a moment before sending again',
      hostTag: '(host)',
      kicked: 'The host removed you from the room',
      banned: 'You are banned from this room',
      rejoin: 'Join again',
      errBanned: 'You are banned from this room',
      codeLabel: 'Got a room code or link from a friend?',
      codePlaceholder: '8-letter code, or paste the link',
      badCode: 'Enter the 8-letter code (like K7QX2PMA) or paste the room link',
      liveNow: 'Live now ({n})',
      searchPlaceholder: 'Search title or host',
      loadingRooms: 'Loading rooms…',
      roomsError: 'Couldn’t load rooms. Trying again shortly',
      noRooms: 'No public rooms right now',
      noRoomsHint: 'Private rooms aren’t listed here; use the link from your friend',
      noMatch: 'No rooms match your search',
      cardViewers: '{n} watching',
      cardStarted: 'Started {when}',
      publicDisclaimer: 'Public rooms are made by users, who are responsible for what they stream.',
      langLabel: 'Language',
    },
  }

  const LANGS = ['th', 'en']
  const KEY = 'wp-lang'
  const listeners = new Set()

  function detect() {
    const langs = root.navigator?.languages?.length ? root.navigator.languages : [root.navigator?.language ?? '']
    return String(langs[0] ?? '').toLowerCase().startsWith('th') ? 'th' : 'en'
  }
  function saved() {
    try { return root.localStorage?.getItem(KEY) } catch { return null }
  }

  let lang = LANGS.includes(saved()) ? saved() : detect()

  function t(key, vars = {}) {
    const s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '').toString())
  }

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
    try { root.localStorage?.setItem(KEY, lang) } catch {}
    apply()
    for (const fn of listeners) fn(lang)
  }

  function mountToggle(container) {
    if (!container) return
    const buttons = LANGS.map((code) => {
      const b = root.document.createElement('button')
      b.type = 'button'
      b.className = 'lang-btn'
      b.textContent = code.toUpperCase()
      b.addEventListener('click', () => setLang(code))
      return b
    })
    container.classList.add('lang-toggle')
    container.setAttribute('role', 'group')
    container.replaceChildren(...buttons)
    const render = () => {
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(LANGS[i] === lang)))
      container.setAttribute('aria-label', t('langLabel'))
    }
    render()
    listeners.add(render)
  }

  root.WatchPartyI18n = {
    STRINGS, LANGS, t, apply, setLang, mountToggle, detect,
    onChange: (fn) => listeners.add(fn),
    get lang() { return lang },
  }
})(globalThis)
