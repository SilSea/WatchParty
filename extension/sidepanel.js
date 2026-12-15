// Host chat + member list. Reads state from chrome.storage.session (written by background.js).
const $ = (id) => document.getElementById(id)

function renderParty(party) {
  const status = party?.status ?? 'idle'
  const live = status === 'live'
  const el = $('status')
  if (live && party.connection === 'reconnecting') {
    el.className = 'status reconnecting'
    el.textContent = 'การเชื่อมต่อหลุด กำลังต่อใหม่…'
  } else if (live) {
    el.className = 'status live'
    el.textContent = `กำลัง stream · ห้อง ${party.code} · ${party.viewers ?? 0} คนดู`
  } else {
    el.className = 'status idle'
    el.textContent = status === 'starting' ? 'กำลังเริ่ม…' : 'ยังไม่ได้เริ่ม stream — เริ่มจากปุ่มใน popup'
  }
  renderStats(live ? party.stats : null)
  $('members').replaceChildren(
    ...(live ? party.members ?? [] : []).map((m) => Object.assign(document.createElement('span'), { textContent: m.name })),
  )
  $('chat-input').disabled = !live
  $('chat-form').querySelector('button').disabled = !live
}

// e.g. "ส่ง 1080p · 30 fps (ต้นทาง 30) · 5.8 Mbps · H264 hardware · อัตโนมัติ" + a warning line when limited.
function renderStats(s) {
  const el = $('stats')
  el.hidden = !s
  if (!s) return
  if (s.paused) {
    el.replaceChildren('ยังไม่มีคนดู — พักการ encode ไว้')
    return
  }
  const enc = s.hardware === true ? 'hardware' : s.hardware === false ? 'software (CPU)' : ''
  const parts = [
    `ส่ง ${s.height || '?'}p · ${s.sendFps} fps (ต้นทาง ${s.sourceFps})`,
    s.kbps != null ? `${(s.kbps / 1000).toFixed(1)} Mbps` : null,
    [s.codec?.toUpperCase(), enc].filter(Boolean).join(' '),
    s.auto ? `อัตโนมัติ: ${WatchPartyQuality.PRESETS[s.preset]?.label ?? s.preset}` : null,
  ].filter(Boolean)
  const line = document.createElement('div')
  line.textContent = parts.join(' · ')
  const hint = document.createElement('div')
  const expected = Math.min(WatchPartyQuality.PRESETS[s.preset]?.fps ?? 30, s.sourceFps || 30)
  if (s.limit === 'cpu') {
    hint.className = 'warn'
    hint.textContent = 'เครื่องเริ่ม encode ไม่ทัน (CPU) — ลองลดคุณภาพ หรือใช้ H.264'
  } else if (s.limit === 'bandwidth') {
    hint.className = 'warn'
    hint.textContent = 'เน็ตขาออกไม่พอ — ลองลดคุณภาพ'
  } else if (s.sourceFps > 0 && s.sourceFps < 20 && expected >= 15) {
    hint.className = 'warn'
    hint.textContent = 'browser จับภาพแท็บได้น้อย — ให้แท็บที่ stream มองเห็นได้ อย่าย่อหรือให้หน้าต่างอื่นบัง'
  } else if (expected >= 15 && s.sendFps >= expected * 0.8) {
    hint.className = 'ok'
    hint.textContent = 'ลื่นดี'
  }
  el.replaceChildren(line, ...(hint.textContent ? [hint] : []))
}

// Log is capped at 100 entries, so re-rendering it whole is cheap and avoids diffing bugs.
function renderChat(chat = []) {
  const list = $('messages')
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40
  list.replaceChildren(
    ...chat.map((m) => {
      const li = document.createElement('li')
      if (m.system) {
        li.className = 'system'
        li.textContent = m.text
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
    alert(res.error)
  }
})

;(async () => {
  const { party, chat } = await chrome.storage.session.get(['party', 'chat'])
  renderParty(party)
  renderChat(chat)
})()
