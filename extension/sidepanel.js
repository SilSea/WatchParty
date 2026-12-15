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
  $('members').replaceChildren(
    ...(live ? party.members ?? [] : []).map((m) => Object.assign(document.createElement('span'), { textContent: m.name })),
  )
  $('chat-input').disabled = !live
  $('chat-form').querySelector('button').disabled = !live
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
