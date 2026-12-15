// Orchestrates a party: room API calls, the offscreen capture document, and shared state.
// State lives in chrome.storage.session so it survives service-worker restarts:
//   party: status, room info, members, connection
//   chat:  last MAX_CHAT_LOG messages (side panel renders it)

const MAX_CHAT_LOG = 100
const IDLE = {
  status: 'idle', // idle | starting | live
  connection: 'connected', // connected | reconnecting
  code: null,
  hostKey: null,
  viewerUrl: null,
  server: null,
  tabId: null,
  name: null,
  members: [],
  viewers: 0,
  stats: null,
  error: null,
}

// Serialize storage read-modify-write so concurrent events (chat bursts, joins) don't overwrite each other.
let queue = Promise.resolve()
function serialized(fn) {
  const run = queue.then(fn)
  queue = run.catch(() => {})
  return run
}

async function getState() {
  const { party } = await chrome.storage.session.get('party')
  return party ?? IDLE
}

function setState(patch) {
  return serialized(async () => {
    const next = { ...(await getState()), ...patch }
    await chrome.storage.session.set({ party: next })
    return next
  })
}

function appendChat(entry) {
  return serialized(async () => {
    const { chat = [] } = await chrome.storage.session.get('chat')
    chat.push(entry)
    await chrome.storage.session.set({ chat: chat.slice(-MAX_CHAT_LOG) })
  })
}

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (existing.length) return
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA'],
    justification: 'Capture the current tab and stream it to the watch party.',
  })
}

async function closeOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (existing.length) await chrome.offscreen.closeDocument()
}

async function api(server, path, body) {
  let res
  try {
    res = await fetch(`${server}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error(`ต่อ server ไม่ได้ (${server}) — เปิด server อยู่ไหม และ URL ถูกไหม`)
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 502) throw new Error('Server ต่อ LiveKit ไม่ได้ — เปิด docker compose อยู่ไหม')
  if (!res.ok) throw new Error(data.error ?? data.message ?? `Server error ${res.status}`)
  return data
}

// Turn Chrome's tab-capture errors into something actionable.
function friendlyCaptureError(message) {
  if (/active stream/i.test(message)) return 'แท็บนี้ถูกจับภาพอยู่แล้ว — หยุดของเดิมก่อน หรือปิดแล้วเปิดแท็บใหม่'
  if (/not been invoked|activeTab/i.test(message)) return 'ให้กด icon Watch Party บนแท็บที่จะ stream แล้วกดเริ่มใหม่'
  if (/chrome pages|cannot be captured/i.test(message)) return 'หน้านี้จับภาพไม่ได้ (หน้าของ browser เอง) — เปิดเว็บวิดีโอก่อน'
  return message
}

async function startParty({ tabId, server, name, title }) {
  const current = await getState()
  if (current.status === 'live' || current.status === 'starting') throw new Error('กำลัง stream อยู่แล้ว')

  await setState({ ...IDLE, status: 'starting', server, tabId, name })
  await chrome.storage.session.set({ chat: [] })
  try {
    let streamId
    try {
      // Allowed because the user just opened our popup on this tab (activeTab invocation).
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
    } catch (err) {
      throw new Error(friendlyCaptureError(err.message ?? String(err)))
    }
    const room = await api(server, '/api/rooms', { name, title })
    await setState({ code: room.code, hostKey: room.hostKey, viewerUrl: room.viewerUrl })

    await ensureOffscreen()
    const { monitor, quality = 'auto', codec = 'auto' } = await chrome.storage.local.get(['monitor', 'quality', 'codec'])
    const res = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'start',
      streamId,
      token: room.token,
      livekitUrl: room.livekitUrl,
      monitor,
      quality,
      codec,
    })
    if (!res?.ok) throw new Error(res?.error ?? 'Capture failed')

    await chrome.action.setBadgeBackgroundColor({ color: '#e5484d' })
    await chrome.action.setBadgeText({ text: 'LIVE' })
    return await setState({ status: 'live' })
  } catch (err) {
    await stopParty()
    return await setState({ error: err.message ?? String(err) })
  }
}

async function stopParty() {
  const state = await getState()
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop' }).catch(() => {})
  await closeOffscreen().catch(() => {})
  if (state.code && state.hostKey && state.server) {
    await api(state.server, `/api/rooms/${state.code}/close`, { hostKey: state.hostKey }).catch(() => {})
  }
  await chrome.action.setBadgeText({ text: '' })
  return await setState(IDLE)
}

async function sendChat(text) {
  text = String(text ?? '').trim().slice(0, 500)
  if (!text) return { ok: false }
  const state = await getState()
  if (state.status !== 'live') throw new Error('ยังไม่ได้เริ่ม stream')
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'chat-send', text })
  if (!res?.ok) throw new Error(res?.error ?? 'ส่งไม่สำเร็จ')
  await appendChat({ from: state.name ?? 'Host', text, ts: Date.now(), self: true })
  return { ok: true }
}

async function updateMembers(members) {
  const prev = (await getState()).members ?? []
  const prevIds = new Set(prev.map((m) => m.identity))
  const nextIds = new Set(members.map((m) => m.identity))
  for (const m of members) if (!prevIds.has(m.identity)) await appendChat({ system: true, text: `${m.name} เข้าห้อง`, ts: Date.now() })
  for (const m of prev) if (!nextIds.has(m.identity)) await appendChat({ system: true, text: `${m.name} ออกจากห้อง`, ts: Date.now() })
  return setState({ members, viewers: members.length })
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'background') return
  const run = {
    start: () => startParty(msg),
    stop: () => stopParty(),
    members: () => updateMembers(msg.members ?? []),
    connection: () => setState({ connection: msg.state }),
    stats: () => setState({ stats: msg.stats }),
    'chat-in': () => appendChat({ from: msg.from, text: msg.text, ts: msg.ts }),
    'chat-send': () => sendChat(msg.text),
    ended: async () => {
      if ((await getState()).status === 'idle') return
      await stopParty()
      await setState({ error: msg.reason ?? null })
    },
  }[msg.type]
  if (!run) return
  run().then(sendResponse, (err) => sendResponse({ error: err.message ?? String(err) }))
  return true // async response
})

// On service-worker wake: if state says we're streaming but the offscreen document is gone
// (extension reloaded, crash), reset so the user isn't stuck.
;(async () => {
  const state = await getState()
  if (state.status === 'idle') return
  const offscreen = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (!offscreen.length) await stopParty()
})()

// Live settings written by popup / side panel; the offscreen document can't read storage, so forward.
// (Codec changes apply on the next start: switching codec needs a re-publish.)
chrome.storage.local.onChanged.addListener(async (changes) => {
  if (!changes.monitor && !changes.quality) return
  const offscreen = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (!offscreen.length) return
  if (changes.monitor) {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'monitor', monitor: changes.monitor.newValue }).catch(() => {})
  }
  if (changes.quality) {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'quality', quality: changes.quality.newValue }).catch(() => {})
  }
})

// Captured tab closed -> end the party.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState()
  if (state.status !== 'idle' && state.tabId === tabId) await stopParty()
})
