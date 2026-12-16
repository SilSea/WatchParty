// Host chat + member list. Reads state from chrome.storage.session (written by background.js).
const $ = (id) => document.getElementById(id)
const { t, text } = WatchPartyI18n
let lastParty = null
let lastChat = []

function renderParty(party) {
  lastParty = party
  const status = party?.status ?? 'idle'
  const live = status === 'live'
  const el = $('status')
  if (live && party.connection === 'reconnecting') {
    el.className = 'status reconnecting'
    el.textContent = t('statusReconnecting')
  } else if (live) {
    el.className = 'status live'
    el.textContent = t('statusLive', { code: party.code, n: party.viewers ?? 0 })
  } else {
    el.className = 'status idle'
    el.textContent = status === 'starting' ? t('starting') : t('statusIdle')
  }
  renderStats(live ? party.stats : null)
  $('members').replaceChildren(
    ...(live ? party.members ?? [] : []).map((m) => Object.assign(document.createElement('span'), { textContent: m.name })),
  )
  $('chat-input').disabled = !live
  $('chat-form').querySelector('button').disabled = !live
}

// e.g. "Sending 1080p · 30 fps (source 30) · 5.8 Mbps · VP8 software (CPU) · Auto: 1080p 30fps" + a hint line.
function renderStats(s) {
  const el = $('stats')
  el.hidden = !s
  if (!s) return
  if (s.paused) {
    el.replaceChildren(t('statsPaused'))
    return
  }
  const enc = s.hardware === true ? t('encHardware') : s.hardware === false ? t('encSoftware') : ''
  const parts = [
    t('statsSend', { h: s.height || '?', fps: s.sendFps, src: s.sourceFps }),
    s.kbps != null ? `${(s.kbps / 1000).toFixed(1)} Mbps` : null,
    [s.codec?.toUpperCase(), enc].filter(Boolean).join(' '),
    s.auto ? t('statsAuto', { preset: WatchPartyQuality.PRESETS[s.preset]?.label ?? s.preset }) : null,
  ].filter(Boolean)
  const line = document.createElement('div')
  line.textContent = parts.join(' · ')
  const hint = document.createElement('div')
  const expected = Math.min(WatchPartyQuality.PRESETS[s.preset]?.fps ?? 30, s.sourceFps || 30)
  if (s.limit === 'cpu') {
    hint.className = 'warn'
    hint.textContent = t('warnCpu')
  } else if (s.limit === 'bandwidth') {
    hint.className = 'warn'
    hint.textContent = t('warnBandwidth')
  } else if (s.sourceFps > 0 && s.sourceFps < 20 && expected >= 15) {
    hint.className = 'warn'
    hint.textContent = t('warnSource')
  } else if (expected >= 15 && s.sendFps >= expected * 0.8) {
    hint.className = 'ok'
    hint.textContent = t('statsOk')
  }
  el.replaceChildren(line, ...(hint.textContent ? [hint] : []))
}

// Log is capped at 100 entries, so re-rendering it whole is cheap and avoids diffing bugs.
function renderChat(chat = []) {
  lastChat = chat
  const list = $('messages')
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40
  list.replaceChildren(
    ...chat.map((m) => {
      const li = document.createElement('li')
      if (m.system) {
        li.className = 'system'
        li.textContent = m.key ? text(m) : m.text
      } else {
        if (m.self) li.className = 'self'
        const who = Object.assign(document.createElement('span'), { className: 'who', textContent: m.from })
        li.append(who, document.createTextNode(m.text)) // textContent only: no HTML injection
      }
      return li
    }),
  )
  if (atBottom || chat.at(-1)?.self) list.scrollTop = list.scrollHeight
}

chrome.storage.session.onChanged.addListener((changes) => {
  if (changes.party) renderParty(changes.party.newValue)
  if (changes.chat) renderChat(changes.chat.newValue)
})

$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('chat-input').value.trim()
  if (!text) return
  $('chat-input').value = ''
  const res = await chrome.runtime.sendMessage({ target: 'background', type: 'chat-send', text })
  if (res?.error) {
    $('chat-input').value = text
    alert(res.errorI18n ? text(res.errorI18n) : res.error)
  }
})

;(async () => {
  await WatchPartyI18n.init()
  WatchPartyI18n.mountToggle($('lang'))
  WatchPartyI18n.onChange(() => { renderParty(lastParty); renderChat(lastChat) })
  const { party, chat } = await chrome.storage.session.get(['party', 'chat'])
  renderParty(party)
  renderChat(chat)
})()
