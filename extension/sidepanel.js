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
  renderMembers(live ? party : null)
  $('chat-input').disabled = !live
  $('chat-form').querySelector('button').disabled = !live
}

// ---- Members: click a name -> Kick / Ban (ban asks to confirm). Banned list with Unban. ----
let menuFor = null // identity whose menu is open

function renderMembers(party) {
  $('members-block').hidden = !party
  if (!party) return closeMenu()
  const members = party.members ?? []
  $('members-title').textContent = t('membersTitle', { n: members.length })
  $('members').replaceChildren(
    ...members.map((m) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'member' + (m.identity === menuFor ? ' open' : '')
      b.textContent = m.name
      b.setAttribute('aria-label', t('memberMenu', { name: m.name }))
      b.setAttribute('aria-expanded', String(m.identity === menuFor))
      b.addEventListener('click', () => (menuFor === m.identity ? closeMenu() : openMenu(m)))
      return b
    }),
  )
  if (menuFor && !members.some((m) => m.identity === menuFor)) closeMenu() // they left
  const bans = party.bans ?? []
  $('bans').hidden = bans.length === 0
  $('bans-title').textContent = t('bansTitle', { n: bans.length })
  $('bans-list').replaceChildren(
    ...bans.map((ban) => {
      const li = document.createElement('li')
      const when = new Date(ban.at).toLocaleTimeString(WatchPartyI18n.lang === 'th' ? 'th-TH' : 'en-US', { hour: '2-digit', minute: '2-digit' })
      const who = Object.assign(document.createElement('span'), { textContent: `${ban.name} · ${when}` })
      const undo = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn', textContent: t('unban') })
      undo.addEventListener('click', () => act({ type: 'unban', banId: ban.banId }, undo))
      li.append(who, undo)
      return li
    }),
  )
}

function openMenu(m) {
  menuFor = m.identity
  $('member-menu-name').textContent = m.name
  $('member-menu').hidden = false
  $('member-menu-actions').hidden = false
  $('ban-confirm').hidden = true
  $('ban-confirm-text').textContent = t('banConfirm', { name: m.name })
  renderMembers(lastParty)
}
function closeMenu() {
  menuFor = null
  $('member-menu').hidden = true
  for (const b of $('members').querySelectorAll('.member.open')) b.classList.remove('open')
}

/** Send a moderation message to the background; show its error the same way as chat errors. */
async function act(msg, button) {
  if (button) button.disabled = true
  const res = await chrome.runtime.sendMessage({ target: 'background', ...msg })
  if (button) button.disabled = false
  if (res?.error) alert(res.errorI18n ? text(res.errorI18n) : res.error)
  return !res?.error
}

$('kick-btn').addEventListener('click', async () => {
  const identity = menuFor
  if (identity && (await act({ type: 'kick', identity }, $('kick-btn')))) closeMenu()
})
$('ban-btn').addEventListener('click', () => {
  $('member-menu-actions').hidden = true
  $('ban-confirm').hidden = false
})
$('ban-no').addEventListener('click', () => {
  $('member-menu-actions').hidden = false
  $('ban-confirm').hidden = true
})
$('ban-yes').addEventListener('click', async () => {
  const identity = menuFor
  if (identity && (await act({ type: 'ban', identity }, $('ban-yes')))) closeMenu()
})
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu() })

// Big status word (smooth / what to do), a small numbers line, and the rest under "Details".
// The elements are static so the Details toggle stays open across the per-second updates.
function renderStats(s) {
  const el = $('stats')
  el.hidden = !s
  if (!s) return
  const head = $('stats-head')
  const setHead = (cls, msg) => { head.className = `stats-head ${cls}`; head.textContent = msg }
  if (s.paused) {
    setHead('wait', t('statsPaused'))
    $('stats-line').textContent = ''
    $('stats-more').hidden = true
    return
  }
  const expected = Math.min(WatchPartyQuality.PRESETS[s.preset]?.fps ?? 30, s.sourceFps || 30)
  if (s.limit === 'cpu') setHead('warn', t('warnCpu'))
  else if (s.limit === 'bandwidth') setHead('warn', t('warnBandwidth'))
  else if (s.sourceFps > 0 && s.sourceFps < 20 && expected >= 15) setHead('warn', t('warnSource'))
  else if (expected >= 15 && s.sendFps >= expected * 0.8) setHead('ok', t('statsOk'))
  else setHead('wait', t('statsMeasuring'))

  $('stats-line').textContent = [
    t('statsLine', { h: s.height || '?', fps: s.sendFps }),
    s.kbps != null ? `${(s.kbps / 1000).toFixed(1)} Mbps` : null,
    s.codec?.toUpperCase(),
  ].filter(Boolean).join(' · ')

  const enc = s.hardware === true ? t('encHardware') : s.hardware === false ? t('encSoftware') : null
  $('stats-more').hidden = false
  $('stats-detail').replaceChildren(
    ...[
      t('statsSource', { fps: s.sourceFps }),
      enc && t('statsEncoder', { enc }),
      s.auto && t('statsAuto', { preset: WatchPartyQuality.PRESETS[s.preset]?.label ?? s.preset }),
    ].filter(Boolean).map((line) => Object.assign(document.createElement('div'), { textContent: line })),
  )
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
  const msg = $('chat-input').value.trim()
  if (!msg) return
  $('chat-input').value = ''
  const res = await chrome.runtime.sendMessage({ target: 'background', type: 'chat-send', text: msg })
  if (res?.error) {
    $('chat-input').value = msg
    alert(res.errorI18n ? text(res.errorI18n) : res.error)
  }
})

;(async () => {
  await WatchPartyI18n.init()
  WatchPartyI18n.mountToggle($('lang'))
  WatchPartyI18n.onChange(() => {
    renderParty(lastParty)
    renderChat(lastChat)
    const m = lastParty?.members?.find((x) => x.identity === menuFor)
    if (m) $('ban-confirm-text').textContent = t('banConfirm', { name: m.name })
  })
  const { party, chat } = await chrome.storage.session.get(['party', 'chat'])
  renderParty(party)
  renderChat(chat)
})()
